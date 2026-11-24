-- Phase 4: Cursor-Paginated Infinite Feed & Location / Radius / Health-Clearance Search

-- ============================================================================
-- 1. Keyset / Cursor-Paginated Feed RPC
-- ============================================================================
-- Mirrors public.feed_rows (security invoker, blocked_profile_ids, follows,
-- and NULL-safe fixture exclusion) while adding deterministic (created_at, id)
-- cursor pagination so large feeds never ship an unbounded initial payload.

create index if not exists idx_posts_feed_cursor
  on public.posts using btree (created_at desc, id desc);

create index if not exists idx_listings_feed_cursor
  on public.listings using btree (created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_promos_feed_cursor
  on public.promos using btree (created_at desc, id desc);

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
     -- NULL-safe: `not like` alone is NULL-eliminating and drops captionless media posts.
     (not hide_fixtures or f.title is null or f.title not like 'E2E %')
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


-- ============================================================================
-- 2. Nullable Location Columns on Profiles, Brands, Listings & Services
-- ============================================================================

alter table public.profiles
  add column if not exists city text,
  add column if not exists state_code text,
  add column if not exists postal_code text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

alter table public.brands
  add column if not exists city text,
  add column if not exists state_code text,
  add column if not exists postal_code text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

alter table public.listings
  add column if not exists city text,
  add column if not exists state_code text,
  add column if not exists postal_code text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

alter table public.services
  add column if not exists city text,
  add column if not exists state_code text,
  add column if not exists postal_code text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

do $$ begin
  alter table public.profiles add constraint profiles_lat_range
    check (latitude is null or (latitude between -90 and 90));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.profiles add constraint profiles_lon_range
    check (longitude is null or (longitude between -180 and 180));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.profiles add constraint profiles_state_len
    check (state_code is null or length(btrim(state_code)) <= 16);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.brands add constraint brands_lat_range
    check (latitude is null or (latitude between -90 and 90));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.brands add constraint brands_lon_range
    check (longitude is null or (longitude between -180 and 180));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.brands add constraint brands_state_len
    check (state_code is null or length(btrim(state_code)) <= 16);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.listings add constraint listings_lat_range
    check (latitude is null or (latitude between -90 and 90));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.listings add constraint listings_lon_range
    check (longitude is null or (longitude between -180 and 180));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.listings add constraint listings_state_len
    check (state_code is null or length(btrim(state_code)) <= 16);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.services add constraint services_lat_range
    check (latitude is null or (latitude between -90 and 90));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.services add constraint services_lon_range
    check (longitude is null or (longitude between -180 and 180));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.services add constraint services_state_len
    check (state_code is null or length(btrim(state_code)) <= 16);
exception when duplicate_object then null; end $$;

-- Explicit column-level grants preserve the profiles/brands update allowlists
-- established by earlier security migrations.
grant select (city, state_code, postal_code, latitude, longitude) on public.profiles to anon, authenticated;
grant update (city, state_code, postal_code, latitude, longitude) on public.profiles to authenticated;

grant select (city, state_code, postal_code, latitude, longitude) on public.brands to anon, authenticated;
grant update (city, state_code, postal_code, latitude, longitude) on public.brands to authenticated;

grant select (city, state_code, postal_code, latitude, longitude) on public.listings to anon, authenticated;
grant update (city, state_code, postal_code, latitude, longitude) on public.listings to authenticated;

grant select (city, state_code, postal_code, latitude, longitude) on public.services to anon, authenticated;
grant update (city, state_code, postal_code, latitude, longitude) on public.services to authenticated;

create index if not exists idx_listings_location_state_city
  on public.listings using btree (upper(state_code), lower(city))
  where deleted_at is null;

create index if not exists idx_services_location_state_city
  on public.services using btree (upper(state_code), lower(city))
  where active = true;

create index if not exists idx_brands_location_state_city
  on public.brands using btree (upper(state_code), lower(city));

create index if not exists idx_profiles_location_state_city
  on public.profiles using btree (upper(state_code), lower(city));


-- ============================================================================
-- 3. Location / Radius + Health-Clearance Search RPC
-- ============================================================================
-- SECURITY INVOKER so RLS on listings, creatures, animal_records, genetic_tests,
-- services, brands, and profiles is enforced identically to direct queries.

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
security invoker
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
        and (
          ar.vet_attested_at is not null
          or nullif(btrim(ar.vaccinations_declared), '') is not null
          or nullif(btrim(ar.health_notes_declared), '') is not null
          or exists (
            select 1 from public.genetic_tests gt
             where gt.creature_id = l.creature_id
               and gt.result in ('clear', 'normal')
          )
        )
      ) as has_health_records,
      l.created_at
    from public.listings l
    join public.profiles pr on pr.id = l.seller_id
    left join public.brands b on b.id = l.brand_id
    left join public.creatures c on c.id = l.creature_id
    left join public.animal_records ar on ar.creature_id = l.creature_id
    cross join params p
    where l.deleted_at is null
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
    left join public.brands b on b.id = s.brand_id
    cross join params p
    where s.active = true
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

grant execute on function public.search_marketplace_by_location(
  text, text, text, integer, integer, text, text, text, double precision, double precision, double precision, boolean, integer
) to anon, authenticated;
