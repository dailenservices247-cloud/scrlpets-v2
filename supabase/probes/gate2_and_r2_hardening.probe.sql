-- Probes Batch R2 Commerce/Legal Seams & Security Gate 2 Hardening (rolled back):
-- 1. Mandatory AAL2 enforcement inside is_platform_admin() & has_platform_role()
-- 2. Admin audit_log immutability, anti-self-dealing, and >=$500 dual-control settlement
-- 3. Scoped moderator RBAC (allowed report resolution; blocked admin suspension, settle_order, role grants)
-- 4. Login lockout RPCs revoked from anon & authenticated (service_role only)
-- 5. Server-priced request_service_booking, 'service' fulfilment, bidirectional booking<->order sync
-- 6. Single-item 'shipped' checkout + stock decrement/restore & mixed-currency cart rejection
-- 7. Buyer confirm_supply_delivery & request_supply_return RMA
-- 8. Admin/moderator vet_attested_at (attest_animal_record) & moderation_appeals

begin;
create temp table probe_out (msg text) on commit drop;

do $probe$
declare
  admin_main   uuid := '911e7e22-0eae-437f-b402-2d7fdd6f630f';
  seller       uuid := '00000000-0000-0000-0000-000000000011';
  buyer        uuid := '00000000-0000-0000-0000-000000000001';
  admin_two    uuid;
  mod_user     uuid;
  v_lst        uuid;
  v_ord        uuid;
  v_svc        uuid;
  v_bk         uuid;
  v_bk_ord     uuid;
  v_lst_ship   uuid;
  v_ord_ship   uuid;
  v_lst_usd    uuid;
  v_lst_eur    uuid;
  v_creature   uuid;
  v_report     uuid;
  v_appeal     uuid;
  got          text;
  n            integer;
  results      text := '';
