-- Phase 1B: Structured Service Bookings, Multi-Item Variant Cart Checkout,
-- and Stripe Chargeback Payout Freeze (ADR 0002, ADR 0006).

-- ============================================================ SERVICE BOOKINGS
create table if not exists public.service_bookings (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  tier_name text,
  quoted_price_cents integer check (quoted_price_cents is null or quoted_price_cents >= 0),
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  scheduled_date date not null,
  time_window text,
  creature_name text,
  intake_metadata jsonb not null default '{}'::jsonb,
  status text not null default 'requested'
    check (status in ('requested', 'accepted', 'declined', 'funds_held', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint service_bookings_not_self check (buyer_id <> provider_id)
);

create index if not exists idx_service_bookings_provider
  on public.service_bookings (provider_id, scheduled_date asc);
create index if not exists idx_service_bookings_buyer
  on public.service_bookings (buyer_id, scheduled_date asc);
create index if not exists idx_service_bookings_service
  on public.service_bookings (service_id, created_at desc);

alter table public.service_bookings enable row level security;

drop policy if exists "booking parties read service bookings" on public.service_bookings;
create policy "booking parties read service bookings" on public.service_bookings
  for select to authenticated
  using (
    buyer_id = (select auth.uid())
    or provider_id = (select auth.uid())
    or public.is_platform_admin()
  );

drop policy if exists "buyer inserts requested service booking" on public.service_bookings;
create policy "buyer inserts requested service booking" on public.service_bookings
  for insert to authenticated
  with check (
    buyer_id = (select auth.uid())
    and buyer_id <> provider_id
    and status = 'requested'
    and order_id is null
    and exists (
      select 1
        from public.services s
       where s.id = service_bookings.service_id
         and s.owner_id = service_bookings.provider_id
         and s.active
         and s.booking_enabled
    )
  );

-- All status transitions route through transition_service_booking so neither
-- party can skip payment capture or alter another party's decision.
create or replace function public.transition_service_booking(
  target_booking uuid,
  new_status text,
  quoted_cents integer default null,
  note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  role_name text := auth.role();
  b record;
  next_quote integer;
  next_meta jsonb;
begin
  if uid is null and role_name <> 'service_role' then
    raise exception 'auth_required';
  end if;

  select * into b from public.service_bookings where id = target_booking for update;
  if b is null then
    raise exception 'not_found';
  end if;

  if role_name <> 'service_role' and uid not in (b.buyer_id, b.provider_id) then
    raise exception 'not_a_party';
  end if;

  if b.status in ('declined', 'completed', 'cancelled') then
    raise exception 'booking_closed';
  end if;

  if new_status not in ('accepted', 'declined', 'funds_held', 'completed', 'cancelled') then
    raise exception 'invalid_status';
  end if;

  next_quote := b.quoted_price_cents;

  if b.status = 'requested' and new_status = 'accepted' then
    if role_name <> 'service_role' and uid <> b.provider_id then
      raise exception 'not_the_provider';
    end if;
    if quoted_cents is not null then
      if quoted_cents < 0 then raise exception 'invalid_quote'; end if;
      next_quote := quoted_cents;
    end if;
  elsif b.status = 'requested' and new_status = 'declined' then
    if role_name <> 'service_role' and uid <> b.provider_id then
      raise exception 'not_the_provider';
    end if;
  elsif b.status = 'accepted' and new_status = 'funds_held' then
    -- Client calls cannot assert payment capture; only service_role or the
    -- linked order capture trigger may move a booking into funds_held.
    if role_name <> 'service_role' then
      raise exception 'payment_capture_required';
    end if;
  elsif b.status in ('accepted', 'funds_held') and new_status = 'completed' then
    if role_name <> 'service_role' and uid <> b.provider_id then
      raise exception 'not_the_provider';
    end if;
  elsif b.status in ('requested', 'accepted') and new_status = 'cancelled' then
    null;
  else
    raise exception 'invalid_transition';
  end if;

  next_meta := coalesce(b.intake_metadata, '{}'::jsonb);
  if nullif(btrim(coalesce(note, '')), '') is not null then
    next_meta := next_meta || jsonb_build_object(
      'last_status_note', btrim(note),
      'last_status_updated_at', now()
    );
  end if;

  update public.service_bookings
     set status = new_status,
         quoted_price_cents = next_quote,
         intake_metadata = next_meta,
         updated_at = now()
   where id = target_booking;

  return target_booking;
end;
$fn$;

revoke execute on function public.transition_service_booking(uuid, text, integer, text) from anon, public;
grant execute on function public.transition_service_booking(uuid, text, integer, text) to authenticated;

-- ============================================== ORDERS EXTENSIONS FOR CART & DISPUTES
alter table public.orders
  add column if not exists shipping_cents integer not null default 0
    check (shipping_cents >= 0),
  add column if not exists payout_frozen boolean not null default false,
  add column if not exists stripe_dispute_id text;

grant select (shipping_cents, payout_frozen, stripe_dispute_id)
  on public.orders to authenticated;

-- Include upfront cart shipping in order_due_cents while keeping transport_cents
-- exclusively for live-animal carrier jobs (orders_transport_needs_transporter).
create or replace function public.order_due_cents(target_order uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $fn$
  select o.amount_cents
       + o.transport_cents
       + coalesce(o.transport_surcharge_cents, 0)
       + coalesce(o.shipping_cents, 0)
       + o.buyer_fee_cents
       - coalesce(o.buyer_fee_credit_cents, 0)
    from public.orders o
   where o.id = target_order;
$fn$;

revoke execute on function public.order_due_cents(uuid) from anon, public;
grant execute on function public.order_due_cents(uuid) to authenticated;

-- Guard process_order_state_transitions against orders where listing_id is null
-- (multi-item cart orders and service booking orders) and sync service_bookings.
create or replace function public.process_order_state_transitions()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  l record;
  pair_exists boolean;
begin
  if new.listing_id is not null then
    select * into l from public.listings where id = new.listing_id;

    if found then
      if new.status in ('deposit_held', 'funds_held') and old.status is distinct from new.status then
        if l.creature_id is not null or l.sale_mode = 'contract_escrow' then
          update public.listings set availability = 'pending'
           where id = new.listing_id and availability = 'available';
        end if;
      end if;

      if new.status = 'released' and old.status is distinct from 'released' then
        if l.creature_id is not null then
          update public.listings set availability = 'sold' where id = new.listing_id;

          update public.creatures set owner_id = new.buyer_id
           where id = l.creature_id and owner_id = new.seller_id;

          if not exists (select 1 from public.alumni where order_id = new.id) then
            insert into public.alumni (creature_id, breeder_id, owner_id, order_id, handover_at)
            values (l.creature_id, new.seller_id, new.buyer_id, new.id, coalesce(new.handover_at, now()));
          end if;

          select exists (
            select 1 from public.pack_links p
             where least(p.requester_id, p.addressee_id) = least(new.seller_id, new.buyer_id)
               and greatest(p.requester_id, p.addressee_id) = greatest(new.seller_id, new.buyer_id)
          ) into pair_exists;

          if not pair_exists and not exists (
            select 1 from public.blocks b
             where (b.blocker_id = new.seller_id and b.blocked_id = new.buyer_id)
                or (b.blocker_id = new.buyer_id and b.blocked_id = new.seller_id)
          ) then
            insert into public.pack_links
              (requester_id, addressee_id, status, origin, origin_creature_id, accepted_at)
            values (new.seller_id, new.buyer_id, 'accepted', 'handover', l.creature_id, now());
          end if;
        elsif l.sale_mode = 'contract_escrow' then
          update public.listings set availability = 'sold' where id = new.listing_id;
        end if;
      end if;
    end if;
  end if;

  if new.status = 'released' and old.status is distinct from 'released' then
    if new.transporter_id is not null and new.transport_cents > 0 and not exists (
      select 1 from public.order_payouts where order_id = new.id and leg = 'transporter'
    ) then
      perform public.record_order_payout(new.id, new.transporter_id, 'transporter', new.transport_cents, null);
    end if;

    update public.service_bookings
       set status = 'completed', updated_at = now()
     where order_id = new.id
       and status in ('accepted', 'funds_held');
  elsif new.status = 'funds_held' and old.status is distinct from 'funds_held' then
    update public.service_bookings
       set status = 'funds_held', updated_at = now()
     where order_id = new.id
       and status = 'accepted';
  end if;

  return new;
end;
$fn$;

-- ============================================== MULTI-ITEM VARIANT CART
create table if not exists public.listing_variants (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 80),
  sku text check (sku is null or length(btrim(sku)) <= 64),
  option_values jsonb not null default '{}'::jsonb,
  price_cents integer check (price_cents is null or price_cents > 0),
  stock_quantity integer check (stock_quantity is null or stock_quantity >= 0),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_listing_variants_listing
  on public.listing_variants (listing_id, sort_order asc, created_at asc);

create or replace function public.enforce_non_animal_variant()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  creature uuid;
begin
  select l.creature_id into creature from public.listings l where l.id = new.listing_id;
  if not found then
    raise exception 'listing_not_found';
  end if;
  if creature is not null then
    raise exception 'variants_not_allowed_for_animals';
  end if;
  new.updated_at := now();
  return new;
end;
$fn$;

revoke execute on function public.enforce_non_animal_variant() from anon, authenticated, public;

drop trigger if exists trg_listing_variants_non_animal on public.listing_variants;
create trigger trg_listing_variants_non_animal
  before insert or update on public.listing_variants
  for each row execute function public.enforce_non_animal_variant();

alter table public.listing_variants enable row level security;

drop policy if exists "public read active listing variants" on public.listing_variants;
create policy "public read active listing variants" on public.listing_variants
  for select to anon, authenticated
  using (
    active = true
    or exists (
      select 1
        from public.listings l
       where l.id = listing_variants.listing_id
         and (
           l.seller_id = (select auth.uid())
           or (l.brand_id is not null and public.is_brand_manager(l.brand_id))
         )
    )
  );

drop policy if exists "seller manages listing variants" on public.listing_variants;
create policy "seller manages listing variants" on public.listing_variants
  for all to authenticated
  using (
    exists (
      select 1
        from public.listings l
       where l.id = listing_variants.listing_id
         and l.creature_id is null
         and (
           l.seller_id = (select auth.uid())
           or (l.brand_id is not null and public.is_brand_manager(l.brand_id))
         )
    )
  )
  with check (
    exists (
      select 1
        from public.listings l
       where l.id = listing_variants.listing_id
         and l.creature_id is null
         and (
           l.seller_id = (select auth.uid())
           or (l.brand_id is not null and public.is_brand_manager(l.brand_id))
         )
    )
  );

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  variant_id uuid references public.listing_variants(id) on delete cascade,
  quantity integer not null default 1 check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_cart_items_unique
  on public.cart_items (buyer_id, listing_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists idx_cart_items_buyer
  on public.cart_items (buyer_id, created_at desc);

alter table public.cart_items enable row level security;

drop policy if exists "buyer reads own cart items" on public.cart_items;
create policy "buyer reads own cart items" on public.cart_items
  for select to authenticated
  using (buyer_id = (select auth.uid()));

drop policy if exists "buyer inserts own cart items" on public.cart_items;
create policy "buyer inserts own cart items" on public.cart_items
  for insert to authenticated
  with check (
    buyer_id = (select auth.uid())
    and exists (
      select 1
        from public.listings l
       where l.id = cart_items.listing_id
         and l.deleted_at is null
         and l.creature_id is null
         and l.seller_id <> (select auth.uid())
    )
  );

drop policy if exists "buyer updates own cart items" on public.cart_items;
create policy "buyer updates own cart items" on public.cart_items
  for update to authenticated
  using (buyer_id = (select auth.uid()))
  with check (buyer_id = (select auth.uid()));

drop policy if exists "buyer deletes own cart items" on public.cart_items;
create policy "buyer deletes own cart items" on public.cart_items
  for delete to authenticated
  using (buyer_id = (select auth.uid()));

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete set null,
  variant_id uuid references public.listing_variants(id) on delete set null,
  title_snapshot text not null,
  variant_title_snapshot text,
  quantity integer not null check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents > 0),
  line_total_cents integer not null check (line_total_cents > 0),
  shipping_fee_cents integer not null default 0 check (shipping_fee_cents >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_order_items_order on public.order_items (order_id);

alter table public.order_items enable row level security;

drop policy if exists "parties read order items" on public.order_items;
create policy "parties read order items" on public.order_items
  for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1
        from public.orders o
       where o.id = order_items.order_id
         and (select auth.uid()) in (o.buyer_id, o.seller_id)
    )
  );

create or replace function public.checkout_cart(
  delivery_address text default null,
  delivery_contact text default null,
  fulfilment_mode text default 'shipped',
  notes text default null
)
returns uuid[]
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  addr text := nullif(btrim(coalesce(delivery_address, '')), '');
  contact text := nullif(btrim(coalesce(delivery_contact, '')), '');
  mode text := coalesce(nullif(btrim(fulfilment_mode), ''), 'shipped');
  clean_notes text := nullif(btrim(coalesce(notes, '')), '');
  cart_count integer := 0;
  seller_rec record;
  item_rec record;
  l_row record;
  v_row record;
  unit_cents integer;
  line_cents integer;
  group_subtotal integer;
  group_shipping integer;
  group_currency text;
  group_count integer;
  first_listing uuid;
  first_title text;
  snapshot_title text;
  b_bps integer;
  s_bps integer;
  b_fee integer;
  s_fee integer;
  oid uuid;
  created_ids uuid[] := array[]::uuid[];
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if mode not in ('shipped', 'in_person') then raise exception 'invalid_fulfilment_mode'; end if;

  if mode = 'shipped' then
    if addr is null then raise exception 'delivery_address_required'; end if;
    if contact is null then raise exception 'delivery_contact_required'; end if;
  end if;

  -- Lock the caller's cart lines first so concurrent checkouts serialize cleanly.
  perform 1
     from public.cart_items ci
    where ci.buyer_id = uid
    for update;

  select count(*) into cart_count from public.cart_items where buyer_id = uid;
  if cart_count = 0 then
    raise exception 'cart_empty';
  end if;

  -- Group by seller_id so every generated order maps to a single Stripe Connect seller.
  for seller_rec in
    select distinct l.seller_id
      from public.cart_items ci
      join public.listings l on l.id = ci.listing_id
     where ci.buyer_id = uid
     order by l.seller_id
  loop
    if seller_rec.seller_id = uid then
      raise exception 'cannot_buy_own_listing';
    end if;
    if not public.can_receive_payouts(seller_rec.seller_id) then
      raise exception 'seller_cannot_receive_payouts';
    end if;

    group_subtotal := 0;
    group_shipping := 0;
    group_currency := null;
    group_count := 0;
    first_listing := null;
    first_title := null;

    for item_rec in
      select ci.id as cart_item_id, ci.listing_id, ci.variant_id, ci.quantity
        from public.cart_items ci
        join public.listings l on l.id = ci.listing_id
       where ci.buyer_id = uid
         and l.seller_id = seller_rec.seller_id
       order by ci.listing_id, ci.variant_id nulls first
    loop
      select * into l_row
        from public.listings
       where id = item_rec.listing_id
       for update;

      if l_row is null or l_row.deleted_at is not null or l_row.availability <> 'available' then
        raise exception 'listing_unavailable';
      end if;
      if l_row.creature_id is not null then
        raise exception 'animal_not_cart_eligible';
      end if;
      if mode = 'in_person' and not ('local_pickup' = any(coalesce(l_row.fulfillment_options, array['shipping']::text[]))) then
        raise exception 'local_pickup_unavailable';
      end if;

      if item_rec.variant_id is not null then
        select * into v_row
          from public.listing_variants
         where id = item_rec.variant_id
           and listing_id = l_row.id
         for update;

        if v_row is null or not v_row.active then
          raise exception 'variant_unavailable';
        end if;

        unit_cents := coalesce(v_row.price_cents, l_row.price_cents);

        if v_row.stock_quantity is not null then
          if v_row.stock_quantity < item_rec.quantity then
            raise exception 'insufficient_stock';
          end if;
          update public.listing_variants
             set stock_quantity = stock_quantity - item_rec.quantity,
                 updated_at = now()
           where id = v_row.id;
        elsif l_row.stock_quantity is not null then
          if l_row.stock_quantity < item_rec.quantity then
            raise exception 'insufficient_stock';
          end if;
          update public.listings
             set stock_quantity = stock_quantity - item_rec.quantity,
                 updated_at = now()
           where id = l_row.id;
        end if;
      else
        unit_cents := l_row.price_cents;
        if l_row.stock_quantity is not null then
          if l_row.stock_quantity < item_rec.quantity then
            raise exception 'insufficient_stock';
          end if;
          update public.listings
             set stock_quantity = stock_quantity - item_rec.quantity,
                 updated_at = now()
           where id = l_row.id;
        end if;
      end if;

      if unit_cents is null or unit_cents <= 0 then
        raise exception 'listing_not_priced';
      end if;

      line_cents := unit_cents * item_rec.quantity;
      group_subtotal := group_subtotal + line_cents;
      if mode = 'shipped' then
        group_shipping := greatest(group_shipping, coalesce(l_row.shipping_fee_cents, 0));
      end if;
      group_currency := coalesce(group_currency, l_row.currency, 'usd');
      group_count := group_count + 1;
      if first_listing is null then
        first_listing := l_row.id;
        first_title := l_row.title;
      end if;
    end loop;

    b_bps := public.buyer_fee_bps();
    s_bps := public.seller_fee_bps_for(seller_rec.seller_id);
    b_fee := least(round(group_subtotal * b_bps / 10000.0)::integer, public.buyer_fee_cap_cents());
    s_fee := round(group_subtotal * s_bps / 10000.0)::integer;

    snapshot_title := case
      when group_count = 1 then first_title
      else first_title || ' + ' || (group_count - 1) || ' more item' || case when group_count - 1 = 1 then '' else 's' end
    end;

    insert into public.orders (
      buyer_id, seller_id, listing_id, title_snapshot,
      amount_cents, shipping_cents, deposit_cents, currency,
      buyer_fee_bps, seller_fee_bps, buyer_fee_cents, seller_fee_cents,
      inspection_hours, fulfilment, status,
      delivery_address, delivery_contact
    )
    values (
      uid, seller_rec.seller_id,
      case when group_count = 1 then first_listing else null end,
      snapshot_title,
      group_subtotal, group_shipping, 0, coalesce(group_currency, 'usd'),
      b_bps, s_bps, b_fee, s_fee,
      24, mode, 'awaiting_payment',
      addr, contact
    )
    returning id into oid;

    insert into public.order_items (
      order_id, listing_id, variant_id,
      title_snapshot, variant_title_snapshot,
      quantity, unit_price_cents, line_total_cents, shipping_fee_cents
    )
    select
      oid,
      ci.listing_id,
      ci.variant_id,
      l.title,
      v.title,
      ci.quantity,
      coalesce(v.price_cents, l.price_cents),
      coalesce(v.price_cents, l.price_cents) * ci.quantity,
      coalesce(l.shipping_fee_cents, 0)
    from public.cart_items ci
    join public.listings l on l.id = ci.listing_id
    left join public.listing_variants v on v.id = ci.variant_id
    where ci.buyer_id = uid
      and l.seller_id = seller_rec.seller_id
    order by ci.created_at asc;

    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (
      oid, uid, null, 'awaiting_payment',
      'cart checkout (' || mode || ', items=' || group_count || ', shipping=' || group_shipping || ')'
        || case when clean_notes is not null then ': ' || clean_notes else '' end
    );

    created_ids := array_append(created_ids, oid);
  end loop;

  delete from public.cart_items where buyer_id = uid;
  return created_ids;
end;
$fn$;

revoke execute on function public.checkout_cart(text, text, text, text) from anon, public;
grant execute on function public.checkout_cart(text, text, text, text) to authenticated;

-- ============================================== CHARGEBACK DISPUTE FREEZE
create or replace function public.freeze_order_on_dispute(
  target_order uuid default null,
  payment_intent_id text default null,
  dispute_id text default null,
  dispute_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  resolved_id uuid;
  o record;
  clean_pi text := nullif(btrim(coalesce(payment_intent_id, '')), '');
  clean_dp text := nullif(btrim(coalesce(dispute_id, '')), '');
  clean_reason text := nullif(btrim(coalesce(dispute_reason, '')), '');
  event_note text;
begin
  if target_order is not null then
    select id into resolved_id from public.orders where id = target_order;
  end if;

  if resolved_id is null and clean_pi is not null then
    select p.order_id into resolved_id
      from public.order_payments p
     where p.stripe_payment_intent_id = clean_pi
     limit 1;

    if resolved_id is null then
      select id into resolved_id
        from public.orders
       where stripe_payment_intent_id = clean_pi
       limit 1;
    end if;
  end if;

  if resolved_id is null then
    return null;
  end if;

  select * into o from public.orders where id = resolved_id for update;
  if o is null then
    return null;
  end if;

  if o.payout_frozen and o.status = 'disputed' and (clean_dp is null or o.stripe_dispute_id = clean_dp) then
    return o.id;
  end if;

  update public.orders
     set status = 'disputed',
         payout_frozen = true,
         stripe_dispute_id = coalesce(clean_dp, stripe_dispute_id),
         updated_at = now()
   where id = o.id;

  event_note := 'stripe chargeback dispute'
    || coalesce(' ' || clean_dp, '')
    || coalesce(' (' || clean_reason || ')', '');

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (o.id, null, o.status, 'disputed', event_note);

  return o.id;
end;
$fn$;

revoke execute on function public.freeze_order_on_dispute(uuid, text, text, text)
  from anon, authenticated, public;

-- Block frozen / disputed orders from payout release queues and execution.
create or replace function public.pending_payouts()
returns table (
  payout_id uuid,
  order_id uuid,
  recipient_id uuid,
  leg text,
  amount_cents integer,
  destination_account text,
  currency text
)
language sql
stable
security definer
set search_path = public
as $fn$
  select p.id, p.order_id, p.recipient_id, p.leg, p.amount_cents,
         a.stripe_account_id, o.currency
    from public.order_payouts p
    join public.orders o on o.id = p.order_id
    join public.seller_payout_accounts a on a.profile_id = p.recipient_id
   where p.status = 'pending'
     and p.stripe_transfer_id is null
     and a.payouts_enabled
     and o.status = 'released'
     and not coalesce(o.payout_frozen, false)
   order by p.created_at asc;
$fn$;

revoke execute on function public.pending_payouts() from anon, authenticated, public;

create or replace function public.mark_payout_paid(target_payout uuid, transfer_id text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  existing uuid;
  frozen boolean;
begin
  if transfer_id is null or btrim(transfer_id) = '' then
    raise exception 'transfer_id_required';
  end if;

  select id into existing from public.order_payouts where stripe_transfer_id = btrim(transfer_id);
  if existing is not null then return; end if;

  select (o.payout_frozen or o.status = 'disputed') into frozen
    from public.order_payouts p
    join public.orders o on o.id = p.order_id
   where p.id = target_payout;

  if coalesce(frozen, false) then
    raise exception 'payout_frozen';
  end if;

  update public.order_payouts
     set stripe_transfer_id = btrim(transfer_id),
         status = 'paid',
         paid_at = now()
   where id = target_payout
     and status = 'pending';
end;
$fn$;

revoke execute on function public.mark_payout_paid(uuid, text) from anon, authenticated, public;

create or replace function public.payout_on_order_released()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  owed integer;
begin
  if new.status = 'released'
     and old.status is distinct from 'released'
     and not coalesce(new.payout_frozen, false) then
    owed := new.amount_cents
          + coalesce(new.shipping_cents, 0)
          - (new.seller_fee_cents - coalesce(new.seller_fee_credit_cents, 0));
    if owed > 0 and not exists (
      select 1 from public.order_payouts
       where order_id = new.id and leg = 'seller'
    ) then
      perform public.record_order_payout(new.id, new.seller_id, 'seller', owed, null);
    end if;
  end if;
  return new;
end;
$fn$;
