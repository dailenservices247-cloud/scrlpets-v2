-- Batch R3 + Security Gate 3 Migration
-- 1. Owner-only my_profile_location() RPC (keeping profiles.postal_code/lat/lon private)
-- 2. Partial unique index idx_listings_brand_external_sku_uniq for idempotent Shopify/CSV syncs
-- 3. notification_preferences + push_tokens + preference-enforced notify() + DM/order/booking triggers
-- 4. Verified reviews extended to released orders & completed service bookings + points_on_review() fix
-- 5. Per-litter buyer_applications waitlists & structured breeder screening columns
-- 6. inbox_conversation_summaries() RPC & feed_rows_paginated() SQL listing filter

-- ============================================================================
-- 1. Owner-only location reader (never exposes lat/lon or grants SELECT)
-- ============================================================================
create or replace function public.my_profile_location()
returns table (
  city text,
  state_code text,
  postal_code text
)
language sql
stable
security definer
set search_path = public
as $fn$
  select p.city, p.state_code, p.postal_code
    from public.profiles p
   where p.id = (select auth.uid());
$fn$;

revoke execute on function public.my_profile_location() from anon, public;
grant execute on function public.my_profile_location() to authenticated;

-- ============================================================================
-- 2. Idempotent Per-Brand Shopify / External SKU Index on Listings
-- ============================================================================
with ranked_skus as (
  select
    id,
    row_number() over (
      partition by brand_id, external_sku
      order by created_at desc, id desc
    ) as rn
  from public.listings
  where brand_id is not null
    and external_sku is not null
    and deleted_at is null
)
update public.listings l
   set deleted_at = now()
  from ranked_skus r
 where l.id = r.id
   and r.rn > 1;

create unique index if not exists idx_listings_brand_external_sku_uniq
  on public.listings (brand_id, external_sku)
  where brand_id is not null and external_sku is not null and deleted_at is null;

-- ============================================================================
-- 3. Postgres Notification Preferences, Push Tokens & Transactional Triggers
-- ============================================================================
create table if not exists public.notification_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  messages boolean not null default true,
  orders boolean not null default true check (orders = true),
  milestones boolean not null default true,
  pack_activity boolean not null default true,
  sounds boolean not null default true,
  email_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists "own read notification preferences" on public.notification_preferences;
create policy "own read notification preferences" on public.notification_preferences
  for select to authenticated
  using (profile_id = (select auth.uid()));

drop policy if exists "own insert notification preferences" on public.notification_preferences;
create policy "own insert notification preferences" on public.notification_preferences
  for insert to authenticated
  with check (profile_id = (select auth.uid()));

drop policy if exists "own update notification preferences" on public.notification_preferences;
create policy "own update notification preferences" on public.notification_preferences
  for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  token text not null check (length(btrim(token)) between 8 and 512),
  platform text not null check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_tokens_profile_token_uniq unique (profile_id, token)
);

create index if not exists idx_push_tokens_profile
  on public.push_tokens (profile_id, updated_at desc);

alter table public.push_tokens enable row level security;
revoke all on table public.push_tokens from anon, public;

drop policy if exists "own read push tokens" on public.push_tokens;
create policy "own read push tokens" on public.push_tokens
  for select to authenticated
  using (profile_id = (select auth.uid()));

drop policy if exists "own insert push tokens" on public.push_tokens;
create policy "own insert push tokens" on public.push_tokens
  for insert to authenticated
  with check (profile_id = (select auth.uid()));

drop policy if exists "own update push tokens" on public.push_tokens;
create policy "own update push tokens" on public.push_tokens
  for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

drop policy if exists "own delete push tokens" on public.push_tokens;
create policy "own delete push tokens" on public.push_tokens
  for delete to authenticated
  using (profile_id = (select auth.uid()));

