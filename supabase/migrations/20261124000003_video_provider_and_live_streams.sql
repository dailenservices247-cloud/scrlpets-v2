-- Phase 2: Video Provider Abstraction & Live Streams
-- Extends posts with explicit media provider metadata while preserving
-- unified_feed compatibility, and adds live_streams with RLS.

-- 1. Extend public.posts with media_provider + video metadata columns
alter table public.posts
  add column if not exists media_provider text not null default 'supabase',
  add column if not exists external_video_url text,
  add column if not exists thumbnail_url text,
  add column if not exists duration_seconds integer;

do $$
begin
  alter table public.posts
    add constraint posts_media_provider_check
    check (media_provider in ('supabase', 'embed', 'cloudflare_stream'));
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter table public.posts
    add constraint posts_duration_seconds_check
    check (duration_seconds is null or duration_seconds >= 0);
exception
  when duplicate_object then null;
end $$;

create index if not exists idx_posts_watch_type_created
  on public.posts using btree (content_type, created_at desc)
  where deleted_at is null and content_type in ('reel', 'long_video');

grant select (media_provider, external_video_url, thumbnail_url, duration_seconds)
  on public.posts to anon, authenticated;

grant insert (media_provider, external_video_url, thumbnail_url, duration_seconds),
  update (media_provider, external_video_url, thumbnail_url, duration_seconds)
  on public.posts to authenticated;

-- 2. Create public.live_streams
create table if not exists public.live_streams (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  creature_id uuid references public.creatures(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 180),
  description text,
  media_provider text not null default 'embed'
    check (media_provider in ('supabase', 'embed', 'cloudflare_stream')),
  stream_url text,
  thumbnail_url text,
  status text not null default 'live'
    check (status in ('scheduled', 'live', 'ended')),
  scheduled_for timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_live_streams_status_created
  on public.live_streams using btree (status, created_at desc);

create index if not exists idx_live_streams_host_created
  on public.live_streams using btree (host_id, created_at desc);

create index if not exists idx_live_streams_brand_created
  on public.live_streams using btree (brand_id, created_at desc)
  where brand_id is not null;

create or replace trigger live_streams_touch_updated_at
  before update on public.live_streams
  for each row execute function public.touch_updated_at();

alter table public.live_streams enable row level security;

drop policy if exists "public read live_streams" on public.live_streams;
create policy "public read live_streams"
  on public.live_streams
  for select to anon, authenticated
  using (true);

drop policy if exists "host or brand member insert live_streams" on public.live_streams;
create policy "host or brand member insert live_streams"
  on public.live_streams
  for insert to authenticated
  with check (
    host_id = (select auth.uid())
    and (
      brand_id is null
      or exists (
        select 1
        from public.brand_memberships m
        join public.brands b on b.id = m.brand_id
        where m.brand_id = live_streams.brand_id
          and m.profile_id = (select auth.uid())
          and b.archived_at is null
          and (
            not b.restrict_posting_to_managers
            or m.role in ('owner', 'admin')
          )
      )
    )
  );

drop policy if exists "host or managed brand update live_streams" on public.live_streams;
create policy "host or managed brand update live_streams"
  on public.live_streams
  for update to authenticated
  using (
    host_id = (select auth.uid())
    or (brand_id is not null and public.is_brand_manager(brand_id))
  )
  with check (
    host_id = (select auth.uid())
    or (brand_id is not null and public.is_brand_manager(brand_id))
  );

drop policy if exists "host or managed brand delete live_streams" on public.live_streams;
create policy "host or managed brand delete live_streams"
  on public.live_streams
  for delete to authenticated
  using (
    host_id = (select auth.uid())
    or (brand_id is not null and public.is_brand_manager(brand_id))
  );

grant select on table public.live_streams to anon, authenticated;
grant insert, update, delete on table public.live_streams to authenticated;
grant all on table public.live_streams to service_role;
