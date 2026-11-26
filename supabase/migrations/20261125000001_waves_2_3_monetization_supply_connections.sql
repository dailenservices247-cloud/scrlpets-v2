-- Waves 2 & 3: Service Booking Order Bridge, Self-Serve Promos Lifecycle & Attribution,
-- Video View Telemetry, Creator Monetization & Tips, Paid Subscriptions Activation,
-- and Cross-Platform Social Connections & Syndication Logs (ADR 0001, ADR 0002, ADR 0006).

-- ============================================================================
-- 1A. Service Booking -> Held Payment Order Bridge
-- ============================================================================
create or replace function public.create_service_booking_order(target_booking uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  b record;
  s record;
  price integer;
  dep integer;
  b_bps integer;
  s_bps integer;
  b_fee integer;
  s_fee integer;
  oid uuid;
  title_text text;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  select * into b
    from public.service_bookings
   where id = target_booking
     for update;

  if b is null then raise exception 'not_found'; end if;
  if uid is distinct from b.buyer_id then raise exception 'not_the_buyer'; end if;

  if b.order_id is not null then
    return b.order_id;
  end if;

  if b.status <> 'accepted' then
    raise exception 'booking_not_accepted';
  end if;

  if not public.can_receive_payouts(b.provider_id) then
    raise exception 'seller_cannot_receive_payouts';
  end if;

  select * into s
    from public.services
   where id = b.service_id;

  if s is null then
    raise exception 'service_not_found';
  end if;

  price := coalesce(b.quoted_price_cents, s.price_cents);
  if price is null or price <= 0 then
    raise exception 'booking_not_priced';
  end if;

  dep := least(greatest(coalesce(b.deposit_cents, 0), 0), price);
  b_bps := public.buyer_fee_bps();
  s_bps := public.seller_fee_bps_for(b.provider_id);
  b_fee := least(round(price * b_bps / 10000.0)::integer, public.buyer_fee_cap_cents());
  s_fee := round(price * s_bps / 10000.0)::integer;

  title_text := left(
    s.name || coalesce(' · ' || nullif(btrim(coalesce(b.tier_name, '')), ''), ''),
    160
  );

  insert into public.orders (
    buyer_id, seller_id, listing_id, title_snapshot,
    amount_cents, shipping_cents, deposit_cents, currency,
    buyer_fee_bps, seller_fee_bps, buyer_fee_cents, seller_fee_cents,
    inspection_hours, fulfilment, status
  )
  values (
    uid, b.provider_id, null, title_text,
    price, 0, dep, coalesce(s.currency, 'usd'),
    b_bps, s_bps, b_fee, s_fee,
    24, 'in_person', 'awaiting_payment'
  )
  returning id into oid;

  update public.service_bookings
     set order_id = oid,
         updated_at = now()
   where id = target_booking;

  return oid;
end;
$fn$;

revoke execute on function public.create_service_booking_order(uuid) from anon, public;
grant execute on function public.create_service_booking_order(uuid) to authenticated;

-- ============================================================================
-- 1B. Self-Serve Promos Lifecycle & Ad Attribution
-- ============================================================================
alter table public.promos
  add column if not exists brand_id uuid references public.brands(id) on delete set null,
  add column if not exists posting_as_type text not null default 'person',
  add column if not exists status text not null default 'active',
  add column if not exists tier text not null default 'starter',
  add column if not exists placement text not null default 'both',
  add column if not exists budget_cents integer not null default 1000,
  add column if not exists duration_days integer not null default 3,
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists impressions_count integer not null default 0,
  add column if not exists clicks_count integer not null default 0,
  add column if not exists stripe_payment_intent_id text,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.promos add constraint promos_posting_as_check
    check (posting_as_type in ('person', 'brand'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_status_check
    check (status in ('draft', 'pending_payment', 'active', 'paused', 'expired'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_tier_check
    check (tier in ('starter', 'growth', 'pro', 'elite'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_placement_check
    check (placement in ('feed', 'watch', 'both'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_budget_nonneg check (budget_cents >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_duration_range check (duration_days between 1 and 90);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.promos add constraint promos_counts_nonneg
    check (impressions_count >= 0 and clicks_count >= 0);
exception when duplicate_object then null; end $$;

create index if not exists idx_promos_active_placement
  on public.promos (status, placement, created_at desc);

revoke insert, update, delete on table public.promos from anon, authenticated;

drop policy if exists "public read promos" on public.promos;
drop policy if exists "public read active promos" on public.promos;
create policy "public read active promos" on public.promos
  for select to anon, authenticated
  using (status = 'active' and (ends_at is null or ends_at > now()));

drop policy if exists "author or manager reads own promos" on public.promos;
create policy "author or manager reads own promos" on public.promos
  for select to authenticated
  using (
    author_id = (select auth.uid())
    or (brand_id is not null and public.is_brand_manager(brand_id))
  );

-- Keep unified_feed 23-column signature exact while filtering out non-active/draft promos.
create or replace view public.unified_feed with (security_invoker='on') as
 select p.id,
    'post'::text as kind,
    p.content_type::text as subtype,
    p.author_id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    c.id as creature_id,
    c.name as creature_name,
    c.slug as creature_slug,
    c.avatar_url as creature_avatar,
    p.body as title,
    p.media_url,
    p.created_at,
    p.posting_as_type::text as posting_as_type,
    p.brand_id,
    b.name as brand_name,
    b.avatar_url as brand_avatar,
    b.slug as brand_slug,
    p.updated_at,
    p.group_id,
    g.slug as group_slug,
    g.name as group_name
   from public.posts p
     join public.profiles pr on pr.id = p.author_id
     left join public.creatures c on c.id = p.tagged_creature_id
     left join public.brands b on b.id = p.brand_id
     left join public.groups g on g.id = p.group_id
union all
 select l.id,
    'listing'::text as kind,
    null::text as subtype,
    l.seller_id as author_id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    c.id as creature_id,
    c.name as creature_name,
    c.slug as creature_slug,
    c.avatar_url as creature_avatar,
    l.title,
    l.media_url,
    l.created_at,
    l.posting_as_type::text as posting_as_type,
    l.brand_id,
    b.name as brand_name,
    b.avatar_url as brand_avatar,
    b.slug as brand_slug,
    l.updated_at,
    null::uuid as group_id,
    null::text as group_slug,
    null::text as group_name
   from public.listings l
     join public.profiles pr on pr.id = l.seller_id
     left join public.creatures c on c.id = l.creature_id
     left join public.brands b on b.id = l.brand_id
  where l.deleted_at is null
union all
 select pm.id,
    'promo'::text as kind,
    null::text as subtype,
    pm.author_id,
    pr.username,
    pr.display_name,
    pr.avatar_url,
    null::uuid as creature_id,
    null::text as creature_name,
    null::text as creature_slug,
    null::text as creature_avatar,
    pm.title,
    pm.media_url,
    pm.created_at,
    pm.posting_as_type::text as posting_as_type,
    pm.brand_id,
    b.name as brand_name,
    b.avatar_url as brand_avatar,
    b.slug as brand_slug,
    pm.updated_at,
    null::uuid as group_id,
    null::text as group_slug,
    null::text as group_name
   from public.promos pm
     join public.profiles pr on pr.id = pm.author_id
     left join public.brands b on b.id = pm.brand_id
  where pm.status = 'active'
    and (pm.ends_at is null or pm.ends_at > now());

create table if not exists public.promo_events (
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promos(id) on delete cascade,
  event_type text not null check (event_type in ('impression', 'click')),
  host_post_id uuid references public.posts(id) on delete set null,
  host_creator_id uuid references public.profiles(id) on delete set null,
  viewer_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_promo_events_promo on public.promo_events (promo_id, created_at desc);
create index if not exists idx_promo_events_creator on public.promo_events (host_creator_id, created_at desc);

alter table public.promo_events enable row level security;
revoke insert, update, delete on table public.promo_events from anon, authenticated;

drop policy if exists "promo author host or admin reads promo events" on public.promo_events;
create policy "promo author host or admin reads promo events" on public.promo_events
  for select to authenticated
  using (
    host_creator_id = (select auth.uid())
    or exists (
      select 1 from public.promos pm
       where pm.id = promo_events.promo_id
         and (
           pm.author_id = (select auth.uid())
           or (pm.brand_id is not null and public.is_brand_manager(pm.brand_id))
         )
    )
    or public.is_platform_admin()
  );

create or replace function public.upsert_promo_draft(
  target_promo uuid default null,
  target_brand uuid default null,
  title_json text default null,
  media text default null,
  tier_key text default 'starter',
  placement_mode text default 'both'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_title text := nullif(btrim(coalesce(title_json, '')), '');
  clean_media text := nullif(btrim(coalesce(media, '')), '');
  clean_tier text := coalesce(nullif(btrim(tier_key), ''), 'starter');
  clean_placement text := coalesce(nullif(btrim(placement_mode), ''), 'both');
  budget integer;
  days integer;
  p record;
  pid uuid;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if clean_title is null then raise exception 'promo_title_required'; end if;
  if clean_tier not in ('starter', 'growth', 'pro', 'elite') then raise exception 'invalid_promo_tier'; end if;
  if clean_placement not in ('feed', 'watch', 'both') then raise exception 'invalid_promo_placement'; end if;

  if target_brand is not null and not public.is_brand_manager(target_brand) then
    raise exception 'brand_denied';
  end if;

  budget := case clean_tier
    when 'elite' then 10000
    when 'pro' then 5000
    when 'growth' then 2500
    else 1000
  end;
  days := case clean_tier
    when 'elite' then 30
    when 'pro' then 14
    when 'growth' then 7
    else 3
  end;

  if target_promo is not null then
    select * into p from public.promos where id = target_promo for update;
    if p is null then raise exception 'not_found'; end if;
    if not (
      p.author_id = uid
      or (p.brand_id is not null and public.is_brand_manager(p.brand_id))
    ) then
      raise exception 'forbidden';
    end if;
    if p.stripe_payment_intent_id is not null then
      raise exception 'paid_campaign_immutable';
    end if;

    update public.promos
       set brand_id = target_brand,
           posting_as_type = case when target_brand is not null then 'brand' else 'person' end,
           title = clean_title,
           media_url = clean_media,
           tier = clean_tier,
           placement = clean_placement,
           budget_cents = budget,
           duration_days = days,
           status = 'draft',
           updated_at = now()
     where id = target_promo
     returning id into pid;
    return pid;
  end if;

  insert into public.promos (
    author_id, brand_id, posting_as_type, title, media_url,
    status, tier, placement, budget_cents, duration_days
  )
  values (
    uid, target_brand,
    case when target_brand is not null then 'brand' else 'person' end,
    clean_title, clean_media,
    'draft', clean_tier, clean_placement, budget, days
  )
  returning id into pid;

  return pid;
end;
$fn$;

revoke execute on function public.upsert_promo_draft(uuid, uuid, text, text, text, text) from anon, public;
grant execute on function public.upsert_promo_draft(uuid, uuid, text, text, text, text) to authenticated;

create or replace function public.set_promo_campaign_status(
  target_promo uuid,
  next_status text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  p record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  select * into p from public.promos where id = target_promo for update;
  if p is null then raise exception 'not_found'; end if;
  if not (
    p.author_id = uid
    or (p.brand_id is not null and public.is_brand_manager(p.brand_id))
  ) then
    raise exception 'forbidden';
  end if;

  if p.status = 'active' and next_status = 'paused' then
    update public.promos set status = 'paused', updated_at = now() where id = target_promo;
  elsif p.status = 'paused' and next_status = 'active' and p.stripe_payment_intent_id is not null then
    update public.promos set status = 'active', updated_at = now() where id = target_promo;
  elsif next_status = 'draft' and p.stripe_payment_intent_id is null then
    update public.promos set status = 'draft', updated_at = now() where id = target_promo;
  else
    raise exception 'invalid_promo_transition';
  end if;

  return target_promo;
end;
$fn$;

revoke execute on function public.set_promo_campaign_status(uuid, text) from anon, public;
grant execute on function public.set_promo_campaign_status(uuid, text) to authenticated;

create or replace function public.activate_paid_promo_campaign(
  target_promo uuid,
  payment_intent_id text,
  paid_cents integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  p record;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if nullif(btrim(coalesce(payment_intent_id, '')), '') is null then
    raise exception 'payment_intent_required';
  end if;

  select * into p from public.promos where id = target_promo for update;
  if p is null then raise exception 'not_found'; end if;
  if p.stripe_payment_intent_id = payment_intent_id then
    return p.id;
  end if;
  if paid_cents is null or paid_cents < p.budget_cents then
    raise exception 'insufficient_payment';
  end if;

  update public.promos
     set status = 'active',
         stripe_payment_intent_id = payment_intent_id,
         starts_at = coalesce(starts_at, now()),
         ends_at = coalesce(ends_at, now() + make_interval(days => duration_days)),
         updated_at = now()
   where id = target_promo;

  return p.id;
end;
$fn$;

revoke execute on function public.activate_paid_promo_campaign(uuid, text, integer) from anon, authenticated, public;
grant execute on function public.activate_paid_promo_campaign(uuid, text, integer) to service_role;

create or replace function public.record_promo_interaction(
  target_promo uuid,
  interaction text,
  host_post uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  v_host_creator uuid;
begin
  if interaction not in ('impression', 'click') then
    raise exception 'invalid_interaction';
  end if;

  if not exists (
    select 1 from public.promos pm
     where pm.id = target_promo
       and pm.status = 'active'
       and (pm.ends_at is null or pm.ends_at > now())
  ) then
    return;
  end if;

  if host_post is not null then
    select p.author_id into v_host_creator
      from public.posts p
     where p.id = host_post
       and p.deleted_at is null;
  end if;

  insert into public.promo_events (promo_id, event_type, host_post_id, host_creator_id, viewer_id)
  values (target_promo, interaction, host_post, v_host_creator, uid);

  if interaction = 'impression' then
    update public.promos
       set impressions_count = impressions_count + 1
     where id = target_promo;
  else
    update public.promos
       set clicks_count = clicks_count + 1
     where id = target_promo;
  end if;
end;
$fn$;

grant execute on function public.record_promo_interaction(uuid, text, uuid) to anon, authenticated;

-- ============================================================================
-- 1C. Video Views, Creator Monetization Settings, Tips & Subscription Webhook
-- ============================================================================
alter table public.posts
  add column if not exists view_count integer not null default 0;

do $$ begin
  alter table public.posts add constraint posts_view_count_nonneg check (view_count >= 0);
exception when duplicate_object then null; end $$;

create or replace function public.record_video_view(target_post uuid)
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.posts
     set view_count = view_count + 1
   where id = target_post
     and deleted_at is null
     and content_type in ('reel', 'long_video');
$fn$;

grant execute on function public.record_video_view(uuid) to anon, authenticated;

create table if not exists public.creator_monetization_settings (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  tips_enabled boolean not null default false,
  watch_ads_share_enabled boolean not null default false,
  merch_shelf_enabled boolean not null default true,
  affiliate_ftc_agreed_at timestamptz,
  default_affiliate_disclosure text check (
    default_affiliate_disclosure is null or length(default_affiliate_disclosure) <= 280
  ),
  updated_at timestamptz not null default now()
);

alter table public.creator_monetization_settings enable row level security;
revoke insert, update, delete on table public.creator_monetization_settings from anon, authenticated;

drop policy if exists "public read creator monetization settings" on public.creator_monetization_settings;
create policy "public read creator monetization settings" on public.creator_monetization_settings
  for select to anon, authenticated
  using (true);

create or replace function public.upsert_creator_monetization_settings(
  enable_tips boolean default false,
  enable_watch_ads_share boolean default false,
  enable_merch_shelf boolean default true,
  agree_affiliate_ftc boolean default false,
  disclosure text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  existing_ftc timestamptz;
  clean_disclosure text := nullif(btrim(coalesce(disclosure, '')), '');
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  if clean_disclosure is not null then
    clean_disclosure := left(clean_disclosure, 280);
  end if;

  select affiliate_ftc_agreed_at into existing_ftc
    from public.creator_monetization_settings
   where profile_id = uid;

  insert into public.creator_monetization_settings (
    profile_id, tips_enabled, watch_ads_share_enabled, merch_shelf_enabled,
    affiliate_ftc_agreed_at, default_affiliate_disclosure, updated_at
  )
  values (
    uid,
    coalesce(enable_tips, false),
    coalesce(enable_watch_ads_share, false),
    coalesce(enable_merch_shelf, true),
    case when agree_affiliate_ftc then coalesce(existing_ftc, now()) else existing_ftc end,
    clean_disclosure,
    now()
  )
  on conflict (profile_id) do update
    set tips_enabled = excluded.tips_enabled,
        watch_ads_share_enabled = excluded.watch_ads_share_enabled,
        merch_shelf_enabled = excluded.merch_shelf_enabled,
        affiliate_ftc_agreed_at = case
          when agree_affiliate_ftc then coalesce(creator_monetization_settings.affiliate_ftc_agreed_at, now())
          else null
        end,
        default_affiliate_disclosure = excluded.default_affiliate_disclosure,
        updated_at = now();
end;
$fn$;

revoke execute on function public.upsert_creator_monetization_settings(boolean, boolean, boolean, boolean, text) from anon, public;
grant execute on function public.upsert_creator_monetization_settings(boolean, boolean, boolean, boolean, text) to authenticated;

create table if not exists public.creator_tips (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete set null,
  live_stream_id uuid references public.live_streams(id) on delete set null,
  amount_cents integer not null check (amount_cents between 100 and 50000),
  platform_fee_cents integer not null check (platform_fee_cents >= 0),
  creator_net_cents integer not null check (
    creator_net_cents >= 0 and platform_fee_cents + creator_net_cents = amount_cents
  ),
  currency text not null default 'usd',
  message text check (message is null or length(message) <= 280),
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment', 'succeeded', 'transferred', 'refunded')),
  stripe_payment_intent_id text unique,
  stripe_transfer_id text,
  created_at timestamptz not null default now(),
  constraint creator_tips_no_self check (sender_id <> recipient_id)
);

create index if not exists idx_creator_tips_recipient on public.creator_tips (recipient_id, created_at desc);
create index if not exists idx_creator_tips_sender on public.creator_tips (sender_id, created_at desc);

alter table public.creator_tips enable row level security;
revoke insert, update, delete on table public.creator_tips from anon, authenticated;

drop policy if exists "tip parties or admin read creator tips" on public.creator_tips;
create policy "tip parties or admin read creator tips" on public.creator_tips
  for select to authenticated
  using (
    sender_id = (select auth.uid())
    or recipient_id = (select auth.uid())
    or public.is_platform_admin()
  );

create or replace function public.create_creator_tip(
  recipient uuid,
  tip_cents integer,
  tip_message text default null,
  target_post uuid default null,
  target_stream uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  tips_on boolean;
  fee_cents integer;
  net_cents integer;
  tid uuid;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if recipient = uid then raise exception 'creator_tips_no_self'; end if;
  if tip_cents is null or tip_cents < 100 or tip_cents > 50000 then
    raise exception 'invalid_tip_amount';
  end if;

  select cms.tips_enabled into tips_on
    from public.creator_monetization_settings cms
   where cms.profile_id = recipient;

  if coalesce(tips_on, false) is not true then
    raise exception 'tips_not_enabled';
  end if;

  if not public.can_receive_payouts(recipient) then
    raise exception 'seller_cannot_receive_payouts';
  end if;

  fee_cents := round(tip_cents * 0.05)::integer;
  net_cents := tip_cents - fee_cents;

  insert into public.creator_tips (
    sender_id, recipient_id, post_id, live_stream_id,
    amount_cents, platform_fee_cents, creator_net_cents, message, status
  )
  values (
    uid, recipient, target_post, target_stream,
    tip_cents, fee_cents, net_cents,
    left(nullif(btrim(coalesce(tip_message, '')), ''), 280),
    'awaiting_payment'
  )
  returning id into tid;

  return tid;
end;
$fn$;

revoke execute on function public.create_creator_tip(uuid, integer, text, uuid, uuid) from anon, public;
grant execute on function public.create_creator_tip(uuid, integer, text, uuid, uuid) to authenticated;

create or replace function public.record_creator_tip_payment(
  target_tip uuid,
  payment_intent_id text,
  paid_cents integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  t_row record;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if nullif(btrim(coalesce(payment_intent_id, '')), '') is null then
    raise exception 'payment_intent_required';
  end if;

  select * into t_row from public.creator_tips where id = target_tip for update;
  if t_row is null then raise exception 'not_found'; end if;
  if t_row.stripe_payment_intent_id = payment_intent_id then
    return t_row.id;
  end if;
  if paid_cents is null or paid_cents < t_row.amount_cents then
    raise exception 'insufficient_payment';
  end if;

  update public.creator_tips
     set status = case when status = 'awaiting_payment' then 'succeeded' else status end,
         stripe_payment_intent_id = payment_intent_id
   where id = target_tip;

  return t_row.id;
end;
$fn$;

revoke execute on function public.record_creator_tip_payment(uuid, text, integer) from anon, authenticated, public;
grant execute on function public.record_creator_tip_payment(uuid, text, integer) to service_role;

create or replace function public.activate_paid_subscription(
  target_profile uuid,
  target_tier text,
  stripe_sub_id text,
  period_end timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  t record;
  sid uuid;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if not public.is_flag_enabled('subscriptions_enabled') then
    raise exception 'subscriptions_disabled';
  end if;
  if nullif(btrim(coalesce(stripe_sub_id, '')), '') is null then
    raise exception 'stripe_subscription_required';
  end if;

  select * into t from public.subscription_tiers where key = target_tier;
  if t is null then raise exception 'unknown_tier'; end if;
  if not t.enabled then raise exception 'tier_not_available'; end if;

  select id into sid
    from public.subscriptions
   where stripe_subscription_id = stripe_sub_id
     and status = 'active'
   limit 1;

  if sid is not null then
    update public.subscriptions
       set current_period_end = coalesce(period_end, current_period_end)
     where id = sid;
    return sid;
  end if;

  update public.subscriptions
     set status = 'cancelled'
   where profile_id = target_profile
     and status = 'active';

  insert into public.subscriptions (
    profile_id, tier_key, status, stripe_subscription_id, current_period_end
  )
  values (
    target_profile, target_tier, 'active', stripe_sub_id, period_end
  )
  returning id into sid;

  return sid;
end;
$fn$;

revoke execute on function public.activate_paid_subscription(uuid, text, text, timestamptz) from anon, authenticated, public;
grant execute on function public.activate_paid_subscription(uuid, text, text, timestamptz) to service_role;

create or replace function public.cancel_stripe_subscription(stripe_sub_id text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  update public.subscriptions
     set status = 'cancelled'
   where stripe_subscription_id = stripe_sub_id
     and status <> 'cancelled';
end;
$fn$;

revoke execute on function public.cancel_stripe_subscription(text) from anon, authenticated, public;
grant execute on function public.cancel_stripe_subscription(text) to service_role;

-- ============================================================================
-- 1D. Cross-Platform Social Connections & Syndication Logs
-- ============================================================================
create table if not exists public.social_connections (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram', 'tiktok', 'webhook')),
  account_handle text,
  external_account_id text,
  channel_rss_url text,
  webhook_url text,
  access_token_secret text,
  refresh_token_secret text,
  token_expires_at timestamptz,
  auto_syndicate boolean not null default true,
  status text not null default 'connected' check (status in ('connected', 'expired', 'revoked')),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_social_connections_unique
  on public.social_connections (
    profile_id,
    coalesce(brand_id, '00000000-0000-0000-0000-000000000000'::uuid),
    platform
  );

alter table public.social_connections enable row level security;

-- Secret columns (access_token_secret, refresh_token_secret, webhook_url) are strictly revoked
-- from anon and authenticated; only service_role dispatches through get_author_dispatch_connections.
revoke all on public.social_connections from anon, authenticated, public;
grant select (
  id, profile_id, brand_id, platform, account_handle, external_account_id,
  channel_rss_url, auto_syndicate, status, last_synced_at, created_at, updated_at
) on public.social_connections to authenticated;
grant all on public.social_connections to service_role;

drop policy if exists "owner or brand manager reads social connections" on public.social_connections;
create policy "owner or brand manager reads social connections" on public.social_connections
  for select to authenticated
  using (
    profile_id = (select auth.uid())
    or (brand_id is not null and public.is_brand_manager(brand_id))
  );

create or replace function public.upsert_social_connection(
  target_brand uuid default null,
  target_platform text default 'webhook',
  handle text default null,
  external_id text default null,
  rss_url text default null,
  webhook text default null,
  enable_auto boolean default true,
  mark_synced boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  existing_id uuid;
  cid uuid;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if target_platform not in ('youtube', 'facebook', 'instagram', 'tiktok', 'webhook') then
    raise exception 'invalid_platform';
  end if;
  if target_brand is not null and not public.is_brand_manager(target_brand) then
    raise exception 'brand_denied';
  end if;

  select id into existing_id
    from public.social_connections
   where profile_id = uid
     and brand_id is not distinct from target_brand
     and platform = target_platform
     for update;

  if existing_id is not null then
    update public.social_connections
       set account_handle = coalesce(nullif(btrim(handle), ''), account_handle),
           external_account_id = coalesce(nullif(btrim(external_id), ''), external_account_id),
           channel_rss_url = coalesce(nullif(btrim(rss_url), ''), channel_rss_url),
           webhook_url = coalesce(nullif(btrim(webhook), ''), webhook_url),
           auto_syndicate = coalesce(enable_auto, auto_syndicate),
           status = 'connected',
           last_synced_at = case when mark_synced then now() else last_synced_at end,
           updated_at = now()
     where id = existing_id
     returning id into cid;
    return cid;
  end if;

  insert into public.social_connections (
    profile_id, brand_id, platform, account_handle, external_account_id,
    channel_rss_url, webhook_url, auto_syndicate, status, last_synced_at
  )
  values (
    uid, target_brand, target_platform,
    nullif(btrim(coalesce(handle, '')), ''),
    nullif(btrim(coalesce(external_id, '')), ''),
    nullif(btrim(coalesce(rss_url, '')), ''),
    nullif(btrim(coalesce(webhook, '')), ''),
    coalesce(enable_auto, true),
    'connected',
    case when mark_synced then now() else null end
  )
  returning id into cid;

  return cid;
end;
$fn$;

revoke execute on function public.upsert_social_connection(uuid, text, text, text, text, text, boolean, boolean) from anon, public;
grant execute on function public.upsert_social_connection(uuid, text, text, text, text, text, boolean, boolean) to authenticated;

create or replace function public.save_oauth_social_connection(
  target_profile uuid,
  target_brand uuid,
  target_platform text,
  handle text default null,
  external_id text default null,
  access_token text default null,
  refresh_token text default null,
  expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  existing_id uuid;
  cid uuid;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  select id into existing_id
    from public.social_connections
   where profile_id = target_profile
     and brand_id is not distinct from target_brand
     and platform = target_platform
     for update;

  if existing_id is not null then
    update public.social_connections
       set account_handle = coalesce(nullif(btrim(handle), ''), account_handle),
           external_account_id = coalesce(nullif(btrim(external_id), ''), external_account_id),
           access_token_secret = coalesce(access_token, access_token_secret),
           refresh_token_secret = coalesce(refresh_token, refresh_token_secret),
           token_expires_at = coalesce(expires_at, token_expires_at),
           status = 'connected',
           updated_at = now()
     where id = existing_id
     returning id into cid;
    return cid;
  end if;

  insert into public.social_connections (
    profile_id, brand_id, platform, account_handle, external_account_id,
    access_token_secret, refresh_token_secret, token_expires_at, status
  )
  values (
    target_profile, target_brand, target_platform,
    nullif(btrim(coalesce(handle, '')), ''),
    nullif(btrim(coalesce(external_id, '')), ''),
    access_token, refresh_token, expires_at, 'connected'
  )
  returning id into cid;

  return cid;
end;
$fn$;

revoke execute on function public.save_oauth_social_connection(uuid, uuid, text, text, text, text, text, timestamptz) from anon, authenticated, public;
grant execute on function public.save_oauth_social_connection(uuid, uuid, text, text, text, text, text, timestamptz) to service_role;

create or replace function public.disconnect_social_connection(connection_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  c record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  select * into c from public.social_connections where id = connection_id for update;
  if c is null then raise exception 'not_found'; end if;
  if not (c.profile_id = uid or (c.brand_id is not null and public.is_brand_manager(c.brand_id))) then
    raise exception 'forbidden';
  end if;

  delete from public.social_connections where id = connection_id;
end;
$fn$;

revoke execute on function public.disconnect_social_connection(uuid) from anon, public;
grant execute on function public.disconnect_social_connection(uuid) to authenticated;

create or replace function public.get_author_dispatch_connections(
  target_author uuid,
  target_brand uuid default null
)
returns table (
  id uuid,
  platform text,
  account_handle text,
  external_account_id text,
  webhook_url text,
  access_token_secret text,
  token_expires_at timestamptz,
  auto_syndicate boolean
)
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  return query
    select sc.id, sc.platform, sc.account_handle, sc.external_account_id,
           sc.webhook_url, sc.access_token_secret, sc.token_expires_at, sc.auto_syndicate
      from public.social_connections sc
     where sc.status = 'connected'
       and sc.auto_syndicate = true
       and (
         (target_brand is not null and sc.brand_id = target_brand)
         or (sc.profile_id = target_author and sc.brand_id is null)
       );
end;
$fn$;

revoke execute on function public.get_author_dispatch_connections(uuid, uuid) from anon, authenticated, public;
grant execute on function public.get_author_dispatch_connections(uuid, uuid) to service_role;

create table if not exists public.syndication_logs (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null,
  status text not null check (status in ('queued', 'sent', 'failed', 'skipped')),
  external_post_url text,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists idx_syndication_logs_author
  on public.syndication_logs (author_id, created_at desc);

alter table public.syndication_logs enable row level security;

drop policy if exists "author reads own syndication logs" on public.syndication_logs;
create policy "author reads own syndication logs" on public.syndication_logs
  for select to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "author inserts own syndication logs" on public.syndication_logs;
create policy "author inserts own syndication logs" on public.syndication_logs
  for insert to authenticated
  with check (author_id = (select auth.uid()));