create or replace function public.upsert_push_token(
  device_token text,
  device_platform text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_token text := btrim(coalesce(device_token, ''));
  clean_platform text := lower(btrim(coalesce(device_platform, '')));
  tid uuid;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if length(clean_token) < 8 or length(clean_token) > 512 then
    raise exception 'invalid_push_token';
  end if;
  if clean_platform not in ('ios', 'android', 'web') then
    raise exception 'invalid_push_platform';
  end if;

  -- If the same device token belonged to an earlier user on the shared device, reassign cleanly.
  delete from public.push_tokens
   where token = clean_token
     and profile_id <> uid;

  insert into public.push_tokens (profile_id, token, platform, updated_at)
  values (uid, clean_token, clean_platform, now())
  on conflict (profile_id, token) do update
    set platform = excluded.platform,
        updated_at = now()
  returning id into tid;

  return tid;
end;
$fn$;

revoke execute on function public.upsert_push_token(text, text) from anon, public;
grant execute on function public.upsert_push_token(text, text) to authenticated;

create or replace function public.remove_push_token(device_token text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'auth_required'; end if;
  delete from public.push_tokens
   where profile_id = uid
     and token = btrim(coalesce(device_token, ''));
end;
$fn$;

revoke execute on function public.remove_push_token(text) from anon, public;
grant execute on function public.remove_push_token(text) to authenticated;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array[
    'follow','reaction','comment','comment_reply','inquiry',
    'pack_invite','pack_accepted','saved_search_match',
    'message','order_update','service_booking','application_update'
  ]));

alter table public.notifications drop constraint if exists notifications_target_kind_check;
alter table public.notifications add constraint notifications_target_kind_check
  check (target_kind is null or target_kind = any (array[
    'post','comment','listing','profile','pack_link',
    'conversation','order','service_booking','litter'
  ]));

