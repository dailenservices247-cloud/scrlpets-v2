-- Phase 1A: Postgres persistence for litter offspring weight tracking and
-- USDA transport welfare logs (replaces browser localStorage per ADR 0006).

-- ============================================================ LITTER WEIGHTS
create or replace function public.can_manage_litter(target_litter uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
      from public.litters lt
     where lt.id = target_litter
       and (
         lt.owner_id = (select auth.uid())
         or (lt.brand_id is not null and public.is_brand_manager(lt.brand_id))
       )
  );
$fn$;

revoke execute on function public.can_manage_litter(uuid) from public;
grant execute on function public.can_manage_litter(uuid) to anon, authenticated;

create table if not exists public.litter_offspring (
  id uuid primary key default gen_random_uuid(),
  litter_id uuid not null references public.litters(id) on delete cascade,
  creature_id uuid references public.creatures(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 60),
  collar_color text not null default '#a855f7' check (collar_color ~ '^#[0-9a-fA-F]{6}$'),
  gender text not null check (gender in ('male', 'female', 'unknown')),
  birth_weight_grams integer not null check (birth_weight_grams between 1 and 150000),
  recorded_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_litter_offspring_litter
  on public.litter_offspring (litter_id, created_at asc);

alter table public.litter_offspring enable row level security;

drop policy if exists "public read litter offspring" on public.litter_offspring;
create policy "public read litter offspring" on public.litter_offspring
  for select to anon, authenticated
  using (exists (select 1 from public.litters lt where lt.id = litter_offspring.litter_id));

drop policy if exists "breeder inserts litter offspring" on public.litter_offspring;
create policy "breeder inserts litter offspring" on public.litter_offspring
  for insert to authenticated
  with check (
    recorded_by = (select auth.uid())
    and public.can_manage_litter(litter_id)
  );

drop policy if exists "breeder updates litter offspring" on public.litter_offspring;
create policy "breeder updates litter offspring" on public.litter_offspring
  for update to authenticated
  using (public.can_manage_litter(litter_id))
  with check (public.can_manage_litter(litter_id));

drop policy if exists "breeder deletes litter offspring" on public.litter_offspring;
create policy "breeder deletes litter offspring" on public.litter_offspring
  for delete to authenticated
  using (public.can_manage_litter(litter_id));

create table if not exists public.litter_weight_records (
  id uuid primary key default gen_random_uuid(),
  offspring_id uuid not null references public.litter_offspring(id) on delete cascade,
  day_number integer not null check (day_number between 0 and 365),
  weight_grams integer not null check (weight_grams between 1 and 150000),
  notes text check (notes is null or length(btrim(notes)) <= 300),
  recorded_by uuid not null references public.profiles(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  constraint litter_weight_records_offspring_day_key unique (offspring_id, day_number)
);

create index if not exists idx_litter_weight_records_offspring
  on public.litter_weight_records (offspring_id, day_number asc);

alter table public.litter_weight_records enable row level security;

drop policy if exists "public read litter weight records" on public.litter_weight_records;
create policy "public read litter weight records" on public.litter_weight_records
  for select to anon, authenticated
  using (exists (select 1 from public.litter_offspring o where o.id = litter_weight_records.offspring_id));

drop policy if exists "breeder inserts litter weight records" on public.litter_weight_records;
create policy "breeder inserts litter weight records" on public.litter_weight_records
  for insert to authenticated
  with check (
    recorded_by = (select auth.uid())
    and exists (
      select 1
        from public.litter_offspring o
       where o.id = litter_weight_records.offspring_id
         and public.can_manage_litter(o.litter_id)
    )
  );

drop policy if exists "breeder updates litter weight records" on public.litter_weight_records;
create policy "breeder updates litter weight records" on public.litter_weight_records
  for update to authenticated
  using (
    exists (
      select 1
        from public.litter_offspring o
       where o.id = litter_weight_records.offspring_id
         and public.can_manage_litter(o.litter_id)
    )
  )
  with check (
    recorded_by = (select auth.uid())
    and exists (
      select 1
        from public.litter_offspring o
       where o.id = litter_weight_records.offspring_id
         and public.can_manage_litter(o.litter_id)
    )
  );

drop policy if exists "breeder deletes litter weight records" on public.litter_weight_records;
create policy "breeder deletes litter weight records" on public.litter_weight_records
  for delete to authenticated
  using (
    exists (
      select 1
        from public.litter_offspring o
       where o.id = litter_weight_records.offspring_id
         and public.can_manage_litter(o.litter_id)
    )
  );

-- ==================================================== TRANSPORT WELFARE LOGS
-- Definers for RLS evaluation: `orders` restricts direct client SELECT to
-- buyer and seller, so the assigned transporter and platform admins need a
-- security-definer check to evaluate visibility and write permission cleanly.
create or replace function public.can_read_transport_welfare(target_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.is_platform_admin()
      or exists (
           select 1
             from public.orders o
            where o.id = target_order
              and (select auth.uid()) in (o.buyer_id, o.seller_id, o.transporter_id)
         );
$fn$;

revoke execute on function public.can_read_transport_welfare(uuid) from public;
grant execute on function public.can_read_transport_welfare(uuid) to authenticated;

create or replace function public.can_log_transport_welfare(target_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
      from public.orders o
     where o.id = target_order
       and (
         (select auth.uid()) = o.seller_id
         or (o.transporter_id is not null and (select auth.uid()) = o.transporter_id)
       )
  );
$fn$;

revoke execute on function public.can_log_transport_welfare(uuid) from public;
grant execute on function public.can_log_transport_welfare(uuid) to authenticated;

create table if not exists public.transport_welfare_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  logged_by uuid not null references public.profiles(id) on delete restrict,
  temp_fahrenheit numeric(5,1) not null check (temp_fahrenheit between 32 and 120),
  hydrated boolean not null default true,
  activity text not null check (length(btrim(activity)) between 1 and 500),
  location_note text check (location_note is null or length(btrim(location_note)) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists idx_transport_welfare_logs_order
  on public.transport_welfare_logs (order_id, created_at desc);

alter table public.transport_welfare_logs enable row level security;

drop policy if exists "order parties read transport welfare logs" on public.transport_welfare_logs;
create policy "order parties read transport welfare logs" on public.transport_welfare_logs
  for select to authenticated
  using (public.can_read_transport_welfare(order_id));

drop policy if exists "handler inserts transport welfare logs" on public.transport_welfare_logs;
create policy "handler inserts transport welfare logs" on public.transport_welfare_logs
  for insert to authenticated
  with check (
    logged_by = (select auth.uid())
    and public.can_log_transport_welfare(order_id)
  );
