-- Probes Phase 1 operational chains:
-- 1. Litter offspring & weight records (breeder/brand-manager write, public read)
-- 2. USDA transport welfare logs (seller/assigned transporter write, party/admin read)
-- 3. Service bookings & transition_service_booking RPC
-- 4. Multi-item variant cart & atomic stock-checked checkout_cart RPC
-- 5. Stripe chargeback freeze_order_on_dispute & payout release blocking

begin;
create temp table probe_out (msg text) on commit drop;

do $probe$
declare
  seller uuid := '00000000-0000-0000-0000-000000000011';
  buyer  uuid := '00000000-0000-0000-0000-000000000001';
  hauler uuid;
  lit uuid;
  v_offspring_id uuid;
  t_ord uuid;
  svc uuid;
  bk uuid;
  l1 uuid;
  l2 uuid;
  v1 uuid;
  cart_orders uuid[];
  cart_ord uuid;
  pay_ord uuid;
  pay_payout uuid;
  n integer;
  got text;
  results text := '';
begin
  perform set_config('role', 'postgres', true);
  select id into hauler from public.profiles where id not in (seller, buyer) limit 1;
  if hauler is null then
    raise exception 'PROBE FAILED: expected at least 3 profiles in dev fixture';
  end if;

  -- =========================================================================
  -- 1. Litter weights: breeder writes, public/buyer reads, non-breeder blocked
  -- =========================================================================
  insert into public.litters (owner_id, name, species, breed, status)
  values (seller, 'PROBE Litter Weights', 'dog', 'Working Shepherd', 'born')
  returning id into lit;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.litter_offspring (litter_id, name, collar_color, gender, birth_weight_grams, recorded_by)
  values (lit, 'Collar Teal', '#14b8a6', 'male', 480, seller)
  returning id into v_offspring_id;

  insert into public.litter_weight_records (offspring_id, day_number, weight_grams, recorded_by)
  values (v_offspring_id, 0, 480, seller), (v_offspring_id, 7, 960, seller);
  results := results || E'1a breeder recorded litter offspring and weight curve\n';

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.litter_weight_records w where w.offspring_id = v_offspring_id;
  if n <> 2 then
    raise exception 'PROBE FAILED: buyer expected 2 weight records, got %', n;
  end if;
  results := results || E'1b public/buyer read access matches litters\n';

  begin
    insert into public.litter_weight_records (offspring_id, day_number, weight_grams, recorded_by)
    values (v_offspring_id, 8, 1020, buyer);
    raise exception 'PROBE FAILED: non-breeder inserted litter weight record';
  exception when insufficient_privilege then
    results := results || E'1c non-breeder blocked from writing litter weight records\n';
  end;

  -- =========================================================================
  -- 2. USDA transport welfare logs: transporter & seller write, buyer blocked
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.orders (
    buyer_id, seller_id, title_snapshot, amount_cents, transport_cents,
    transporter_id, fulfilment, pickup_region, delivery_region, status
  )
  values (buyer, seller, 'PROBE Transport Welfare', 100000, 15000, hauler, 'transported', 'OH', 'MI', 'dispatched')
  returning id into t_ord;

  perform set_config('request.jwt.claims', json_build_object('sub', hauler, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.transport_welfare_logs (order_id, logged_by, temp_fahrenheit, hydrated, activity, location_note)
  values (t_ord, hauler, 68.5, true, 'Water and 15-min rest walk', 'I-75 Rest Area');

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  insert into public.transport_welfare_logs (order_id, logged_by, temp_fahrenheit, hydrated, activity)
  values (t_ord, seller, 69.0, true, 'Pre-departure hydration check');
  results := results || E'2a assigned transporter and seller inserted welfare logs\n';

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.transport_welfare_logs where order_id = t_ord;
  if n <> 2 then
    raise exception 'PROBE FAILED: buyer expected 2 welfare logs, got %', n;
  end if;

  begin
    insert into public.transport_welfare_logs (order_id, logged_by, temp_fahrenheit, hydrated, activity)
    values (t_ord, buyer, 70.0, true, 'Forged buyer log');
    raise exception 'PROBE FAILED: buyer inserted driver welfare log';
  exception when insufficient_privilege then
    results := results || E'2b buyer reads welfare logs and cannot forge check-ins\n';
  end;

  -- =========================================================================
  -- 3. Service bookings & transition_service_booking state machine
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.services (owner_id, name, category, price_cents, booking_enabled, deposit_required, deposit_amount_cents, active)
  values (seller, 'PROBE Obedience Eval', 'training', 12000, true, true, 3000, true)
  returning id into svc;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.service_bookings (service_id, provider_id, buyer_id, quoted_price_cents, deposit_cents, scheduled_date, creature_name, status)
  values (svc, seller, buyer, 12000, 3000, (current_date + interval '5 days')::date, 'Rex', 'requested')
  returning id into bk;

  begin
    perform public.transition_service_booking(bk, 'accepted', null, null);
    raise exception 'PROBE FAILED: buyer accepted their own booking';
  exception when others then
    if sqlerrm <> 'not_the_provider' then raise; end if;
    results := results || E'3a buyer blocked from self-accepting service booking\n';
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform public.transition_service_booking(bk, 'accepted', 14000, 'Confirmed 10am slot');

  begin
    perform public.transition_service_booking(bk, 'funds_held', null, null);
    raise exception 'PROBE FAILED: provider spoofed funds_held without capture';
  exception when others then
    if sqlerrm <> 'payment_capture_required' then raise; end if;
    results := results || E'3b client blocked from asserting funds_held without capture\n';
  end;

  perform public.transition_service_booking(bk, 'completed', null, 'Session finished');
  select status into got from public.service_bookings where id = bk;
  if got <> 'completed' then
    raise exception 'PROBE FAILED: expected completed booking status, got %', got;
  end if;
  results := results || E'3c provider transitioned booking requested -> accepted -> completed\n';

  -- =========================================================================
  -- 4. Multi-item variant cart & stock-safe checkout_cart RPC
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = false where key = 'payments_enabled';
  perform public.upsert_payout_account(seller, 'acct_probe_cart', true, true, true);

  insert into public.listings (seller_id, title, price_cents, availability, stock_quantity, shipping_fee_cents, fulfillment_options)
  values (seller, 'PROBE Kibble', 3000, 'available', 10, 1200, array['shipping']::text[])
  returning id into l1;

  insert into public.listing_variants (listing_id, title, price_cents, stock_quantity)
  values (l1, '30 lb Bag', 5400, 2)
  returning id into v1;

  insert into public.listings (seller_id, title, price_cents, availability, stock_quantity, shipping_fee_cents, fulfillment_options)
  values (seller, 'PROBE Leash', 2200, 'available', 5, 800, array['shipping']::text[])
  returning id into l2;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.cart_items (buyer_id, listing_id, variant_id, quantity)
  values (buyer, l1, v1, 3), (buyer, l2, null, 1);

  begin
    perform public.checkout_cart('123 Maple St, Columbus OH', '614-555-0199', 'shipped', null);
    raise exception 'PROBE FAILED: checkout_cart succeeded while payments_enabled = false';
  exception when others then
    if sqlerrm <> 'payments_disabled' then raise; end if;
    results := results || E'4a checkout_cart blocked when payments_enabled = false\n';
  end;

  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = true where key = 'payments_enabled';
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  begin
    perform public.checkout_cart('123 Maple St, Columbus OH', '614-555-0199', 'shipped', null);
    raise exception 'PROBE FAILED: checkout_cart allowed over-stock purchase';
  exception when others then
    if sqlerrm <> 'insufficient_stock' then raise; end if;
    results := results || E'4b checkout_cart atomically rejected insufficient variant stock\n';
  end;

  update public.cart_items set quantity = 2 where buyer_id = buyer and listing_id = l1 and variant_id = v1;
  cart_orders := public.checkout_cart('123 Maple St, Columbus OH', '614-555-0199', 'shipped', 'Leave at porch');
  if array_length(cart_orders, 1) <> 1 then
    raise exception 'PROBE FAILED: expected 1 grouped seller order, got %', array_length(cart_orders, 1);
  end if;
  cart_ord := cart_orders[1];

  select stock_quantity into n from public.listing_variants where id = v1;
  if n <> 0 then
    raise exception 'PROBE FAILED: expected variant stock 0 after checkout, got %', n;
  end if;

  select amount_cents || '/' || shipping_cents || '/' || status into got
    from public.orders where id = cart_ord;
  if got <> '13000/1200/awaiting_payment' then
    raise exception 'PROBE FAILED: cart order mismatch %', got;
  end if;

  select count(*) into n from public.order_items where order_id = cart_ord;
  if n <> 2 then
    raise exception 'PROBE FAILED: expected 2 order_items rows, got %', n;
  end if;

  select count(*) into n from public.cart_items where buyer_id = buyer;
  if n <> 0 then
    raise exception 'PROBE FAILED: cart_items not cleared after checkout';
  end if;
  results := results || E'4c checkout_cart decremented variant stock, recorded shipping & order_items, cleared cart\n';

  -- =========================================================================
  -- 5. Stripe chargeback freeze_order_on_dispute blocks pending payout release
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.orders (
    buyer_id, seller_id, listing_id, title_snapshot,
    amount_cents, seller_fee_bps, seller_fee_cents, buyer_fee_cents,
    status, fulfilment
  )
  values (buyer, seller, l2, 'PROBE Chargeback Order', 50000, 500, 2500, 1500, 'awaiting_payment', 'in_person')
  returning id into pay_ord;

  perform public.record_order_payment(pay_ord, 'full', 51500, 'pi_probe_cb_1');
  update public.orders set status = 'released' where id = pay_ord;

  select payout_id into pay_payout from public.pending_payouts() where order_id = pay_ord;
  if pay_payout is null then
    raise exception 'PROBE FAILED: expected pending seller payout before dispute';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.freeze_order_on_dispute(pay_ord, 'pi_probe_cb_1', 'dp_probe_1', 'fraudulent');
    raise exception 'PROBE FAILED: client called service-only freeze_order_on_dispute';
  exception when insufficient_privilege then
    results := results || E'5a authenticated client cannot invoke freeze_order_on_dispute\n';
  end;

  perform set_config('role', 'postgres', true);
  perform public.freeze_order_on_dispute(null, 'pi_probe_cb_1', 'dp_probe_1', 'fraudulent');

  select status || '/' || payout_frozen::text into got from public.orders where id = pay_ord;
  if got <> 'disputed/true' then
    raise exception 'PROBE FAILED: expected disputed/true after freeze, got %', got;
  end if;

  select count(*) into n from public.pending_payouts() where order_id = pay_ord;
  if n <> 0 then
    raise exception 'PROBE FAILED: frozen order payout still appeared in pending_payouts()';
  end if;

  begin
    perform public.mark_payout_paid(pay_payout, 'tr_should_fail');
    raise exception 'PROBE FAILED: mark_payout_paid succeeded on frozen order';
  exception when others then
    if sqlerrm <> 'payout_frozen' then raise; end if;
    results := results || E'5b freeze_order_on_dispute set disputed, logged event, and blocked payout release\n';
  end;

  update public.platform_flags set enabled = false where key = 'payments_enabled';
  insert into probe_out (msg) select unnest(string_to_array(btrim(results, E'\n'), E'\n'));
end $probe$;

select msg from probe_out;
rollback;