begin
  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = true where key = 'payments_enabled';

  select id into admin_two
    from public.profiles
   where id not in (admin_main, seller, buyer)
   order by created_at asc
   limit 1;

  select id into mod_user
    from public.profiles
   where id not in (admin_main, seller, buyer, admin_two)
   order by created_at asc
   limit 1;

  if admin_two is null or mod_user is null then
    raise exception 'PROBE INVALID: expected at least 5 profiles in dev fixtures';
  end if;

  delete from public.account_suspensions where profile_id in (admin_main, seller, buyer, admin_two, mod_user);
  delete from public.platform_roles where profile_id in (admin_two, mod_user, buyer, seller);
  insert into public.platform_roles (profile_id, role) values (admin_main, 'admin') on conflict do nothing;

  perform public.upsert_payout_account(seller, 'acct_probe_r2_seller', true, true, true);
  perform public.upsert_payout_account(admin_main, 'acct_probe_r2_admin', true, true, true);

  -- =========================================================================
  -- 1. is_platform_admin() requires aal2
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.is_platform_admin() then
    raise exception 'PROBE FAILED: is_platform_admin() returned true for aal1 session';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not public.is_platform_admin() then
    raise exception 'PROBE FAILED: is_platform_admin() returned false for aal2 admin';
  end if;
  results := results || E'1 is_platform_admin enforces aal2\n';

  -- =========================================================================
  -- 2. Anti-self-dealing, >=$500 dual-control, & immutable admin_audit_log
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.listings (seller_id, title, price_cents, availability)
  values (admin_main, 'PROBE Self Dealing Order', 20000, 'available')
  returning id into v_lst;
  insert into public.orders (buyer_id, seller_id, listing_id, amount_cents, status)
  values (buyer, admin_main, v_lst, 20000, 'funds_held')
  returning id into v_ord;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.settle_order(v_ord, 'guarantee_not_covered', 'self deal test');
    raise exception 'PROBE FAILED: admin settled own order as seller';
  exception when others then
    if sqlerrm <> 'admin_self_dealing_forbidden' then raise; end if;
  end;

  -- Add 2nd admin so dual-control triggers on >= 50000 cents ($500)
  perform set_config('role', 'postgres', true);
  insert into public.platform_roles (profile_id, role) values (admin_two, 'admin');
  insert into public.listings (seller_id, title, price_cents, availability)
  values (seller, 'PROBE High Value Order', 60000, 'available')
  returning id into v_lst;
  insert into public.orders (buyer_id, seller_id, listing_id, amount_cents, status)
  values (buyer, seller, v_lst, 60000, 'funds_held')
  returning id into v_ord;
  perform public.record_order_payment(v_ord, 'full', public.order_due_cents(v_ord), 'pi_probe_dual_1');

  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.settle_order(v_ord, 'wrong_animal', 'unilateral attempt');
    raise exception 'PROBE FAILED: single admin settled >=$500 order when 2 admins exist';
  exception when others then
    if sqlerrm <> 'dual_control_second_admin_required' then raise; end if;
  end;

  perform public.propose_order_settlement(v_ord, 'wrong_animal', 'first admin signoff', null);

  perform set_config('request.jwt.claims', json_build_object('sub', admin_two, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.settle_order(v_ord, 'wrong_animal', 'second admin approval', null);

  select status into got from public.orders where id = v_ord;
  if got <> 'refunded' then
    raise exception 'PROBE FAILED: dual-control settle_order left status=%', got;
  end if;

  select count(*) into n from public.admin_audit_log where target_id = v_ord::text;
  if n < 2 then
    raise exception 'PROBE FAILED: expected >=2 admin_audit_log entries for dual-control settlement, got %', n;
  end if;

  perform set_config('role', 'postgres', true);
  begin
    delete from public.admin_audit_log where target_id = v_ord::text;
    raise exception 'PROBE FAILED: admin_audit_log permitted DELETE';
  exception when others then
    if sqlerrm <> 'audit_log_immutable' then raise; end if;
  end;
  results := results || E'2 anti-self-dealing, dual-control >=$500 settlement, and immutable admin_audit_log verified\n';

  -- =========================================================================
  -- 3. Scoped moderator RBAC
  -- =========================================================================
  insert into public.platform_roles (profile_id, role) values (mod_user, 'moderator');
  insert into public.content_reports (reporter_id, target_kind, target_id, reason, details)
  values (buyer, 'profile', seller, 'spam', 'probe moderator report')
  returning id into v_report;

  perform set_config('request.jwt.claims', json_build_object('sub', mod_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.is_platform_admin() or not public.is_platform_moderator() then
    raise exception 'PROBE FAILED: moderator role predicates mismatch';
  end if;

  perform public.resolve_report(v_report, 'dismissed', 'moderated cleanly');

  begin
    perform public.suspend_account(admin_main, 'moderator attempt', 1);
    raise exception 'PROBE FAILED: moderator suspended an admin';
  exception when others then
    if sqlerrm not in ('cannot_suspend_admin', 'not_permitted', 'admin_required') then raise; end if;
  end;

  begin
    perform public.manage_platform_role(buyer, 'admin', true, 'privilege escalation');
    raise exception 'PROBE FAILED: moderator granted admin role';
  exception when others then
    if sqlerrm not in ('not_permitted', 'admin_required') then raise; end if;
  end;
  results := results || E'3 scoped moderator RBAC permits report review while blocking privilege escalation\n';

  -- =========================================================================
  -- 4. Lockout RPCs revoked from client roles
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  if has_function_privilege('anon', 'public.is_locked_out(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.record_login_failure(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.clear_login_failures(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.is_locked_out(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.record_login_failure(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.clear_login_failures(text)', 'EXECUTE') then
    raise exception 'PROBE FAILED: login lockout RPCs still executable by anon/authenticated';
  end if;
  results := results || E'4 login lockout RPCs restricted to service_role\n';

  -- =========================================================================
  -- 5. Server-priced service bookings, 'service' fulfilment, & order sync
  -- =========================================================================
  insert into public.services (
    owner_id, name, category, price_cents, booking_enabled, deposit_required, deposit_amount_cents, active,
    service_tier_rates
  )
  values (
    seller, 'PROBE Grooming Sync', 'grooming', 12000, true, true, 3000, true,
    '[{"name":"Full Spa","priceCents":18500}]'::jsonb
  )
  returning id into v_svc;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.service_bookings (service_id, provider_id, buyer_id, quoted_price_cents, deposit_cents, scheduled_date, status)
    values (v_svc, seller, buyer, 1, 0, (current_date + interval '3 days')::date, 'requested');
    raise exception 'PROBE FAILED: direct client INSERT into service_bookings succeeded';
  exception when insufficient_privilege then
    null;
  when others then
    if sqlstate <> '42501' then raise; end if;
  end;

  v_bk := public.request_service_booking(v_svc, 'Full Spa', (current_date + interval '3 days')::date, 'morning', 'Milo', null);
  select quoted_price_cents::text into got from public.service_bookings where id = v_bk;
  if got <> '18500' then
    raise exception 'PROBE FAILED: expected server tier price 18500, got %', got;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform public.transition_service_booking(v_bk, 'accepted', null, 'Confirmed');

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  v_bk_ord := public.create_service_booking_order(v_bk);
  select fulfilment into got from public.orders where id = v_bk_ord;
  if got <> 'service' then
    raise exception 'PROBE FAILED: expected service booking order fulfilment=service, got %', got;
  end if;

  perform set_config('role', 'postgres', true);
  perform public.record_order_payment(v_bk_ord, 'full', public.order_due_cents(v_bk_ord), 'pi_probe_srv_sync');

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.transition_service_booking(v_bk, 'completed', null, 'Finished session');

  select status into got from public.orders where id = v_bk_ord;
  if got <> 'inspection' then
    raise exception 'PROBE FAILED: completing service booking left order status=% instead of inspection', got;
  end if;
  results := results || E'5 service bookings enforce server pricing, use service fulfilment, and sync completion to orders\n';

  -- =========================================================================
  -- 6. Single-item 'shipped' checkout + stock restore + mixed-currency guard
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.listings (seller_id, title, price_cents, availability, stock_quantity, shipping_fee_cents, fulfillment_options, currency)
  values (seller, 'PROBE Harness', 4500, 'available', 3, 900, array['shipping']::text[], 'usd')
  returning id into v_lst_ship;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  v_ord_ship := public.create_order(v_lst_ship, null, null, null, 'shipped');

  select status || '/' || fulfilment || '/' || shipping_cents into got from public.orders where id = v_ord_ship;
  if got <> 'awaiting_payment/shipped/900' then
    raise exception 'PROBE FAILED: shipped create_order produced %', got;
  end if;

  select stock_quantity::text into got from public.listings where id = v_lst_ship;
  if got <> '2' then
    raise exception 'PROBE FAILED: expected stock decremented to 2, got %', got;
  end if;

  perform public.advance_order(v_ord_ship, 'cancelled', 'buyer cancelled');
  select stock_quantity::text into got from public.listings where id = v_lst_ship;
  if got <> '3' then
    raise exception 'PROBE FAILED: expected stock restored to 3 after cancel, got %', got;
  end if;

  perform set_config('role', 'postgres', true);
  insert into public.listings (seller_id, title, price_cents, availability, currency)
  values (seller, 'PROBE USD Item', 2000, 'available', 'usd') returning id into v_lst_usd;
  insert into public.listings (seller_id, title, price_cents, availability, currency)
  values (seller, 'PROBE EUR Item', 2500, 'available', 'eur') returning id into v_lst_eur;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.cart_items (buyer_id, listing_id, quantity)
  values (buyer, v_lst_usd, 1), (buyer, v_lst_eur, 1);

  begin
    perform public.checkout_cart('123 Main St', '555-0100', 'shipped', null);
    raise exception 'PROBE FAILED: checkout_cart allowed mixed currencies in one seller order';
  exception when others then
    if sqlerrm <> 'mixed_currency_not_supported' then raise; end if;
  end;
  delete from public.cart_items where buyer_id = buyer and listing_id in (v_lst_usd, v_lst_eur);
  results := results || E'6 single-item shipped order + stock restore + mixed-currency cart guard verified\n';

  -- =========================================================================
  -- 7. Buyer supply delivery confirmation + RMA return request
  -- =========================================================================
  v_ord_ship := public.create_order(v_lst_ship, null, null, null, 'shipped');
  perform set_config('role', 'postgres', true);
  perform public.record_order_payment(v_ord_ship, 'full', public.order_due_cents(v_ord_ship), 'pi_probe_supply_1');

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.record_shipment(v_ord_ship, 'UPS', '1ZPROBE999');

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform public.confirm_supply_delivery(v_ord_ship);
  select status into got from public.orders where id = v_ord_ship;
  if got <> 'inspection' then
    raise exception 'PROBE FAILED: confirm_supply_delivery left status=%', got;
  end if;

  perform public.request_supply_return(v_ord_ship, 'wrong size arrived');
  select status into got from public.orders where id = v_ord_ship;
  if got <> 'disputed' then
    raise exception 'PROBE FAILED: request_supply_return left status=%', got;
  end if;
  results := results || E'7 buyer supply delivery confirmation and RMA return request verified\n';

  -- =========================================================================
  -- 8. Vet attestation (attest_animal_record) & moderation appeals
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.creatures (owner_id, name, species, slug)
  values (seller, 'PROBE Attest Dog', 'Dog', 'probe-attest-' || substr(md5(random()::text), 1, 8))
  returning id into v_creature;
  insert into public.animal_records (creature_id, vaccinations_declared)
  values (v_creature, 'Rabies verified');

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    update public.animal_records set vet_attested_at = now() where creature_id = v_creature;
    raise exception 'PROBE FAILED: owner spoofed vet_attested_at directly';
  exception when others then
    if sqlerrm <> 'vet_attestation_not_self_writable' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.attest_animal_record(v_creature, 'Clinic certificate #A12 checked');
  select (vet_attested_at is not null)::text into got from public.animal_records where creature_id = v_creature;
  if got <> 'true' then
    raise exception 'PROBE FAILED: attest_animal_record did not set vet_attested_at';
  end if;

  -- Suspended user may still file an appeal, and moderator can resolve it
  perform set_config('request.jwt.claims', json_build_object('sub', admin_main, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.suspend_account(buyer, 'probe temp suspension', 1);

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  v_appeal := public.submit_moderation_appeal('suspension', null, 'Appealing probe suspension');

  perform set_config('request.jwt.claims', json_build_object('sub', mod_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.resolve_moderation_appeal(v_appeal, 'upheld', 'Restored cleanly');
  select status into got from public.moderation_appeals where id = v_appeal;
  if got <> 'upheld' then
    raise exception 'PROBE FAILED: expected appeal status=upheld, got %', got;
  end if;
  results := results || E'8 vet_attested_at RPC and suspended-user moderation appeals verified\n';

  perform set_config('role', 'postgres', true);
  insert into probe_out select unnest(string_to_array(rtrim(results, E'\n'), E'\n'));
end;
$probe$;

select msg from probe_out;
rollback;
