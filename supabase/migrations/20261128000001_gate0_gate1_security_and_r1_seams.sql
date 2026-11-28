-- Option A: Security Gate 0 + Gate 1 & Batch R1 Product Seam Hardening
-- Closes SEC-C01, SEC-H04, SEC-H05, SEC-H06, SEC-M02, SEC-M03, SEC-M04, SEC-M05
-- and G-P0-01 (pending_payment promo lifecycle) + G-P1-02 (system order message).

-- ============================================================================
-- 1. Promos: safe destinationUrl validation & pending_payment transition
-- ============================================================================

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
  payload jsonb;
  dest_url text := '';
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

  if left(clean_title, 1) = '{' then
    begin
      payload := clean_title::jsonb;
    exception when others then
      raise exception 'invalid_promo_payload';
    end;
    dest_url := btrim(coalesce(payload ->> 'destinationUrl', ''));
    if dest_url <> '' then
      if dest_url ~ '[[:cntrl:]]'
         or not (
           dest_url ~* '^https?://'
           or (dest_url ~ '^/' and dest_url !~ '^//' and position(chr(92) in dest_url) = 0)
         ) then
        raise exception 'invalid_destination_url';
      end if;
    end if;
  end if;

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
  elsif p.status in ('draft', 'pending_payment')
    and next_status in ('draft', 'pending_payment')
    and p.stripe_payment_intent_id is null then
    update public.promos set status = next_status, updated_at = now() where id = target_promo;
  else
    raise exception 'invalid_promo_transition';
  end if;

  return target_promo;
end;
$fn$;

revoke execute on function public.set_promo_campaign_status(uuid, text) from anon, public;
grant execute on function public.set_promo_campaign_status(uuid, text) to authenticated;


-- ============================================================================
-- 2. Transport Quotes: party authorization, awaiting_payment lock & verified hauler
-- ============================================================================