create or replace function public.notify(
  target_recipient uuid,
  target_actor uuid,
  notification_kind text,
  ref_kind text default null,
  ref_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  prefs record;
  allow_send boolean := true;
begin
  if target_recipient is null then return; end if;
  if target_actor is null and notification_kind not in ('order_update', 'service_booking', 'application_update') then
    return;
  end if;
  if target_actor is not null then
    if target_recipient = target_actor then return; end if;
    if public.is_blocked_between(target_recipient, target_actor) then return; end if;
  end if;

  select messages, milestones, pack_activity
    into prefs
    from public.notification_preferences
   where profile_id = target_recipient;

  if found then
    if notification_kind in ('message', 'inquiry') then
      allow_send := prefs.messages;
    elsif notification_kind in ('follow', 'reaction', 'comment', 'comment_reply', 'pack_invite', 'pack_accepted') then
      allow_send := prefs.pack_activity;
    elsif notification_kind in ('saved_search_match') then
      allow_send := prefs.milestones;
    else
      -- Transactional / Held Payment safety notifications are always delivered.
      allow_send := true;
    end if;
  end if;

  if not allow_send then return; end if;

  insert into public.notifications (recipient_id, actor_id, kind, target_kind, target_id)
  values (target_recipient, target_actor, notification_kind, ref_kind, ref_id);
end;
$fn$;

revoke execute on function public.notify(uuid, uuid, text, text, uuid) from anon, authenticated, public;

create or replace function public.notify_pack_events()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(new.addressee_id, new.requester_id, 'pack_invite', 'pack_link', new.id);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    perform public.notify(new.requester_id, new.addressee_id, 'pack_accepted', 'pack_link', new.id);
  end if;
  return new;
end; $fn$;

create or replace function public.on_dm_message_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  conv record;
  recipient uuid;
begin
  select id, user_a, user_b, status
    into conv
    from public.conversations
   where id = new.conversation_id;
  if not found or conv.status = 'declined' then return new; end if;

  recipient := case when new.sender_id = conv.user_a then conv.user_b else conv.user_a end;
  perform public.notify(recipient, new.sender_id, 'message', 'conversation', conv.id);
  return new;
end;
$fn$;

drop trigger if exists trg_notify_on_dm_message on public.messages;
create trigger trg_notify_on_dm_message
after insert on public.messages
for each row execute function public.on_dm_message_notify();

create or replace function public.on_order_event_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  o record;
  counterparty uuid;
begin
  if new.to_status not in (
    'awaiting_payment', 'deposit_held', 'funds_held',
    'dispatched', 'inspection', 'released', 'disputed', 'refunded', 'cancelled'
  ) then
    return new;
  end if;

  select id, buyer_id, seller_id
    into o
    from public.orders
   where id = new.order_id;
  if not found then return new; end if;

  if new.actor_id = o.buyer_id then
    perform public.notify(o.seller_id, o.buyer_id, 'order_update', 'order', o.id);
  elsif new.actor_id = o.seller_id then
    perform public.notify(o.buyer_id, o.seller_id, 'order_update', 'order', o.id);
  else
    -- System / webhook / admin transition: notify both parties safely.
    perform public.notify(o.buyer_id, o.seller_id, 'order_update', 'order', o.id);
    perform public.notify(o.seller_id, o.buyer_id, 'order_update', 'order', o.id);
  end if;

  return new;
end;
$fn$;

drop trigger if exists trg_notify_on_order_event on public.order_events;
create trigger trg_notify_on_order_event
after insert on public.order_events
for each row execute function public.on_order_event_notify();

create or replace function public.on_service_booking_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if tg_op = 'INSERT' and new.status = 'requested' then
    perform public.notify(new.provider_id, new.buyer_id, 'service_booking', 'service_booking', new.id);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status in ('accepted', 'declined', 'completed', 'funds_held') then
      perform public.notify(new.buyer_id, new.provider_id, 'service_booking', 'service_booking', new.id);
    elsif new.status = 'cancelled' then
      perform public.notify(new.provider_id, new.buyer_id, 'service_booking', 'service_booking', new.id);
      perform public.notify(new.buyer_id, new.provider_id, 'service_booking', 'service_booking', new.id);
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists trg_notify_on_service_booking on public.service_bookings;
create trigger trg_notify_on_service_booking
after insert or update on public.service_bookings
for each row execute function public.on_service_booking_notify();

-- ============================================================================
-- 4. Reviews Linked to Released Orders & Completed Service Bookings
-- ============================================================================
alter table public.reviews
  alter column application_id drop not null,
  add column if not exists order_id uuid references public.orders(id) on delete cascade,
  add column if not exists service_booking_id uuid references public.service_bookings(id) on delete cascade;

do $$ begin
  alter table public.reviews add constraint reviews_exactly_one_source_check
    check (num_nonnulls(application_id, order_id, service_booking_id) = 1);
exception when duplicate_object then null; end $$;

create unique index if not exists reviews_one_per_order_idx
  on public.reviews (order_id)
  where order_id is not null;

create unique index if not exists reviews_one_per_service_booking_idx
  on public.reviews (service_booking_id)
  where service_booking_id is not null;

create or replace function public.touch_review_updated_at()
returns trigger language plpgsql as $fn$
begin
  new.updated_at := now();
  new.application_id := old.application_id;
  new.order_id := old.order_id;
  new.service_booking_id := old.service_booking_id;
  new.reviewer_id := old.reviewer_id;
  new.subject_id := old.subject_id;
  return new;
end;
$fn$;

drop policy if exists "buyer reviews a confirmed handover" on public.reviews;
create policy "buyer reviews a confirmed handover" on public.reviews
  for insert to authenticated
  with check (
    reviewer_id = (select auth.uid())
    and not public.is_suspended((select auth.uid()))
    and num_nonnulls(application_id, order_id, service_booking_id) = 1
    and (
      (
        application_id is not null
        and public.is_handover_complete(application_id)
        and exists (
          select 1 from public.buyer_applications a
           where a.id = reviews.application_id
             and a.buyer_id = (select auth.uid())
             and a.seller_id = reviews.subject_id
        )
      )
      or (
        order_id is not null
        and exists (
          select 1 from public.orders o
           where o.id = reviews.order_id
             and o.status = 'released'
             and o.buyer_id = (select auth.uid())
             and o.seller_id = reviews.subject_id
        )
      )
      or (
        service_booking_id is not null
        and exists (
          select 1 from public.service_bookings sb
           where sb.id = reviews.service_booking_id
             and sb.status = 'completed'
             and sb.buyer_id = (select auth.uid())
             and sb.provider_id = reviews.subject_id
        )
      )
    )
  );

create or replace function public.points_on_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  rtype text;
  rid uuid;
begin
  if new.application_id is not null then
    rtype := 'application';
    rid := new.application_id;
  elsif new.order_id is not null then
    rtype := 'order';
    rid := new.order_id;
  else
    rtype := 'service_booking';
    rid := new.service_booking_id;
  end if;

  perform public.award_points(new.reviewer_id, 100, 'review_written', rtype, rid);
  perform public.award_points(new.subject_id, 100, 'review_received', rtype, rid);
  return new;
end;
$fn$;

-- ============================================================================
-- 5. Per-Litter Buyer Applications Waitlists & Breeder Screening Fields
-- ============================================================================
alter table public.buyer_applications
  add column if not exists litter_id uuid references public.litters(id) on delete set null,
  add column if not exists preferred_sex text,
  add column if not exists intended_purpose text;

do $$ begin
  alter table public.buyer_applications add constraint buyer_applications_preferred_sex_check
    check (preferred_sex is null or preferred_sex in ('any', 'male', 'female'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.buyer_applications add constraint buyer_applications_purpose_check
    check (intended_purpose is null or intended_purpose in ('companion', 'show_breeding', 'working_sport', 'therapy'));
exception when duplicate_object then null; end $$;

drop index if exists public.idx_one_open_waitlist;

create unique index if not exists idx_one_open_litter_waitlist
  on public.buyer_applications (buyer_id, litter_id)
  where status = 'submitted' and listing_id is null and litter_id is not null;

create unique index if not exists idx_one_open_general_waitlist
  on public.buyer_applications (buyer_id, seller_id)
  where status = 'submitted' and listing_id is null and litter_id is null;

create index if not exists idx_applications_litter
  on public.buyer_applications (litter_id, created_at desc)
  where litter_id is not null;

drop policy if exists "buyer submits application" on public.buyer_applications;
create policy "buyer submits application" on public.buyer_applications
  for insert to authenticated
  with check (
    buyer_id = (select auth.uid())
    and status = 'submitted'
    and decided_at is null
    and decided_by is null
    and not public.is_suspended((select auth.uid()))
    and (
      litter_id is null
      or exists (
        select 1 from public.litters l
         where l.id = buyer_applications.litter_id
           and l.owner_id = buyer_applications.seller_id
      )
    )
    and not exists (
      select 1 from public.blocks b
       where (b.blocker_id = buyer_applications.seller_id and b.blocked_id = (select auth.uid()))
          or (b.blocker_id = (select auth.uid()) and b.blocked_id = buyer_applications.seller_id)
    )
  );

-- ============================================================================
-- 6. Inbox N+1 Elimination RPC & Feed Pagination Listing Filter
-- ============================================================================
create or replace function public.inbox_conversation_summaries()
returns table (
  conversation_id uuid,
  user_a uuid,
  user_b uuid,
  status text,
  initiated_by uuid,
  accepted_at timestamptz,
  created_at timestamptz,
  last_body text,
  last_sender_id uuid,
  last_created_at timestamptz,
  is_unread boolean
)
language sql
stable
security invoker
set search_path = public
as $fn$
  select
    c.id as conversation_id,
    c.user_a,
    c.user_b,
    c.status,
    c.initiated_by,
    c.accepted_at,
    c.created_at,
    lm.body as last_body,
    lm.sender_id as last_sender_id,
    lm.created_at as last_created_at,
    case
      when lm.created_at is null then false
      when lm.sender_id = (select auth.uid()) then false
      when cr.last_read_at is null then true
      else lm.created_at > cr.last_read_at
    end as is_unread
  from public.conversations c
  left join lateral (
    select m.body, m.sender_id, m.created_at
      from public.messages m
     where m.conversation_id = c.id
     order by m.created_at desc
     limit 1
  ) lm on true
  left join public.conversation_reads cr
    on cr.conversation_id = c.id
   and cr.profile_id = (select auth.uid())
  where (select auth.uid()) in (c.user_a, c.user_b)
    and not exists (
      select 1 from public.blocked_profile_ids() b
       where b.profile_id = case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end
    )
  order by coalesce(lm.created_at, c.created_at) desc;
$fn$;

revoke execute on function public.inbox_conversation_summaries() from anon, public;
grant execute on function public.inbox_conversation_summaries() to authenticated;

create or replace function public.feed_rows_paginated(
  following_only boolean default false,
  hide_fixtures boolean default false,
  cursor_created_at timestamptz default null,
  cursor_id uuid default null,
  page_size integer default 24
)
returns setof public.unified_feed
language sql
stable
security invoker
set search_path = public
as $fn$
  select f.*
    from public.unified_feed f
   where
     -- In production (hide_fixtures=true), feed drops inline listings (market owns listings)
     -- so imported merch catalogs never starve Page 1 before TypeScript shaping.
     (not hide_fixtures or (f.kind <> 'listing' and (f.title is null or f.title not like 'E2E %')))
     and not exists (
       select 1 from public.blocked_profile_ids() b
        where b.profile_id = f.author_id
     )
     and (
       not following_only
       or f.author_id = (select auth.uid())
       or exists (
         select 1 from public.follows fo
          where fo.follower_id = (select auth.uid())
            and fo.following_id = f.author_id
       )
     )
     and (
       cursor_created_at is null
       or f.created_at < cursor_created_at
       or (
         f.created_at = cursor_created_at
         and cursor_id is not null
         and f.id < cursor_id
       )
     )
   order by f.created_at desc, f.id desc
   limit greatest(1, least(coalesce(page_size, 24), 100));
$fn$;

grant execute on function public.feed_rows_paginated(boolean, boolean, timestamptz, uuid, integer)
  to anon, authenticated;