create or replace function public.request_transport_quote(
  service_id uuid,
  pickup_reg text,
  delivery_reg text,
  target_date date default null,
  req_notes text default null,
  target_order uuid default null,
  target_conv uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  svc record;
  ord record;
  qid uuid;
  p_reg text := upper(btrim(coalesce(pickup_reg, '')));
  d_reg text := upper(btrim(coalesce(delivery_reg, '')));
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if p_reg = '' or d_reg = '' then raise exception 'route_required'; end if;

  select * into svc from public.services where id = service_id and active;
  if svc is null then raise exception 'service_not_found'; end if;
  if svc.category <> 'transport' then raise exception 'not_a_transport_service'; end if;
  if svc.owner_id = uid then raise exception 'cannot_quote_self'; end if;
  if not (public.can_transport(svc.owner_id) and public.can_receive_payouts(svc.owner_id)) then
    raise exception 'transporter_not_verified';
  end if;

  if target_order is not null then
    select * into ord from public.orders where id = target_order for update;
    if ord is null then raise exception 'order_not_found'; end if;
    if uid not in (ord.buyer_id, ord.seller_id) then
      raise exception 'not_order_party';
    end if;
    if svc.owner_id in (ord.buyer_id, ord.seller_id) then
      raise exception 'cannot_quote_order_party';
    end if;
    if ord.status not in ('draft', 'awaiting_payment') then
      raise exception 'order_not_awaiting_payment';
    end if;
  end if;

  insert into public.transport_quotes (
    order_id, conversation_id, service_id, provider_id, requester_id,
    pickup_region, delivery_region, quoted_cents, surcharge_cents,
    payout_policy_snapshot, target_pickup_date, status, notes
  )
  values (
    target_order, target_conv, svc.id, svc.owner_id, uid,
    p_reg, d_reg, svc.price_cents,
    greatest(500, round(coalesce(svc.price_cents, 10000) * 0.05)::integer),
    svc.payout_policy, target_date, 'requested', nullif(btrim(req_notes), '')
  )
  returning id into qid;

  return qid;
end;
$fn$;

revoke execute on function public.request_transport_quote(uuid, text, text, date, text, uuid, uuid) from anon, public;
grant execute on function public.request_transport_quote(uuid, text, text, date, text, uuid, uuid) to authenticated;

create or replace function public.accept_transport_quote(quote_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  q record;
  ord record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  select * into q from public.transport_quotes where id = quote_id for update;
  if q is null then raise exception 'quote_not_found'; end if;
  if q.requester_id <> uid then raise exception 'not_the_requester'; end if;
  if q.status <> 'quoted' then raise exception 'quote_not_in_quoted_state'; end if;
  if not (public.can_transport(q.provider_id) and public.can_receive_payouts(q.provider_id)) then
    raise exception 'transporter_not_verified';
  end if;

  if q.order_id is not null then
    select * into ord from public.orders where id = q.order_id for update;
    if ord is null then raise exception 'order_not_found'; end if;
    if uid not in (ord.buyer_id, ord.seller_id) then
      raise exception 'not_order_party';
    end if;
    if q.provider_id in (ord.buyer_id, ord.seller_id) then
      raise exception 'cannot_quote_order_party';
    end if;
    if ord.status not in ('draft', 'awaiting_payment') then
      raise exception 'order_not_awaiting_payment';
    end if;
  end if;

  update public.transport_quotes set status = 'accepted', updated_at = now() where id = quote_id;

  if q.order_id is not null then
    update public.orders set
      transporter_id = q.provider_id,
      transport_cents = q.quoted_cents,
      transport_surcharge_cents = q.surcharge_cents,
      transport_payout_policy = q.payout_policy_snapshot,
      fulfilment = 'transported',
      pickup_region = q.pickup_region,
      delivery_region = q.delivery_region,
      updated_at = now()
    where id = q.order_id;
  end if;
end;
$fn$;

revoke execute on function public.accept_transport_quote(uuid) from anon, public;
grant execute on function public.accept_transport_quote(uuid) to authenticated;


-- ============================================================================
-- 3. System Order Message helper (service_role only, used by webhooks)
-- ============================================================================

create or replace function public.post_system_order_message(
  target_order uuid,
  body text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ord record;
  clean_body text := nullif(btrim(coalesce(body, '')), '');
  msg_id uuid;
begin
  if current_user not in ('postgres', 'service_role')
     and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if clean_body is null then
    raise exception 'message_body_required';
  end if;

  select id, seller_id, transporter_id into ord
    from public.orders
   where id = target_order;

  if ord.id is null then
    raise exception 'order_not_found';
  end if;

  insert into public.order_messages (order_id, sender_id, body)
  values (target_order, coalesce(ord.transporter_id, ord.seller_id), left(clean_body, 4000))
  returning id into msg_id;

  return msg_id;
end;
$fn$;

revoke all on function public.post_system_order_message(uuid, text) from public, anon, authenticated;
grant execute on function public.post_system_order_message(uuid, text) to service_role;


-- ============================================================================
-- 4. Profiles GPS / Postal Privacy + search_profiles_public + search_marketplace_by_location
-- ============================================================================

revoke select on public.profiles from anon, authenticated, public;
grant select (
  id, username, display_name, avatar_url, created_at, bio,
  tree_privacy, show_read_receipts, breeds_animals, cover_url,
  species_interests, onboarded_at, username_changed_at, city, state_code
) on public.profiles to anon, authenticated;

create or replace function public.search_profiles_public(
  search_pattern text default null,
  filter_state text default null,
  filter_city text default null,
  filter_postal_code text default null,
  origin_lat double precision default null,
  origin_lon double precision default null,
  radius_miles double precision default null,
  row_limit integer default 20
)
returns table (
  username text,
  display_name text,
  avatar_url text,
  city text,
  state_code text,
  distance_miles integer
)
language sql
stable
security definer
set search_path = public
as $fn$
  with params as (
    select
      nullif(btrim(search_pattern), '') as pat,
      nullif(upper(btrim(filter_state)), '') as state_norm,
      case
        when nullif(btrim(filter_city), '') is null then null
        else '%' || replace(replace(replace(btrim(filter_city), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      end as city_pat,
      nullif(upper(btrim(filter_postal_code)), '') as postal_norm,
      origin_lat as o_lat,
      origin_lon as o_lon,
      case
        when origin_lat is not null
         and origin_lon is not null
         and radius_miles is not null
         and radius_miles > 0
        then radius_miles
        else null
      end as max_miles
  ),
  scored as (
    select
      p.username,
      p.display_name,
      p.avatar_url,
      p.city,
      p.state_code,
      p.created_at,
      case
        when prm.o_lat is not null
         and prm.o_lon is not null
         and p.latitude is not null
         and p.longitude is not null
        then (
          3958.8 * 2.0 * asin(sqrt(least(
            1.0,
            power(sin(radians((p.latitude - prm.o_lat) / 2.0)), 2)
            + cos(radians(prm.o_lat))
            * cos(radians(p.latitude))
            * power(sin(radians((p.longitude - prm.o_lon) / 2.0)), 2)
          )))
        )
        else null::double precision
      end as exact_miles
    from public.profiles p
    cross join params prm
    where not public.is_suspended(p.id)
      and not exists (
        select 1 from public.blocked_profile_ids() b
         where b.profile_id = p.id
      )
      and (
        prm.pat is null
        or p.username ilike prm.pat escape '\'
        or coalesce(p.display_name, '') ilike prm.pat escape '\'
      )
      and (prm.state_norm is null or upper(coalesce(p.state_code, '')) = prm.state_norm)
      and (prm.city_pat is null or coalesce(p.city, '') ilike prm.city_pat escape '\')
      and (prm.postal_norm is null or upper(coalesce(p.postal_code, '')) = prm.postal_norm)
  )
  select
    sc.username,
    sc.display_name,
    sc.avatar_url,
    sc.city,
    sc.state_code,
    case
      when sc.exact_miles is not null then round(sc.exact_miles)::integer
      else null::integer
    end as distance_miles
  from scored sc
  cross join params prm
  where (prm.max_miles is null or (sc.exact_miles is not null and sc.exact_miles <= prm.max_miles))
  order by
    sc.exact_miles asc nulls last,
    sc.created_at desc
  limit greatest(1, least(coalesce(row_limit, 20), 50));
$fn$;

revoke execute on function public.search_profiles_public(
  text, text, text, text, double precision, double precision, double precision, integer
) from public;
grant execute on function public.search_profiles_public(
  text, text, text, text, double precision, double precision, double precision, integer
) to anon, authenticated;

-- Upgrade search_marketplace_by_location to SECURITY DEFINER so fallback
-- coordinates from pr.postal_code / pr.latitude / pr.longitude keep working
-- without exposing those columns to direct client SELECT on public.profiles,
-- while explicitly preserving visibility, suspension, and block filters.
create or replace function public.search_marketplace_by_location(
  search_query text default null,
  filter_species text default null,
  filter_kind text default null,
  min_price_cents integer default null,
  max_price_cents integer default null,
  filter_state_code text default null,
  filter_city text default null,
  filter_postal_code text default null,
  origin_lat double precision default null,
  origin_lon double precision default null,
  radius_miles double precision default null,
  health_cleared_only boolean default false,
  max_rows integer default 24
)
returns table (
  entity_kind text,
  id uuid,
  title text,
  price_cents integer,
  category text,
  media_url text,
  city text,
  state_code text,
  distance_miles double precision,
  vet_attested boolean,
  has_health_records boolean
)
language sql
stable
security definer
set search_path = public
as $fn$
  with params as (
    select
      case
        when nullif(btrim(search_query), '') is null then null
        else '%' || replace(replace(replace(btrim(search_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      end as q_pat,
      nullif(lower(btrim(filter_species)), '') as species_norm,
      case
        when filter_kind in ('sale', 'adoption') then filter_kind
        else null
      end as kind_norm,
      nullif(upper(btrim(filter_state_code)), '') as state_norm,
      case
        when nullif(btrim(filter_city), '') is null then null
        else '%' || replace(replace(replace(btrim(filter_city), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      end as city_pat,
      nullif(upper(btrim(filter_postal_code)), '') as postal_norm,
      origin_lat as o_lat,
      origin_lon as o_lon,
      case
        when origin_lat is not null
         and origin_lon is not null
         and radius_miles is not null
         and radius_miles > 0
        then radius_miles
        else null
      end as max_miles,
      coalesce(health_cleared_only, false) as require_health
  ),
  listing_rows as (
    select
      'listing'::text as entity_kind,
      l.id,
      l.title,
      l.price_cents,
      null::text as category,
      l.media_url,
      coalesce(l.city, b.city, pr.city) as eff_city,
      coalesce(l.state_code, b.state_code, pr.state_code) as eff_state,
      coalesce(l.postal_code, b.postal_code, pr.postal_code) as eff_postal,
      coalesce(l.latitude, b.latitude, pr.latitude) as eff_lat,
      coalesce(l.longitude, b.longitude, pr.longitude) as eff_lon,
      (ar.vet_attested_at is not null) as vet_attested,
      (
        l.creature_id is not null
        and c.id is not null
        and (
          ar.vet_attested_at is not null
          or nullif(btrim(ar.vaccinations_declared), '') is not null
          or nullif(btrim(ar.health_notes_declared), '') is not null
          or exists (
            select 1 from public.genetic_tests gt
             where gt.creature_id = c.id
               and gt.result in ('clear', 'normal')
          )
        )
      ) as has_health_records,
      l.created_at
    from public.listings l
    join public.profiles pr on pr.id = l.seller_id
    left join public.brands b on b.id = l.brand_id and (b.archived_at is null or b.owner_id = (select auth.uid()))
    left join public.creatures c on c.id = l.creature_id and ((c.page_visible = true and c.archived_at is null) or c.owner_id = (select auth.uid()))
    left join public.animal_records ar on ar.creature_id = l.creature_id
    cross join params p
    where l.deleted_at is null
      and not public.is_suspended(l.seller_id)
      and not exists (
        select 1 from public.blocked_profile_ids() bl
         where bl.profile_id = l.seller_id
      )
      and (p.q_pat is null or l.title ilike p.q_pat escape '\')
      and (p.species_norm is null or (c.id is not null and lower(c.species) = p.species_norm))
      and (p.kind_norm is null or l.listing_kind = p.kind_norm)
      and (min_price_cents is null or l.price_cents >= min_price_cents)
      and (max_price_cents is null or l.price_cents <= max_price_cents)
  ),
  service_rows as (
    select
      'service'::text as entity_kind,
      s.id,
      s.name as title,
      s.price_cents,
      s.category,
      s.media_url,
      coalesce(s.city, b.city, pr.city, s.area) as eff_city,
      coalesce(s.state_code, b.state_code, pr.state_code) as eff_state,
      coalesce(s.postal_code, b.postal_code, pr.postal_code) as eff_postal,
      coalesce(s.latitude, b.latitude, pr.latitude) as eff_lat,
      coalesce(s.longitude, b.longitude, pr.longitude) as eff_lon,
      false as vet_attested,
      false as has_health_records,
      s.created_at
    from public.services s
    join public.profiles pr on pr.id = s.owner_id
    left join public.brands b on b.id = s.brand_id and (b.archived_at is null or b.owner_id = (select auth.uid()))
    cross join params p
    where s.active = true
      and not public.is_suspended(s.owner_id)
      and not exists (
        select 1 from public.blocked_profile_ids() bl
         where bl.profile_id = s.owner_id
      )
      and not p.require_health
      and p.species_norm is null
      and p.kind_norm is null
      and (
        p.q_pat is null
        or s.name ilike p.q_pat escape '\'
        or coalesce(s.description, '') ilike p.q_pat escape '\'
      )
      and (min_price_cents is null or (s.price_cents is not null and s.price_cents >= min_price_cents))
      and (max_price_cents is null or (s.price_cents is not null and s.price_cents <= max_price_cents))
  ),
  combined as (
    select * from listing_rows
    union all
    select * from service_rows
  ),
  scored as (
    select
      cb.entity_kind,
      cb.id,
      cb.title,
      cb.price_cents,
      cb.category,
      cb.media_url,
      cb.eff_city as city,
      cb.eff_state as state_code,
      cb.eff_postal,
      case
        when p.o_lat is not null
         and p.o_lon is not null
         and cb.eff_lat is not null
         and cb.eff_lon is not null
        then (
          3958.8 * 2.0 * asin(sqrt(least(
            1.0,
            power(sin(radians((cb.eff_lat - p.o_lat) / 2.0)), 2)
            + cos(radians(p.o_lat))
            * cos(radians(cb.eff_lat))
            * power(sin(radians((cb.eff_lon - p.o_lon) / 2.0)), 2)
          )))
        )
        else null::double precision
      end as distance_miles,
      cb.vet_attested,
      cb.has_health_records,
      cb.created_at
    from combined cb
    cross join params p
    where (p.state_norm is null or upper(coalesce(cb.eff_state, '')) = p.state_norm)
      and (p.city_pat is null or coalesce(cb.eff_city, '') ilike p.city_pat escape '\')
      and (p.postal_norm is null or upper(coalesce(cb.eff_postal, '')) = p.postal_norm)
      and (not p.require_health or cb.has_health_records)
  )
  select
    sc.entity_kind,
    sc.id,
    sc.title,
    sc.price_cents,
    sc.category,
    sc.media_url,
    sc.city,
    sc.state_code,
    sc.distance_miles,
    sc.vet_attested,
    sc.has_health_records
  from scored sc
  cross join params p
  where (p.max_miles is null or (sc.distance_miles is not null and sc.distance_miles <= p.max_miles))
  order by
    sc.distance_miles asc nulls last,
    sc.vet_attested desc,
    sc.created_at desc
  limit greatest(1, least(coalesce(max_rows, 24), 100));
$fn$;

revoke execute on function public.search_marketplace_by_location(
  text, text, text, integer, integer, text, text, text, double precision, double precision, double precision, boolean, integer
) from public;
grant execute on function public.search_marketplace_by_location(
  text, text, text, integer, integer, text, text, text, double precision, double precision, double precision, boolean, integer
) to anon, authenticated;


-- ============================================================================
-- 5. Listings INSERT Policy: restore restrict_posting_to_managers + trust gate
-- ============================================================================

drop policy if exists "own insert listings" on public.listings;
create policy "own insert listings" on public.listings
for insert to authenticated
with check (
  seller_id = (select auth.uid())
  and (
    posting_as_type = 'person'
    or (
      posting_as_type = 'brand'
      and brand_id is not null
      and exists (
        select 1 from public.brand_memberships m
        where m.brand_id = listings.brand_id
          and m.profile_id = (select auth.uid())
      )
      and (
        public.is_brand_manager(brand_id)
        or not exists (
          select 1 from public.brands b
          where b.id = listings.brand_id
            and b.restrict_posting_to_managers
        )
      )
    )
  )
  and (
    creature_id is null
    or (
      public.is_verified_seller((select auth.uid()))
      and public.is_animal_listable(creature_id)
    )
  )
);


-- ============================================================================
-- 6. Syndication Logs: revoke client INSERT/UPDATE/DELETE (server logs only)
-- ============================================================================

drop policy if exists "author inserts own syndication logs" on public.syndication_logs;
revoke insert, update, delete on public.syndication_logs from anon, authenticated, public;
grant select on public.syndication_logs to authenticated;
grant all on public.syndication_logs to service_role;


-- ============================================================================
-- 7. Lineage Privacy: prevent anon/strangers from bypassing page_visible
-- ============================================================================

create or replace function public.tree_extended_creatures(
  target_owner uuid,
  only_visible boolean default true
)
returns table (
  id uuid,
  name text,
  species text,
  slug text,
  avatar_url text,
  creature_role text,
  in_roster boolean,
  page_visible boolean,
  deceased_at date,
  memorial_message text,
  birth_date date,
  breed text,
  gender text
)
language sql
stable
security definer
set search_path = public
as $fn$
  select distinct
    c.id,
    c.name,
    c.species,
    c.slug,
    c.avatar_url,
    c.creature_role,
    false as in_roster,
    c.page_visible,
    c.deceased_at,
    c.memorial_message,
    c.birth_date,
    c.breed,
    c.gender
  from public.creatures c
  where c.archived_at is null
    and c.owner_id <> target_owner
    and (
      c.page_visible = true
      or (
        not coalesce(only_visible, true)
        and c.owner_id = (select auth.uid())
      )
    )
    and (
      public.is_breeder_alumni(c.id, target_owner)
      or exists (
        select 1
          from public.creature_lineage l
          join public.creatures child on child.id = l.creature_id
         where l.parent_id = c.id
           and child.owner_id = target_owner
           and child.archived_at is null
      )
    );
$fn$;

revoke execute on function public.tree_extended_creatures(uuid, boolean) from public;
grant execute on function public.tree_extended_creatures(uuid, boolean) to anon, authenticated;


-- ============================================================================
-- 8. Inquiry RPCs: enforce block & suspension boundaries before thread lookup
-- ============================================================================

create or replace function public.start_listing_inquiry(target_listing_id uuid)
returns table(inquiry_id uuid, conversation_id uuid, created boolean)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  caller_id uuid := auth.uid();
  target_listing public.listings%rowtype;
  target_creature_name text;
  target_brand_name text;
  conversation_user_a uuid;
  conversation_user_b uuid;
  resolved_conversation_id uuid;
  resolved_inquiry_id uuid;
begin
  if caller_id is null then
    raise exception 'auth_required';
  end if;
  if public.is_suspended(caller_id) then
    raise exception 'account_suspended';
  end if;

  select l.* into target_listing
    from public.listings l
   where l.id = target_listing_id
     and l.deleted_at is null;

  if target_listing.id is null then
    raise exception 'listing_unavailable';
  end if;
  if target_listing.seller_id = caller_id
     or (
       target_listing.brand_id is not null
       and public.is_brand_member(target_listing.brand_id)
     ) then
    raise exception 'self_inquiry';
  end if;
  if public.is_blocked_between(caller_id, target_listing.seller_id) then
    raise exception 'blocked';
  end if;

  select i.id, i.conversation_id
    into resolved_inquiry_id, resolved_conversation_id
    from public.listing_inquiries i
   where i.listing_id = target_listing.id
     and i.buyer_id = caller_id;

  if resolved_inquiry_id is not null then
    return query
    select resolved_inquiry_id, resolved_conversation_id, false;
    return;
  end if;

  if caller_id < target_listing.seller_id then
    conversation_user_a := caller_id;
    conversation_user_b := target_listing.seller_id;
  else
    conversation_user_a := target_listing.seller_id;
    conversation_user_b := caller_id;
  end if;

  select c.id into resolved_conversation_id
    from public.conversations c
   where c.user_a = conversation_user_a
     and c.user_b = conversation_user_b;

  if resolved_conversation_id is null then
    insert into public.conversations (user_a, user_b)
    values (conversation_user_a, conversation_user_b)
    on conflict (user_a, user_b) do nothing
    returning id into resolved_conversation_id;

    if resolved_conversation_id is null then
      select c.id into resolved_conversation_id
        from public.conversations c
       where c.user_a = conversation_user_a
         and c.user_b = conversation_user_b;
    end if;
  end if;

  if target_listing.creature_id is not null then
    select c.name into target_creature_name
      from public.creatures c
     where c.id = target_listing.creature_id;
  end if;

  if target_listing.brand_id is not null then
    select b.name into target_brand_name
      from public.brands b
     where b.id = target_listing.brand_id;
  end if;

  insert into public.listing_inquiries (
    listing_id,
    conversation_id,
    buyer_id,
    seller_id,
    listing_title_snapshot,
    price_cents_snapshot,
    creature_id_snapshot,
    creature_name_snapshot,
    brand_id_snapshot,
    brand_name_snapshot,
    listing_created_at_snapshot
  )
  values (
    target_listing.id,
    resolved_conversation_id,
    caller_id,
    target_listing.seller_id,
    target_listing.title,
    target_listing.price_cents,
    target_listing.creature_id,
    target_creature_name,
    target_listing.brand_id,
    target_brand_name,
    target_listing.created_at
  )
  on conflict (listing_id, buyer_id) do nothing
  returning id into resolved_inquiry_id;

  if resolved_inquiry_id is null then
    select i.id, i.conversation_id
      into resolved_inquiry_id, resolved_conversation_id
      from public.listing_inquiries i
     where i.listing_id = target_listing.id
       and i.buyer_id = caller_id;

    return query
    select resolved_inquiry_id, resolved_conversation_id, false;
    return;
  end if;

  return query
  select resolved_inquiry_id, resolved_conversation_id, true;
end;
$fn$;

revoke all on function public.start_listing_inquiry(uuid) from public, anon;
grant execute on function public.start_listing_inquiry(uuid) to authenticated, service_role;

create or replace function public.start_creature_inquiry(target_creature_id uuid)
returns table (inquiry_id uuid, conversation_id uuid, created boolean)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  caller_id uuid := auth.uid();
  c record;
  active_listing_id uuid;
  origin record;
  conversation_user_a uuid;
  conversation_user_b uuid;
  resolved_conversation_id uuid;
  resolved_inquiry_id uuid;
begin
  if caller_id is null then
    raise exception 'auth_required';
  end if;
  if public.is_suspended(caller_id) then
    raise exception 'account_suspended';
  end if;

  select * into c
    from public.creatures
   where id = target_creature_id
     and archived_at is null;

  if not found then
    raise exception 'creature_unavailable';
  end if;

  if c.owner_id = caller_id then
    raise exception 'self_inquiry';
  end if;
  if public.is_blocked_between(caller_id, c.owner_id) then
    raise exception 'blocked';
  end if;

  select l.id into active_listing_id
    from public.listings l
   where l.creature_id = c.id
     and l.deleted_at is null
     and l.availability = 'available'
   order by l.created_at desc
   limit 1;

  if active_listing_id is not null then
    return query select * from public.start_listing_inquiry(active_listing_id);
    return;
  end if;

  if caller_id < c.owner_id then
    conversation_user_a := caller_id;
    conversation_user_b := c.owner_id;
  else
    conversation_user_a := c.owner_id;
    conversation_user_b := caller_id;
  end if;

  select conv.id into resolved_conversation_id
    from public.conversations conv
   where conv.user_a = conversation_user_a
     and conv.user_b = conversation_user_b;

  if resolved_conversation_id is null then
    insert into public.conversations (user_a, user_b, status, initiated_by)
    values (conversation_user_a, conversation_user_b, 'active', caller_id)
    on conflict (user_a, user_b) do nothing
    returning id into resolved_conversation_id;

    if resolved_conversation_id is null then
      select conv.id into resolved_conversation_id
        from public.conversations conv
       where conv.user_a = conversation_user_a
         and conv.user_b = conversation_user_b;
    end if;
  end if;

  select i.id into resolved_inquiry_id
    from public.listing_inquiries i
   where i.conversation_id = resolved_conversation_id
     and i.creature_id_snapshot = c.id
     and i.buyer_id = caller_id
   order by i.created_at desc
   limit 1;

  if resolved_inquiry_id is not null then
    return query select resolved_inquiry_id, resolved_conversation_id, false;
    return;
  end if;

  select * into origin from public.creature_origin_attribution(c.id) limit 1;

  insert into public.listing_inquiries (
    listing_id,
    conversation_id,
    buyer_id,
    seller_id,
    listing_title_snapshot,
    price_cents_snapshot,
    creature_id_snapshot,
    creature_name_snapshot,
    brand_id_snapshot,
    brand_name_snapshot,
    listing_created_at_snapshot
  )
  values (
    null,
    resolved_conversation_id,
    caller_id,
    c.owner_id,
    c.name,
    0,
    c.id,
    c.name,
    origin.brand_id,
    origin.brand_name,
    c.created_at
  )
  returning id into resolved_inquiry_id;

  return query select resolved_inquiry_id, resolved_conversation_id, true;
end;
$fn$;

revoke all on function public.start_creature_inquiry(uuid) from public, anon;
grant execute on function public.start_creature_inquiry(uuid) to authenticated, service_role;


-- ============================================================================
-- 9. Storage 'media' Bucket Hardening (50 MB max, SVG/HTML excluded)
-- ============================================================================

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array[
         'image/jpeg',
         'image/png',
         'image/webp',
         'image/gif',
         'image/heic',
         'image/heif',
         'video/mp4',
         'video/webm',
         'video/quicktime',
         'audio/webm',
         'audio/mp4',
         'audio/ogg',
         'audio/mpeg'
       ]
 where id = 'media';

notify pgrst, 'reload schema';
