-- Probes Waves 2 & 3 monetization, promos lifecycle, creator tips, subscriptions, and social connections:
-- 1. Service booking -> Held Payment order creation & automatic status sync
-- 2. Promos draft isolation from unified_feed until paid activation + attribution counters
-- 3. Creator monetization settings, self-tip guard, and 5% platform fee split
-- 4. activate_paid_subscription under idx_subscriptions_one_active
-- 5. social_connections secret column privilege enforcement

begin;
create temp table probe_out (msg text) on commit drop;

do $probe$
declare
  seller uuid := '00000000-0000-0000-0000-000000000011';
  buyer  uuid := '00000000-0000-0000-0000-000000000001';
  svc uuid;
  bk uuid;
  bk_ord uuid;
  v_promo_id uuid;
  host_post uuid;
  tip_id uuid;
  sub_id uuid;
  conn_id uuid;
  n integer;
  got text;
  results text := '';
begin
  perform set_config('role', 'postgres', true);
  perform public.upsert_payout_account(seller, 'acct_probe_wave2', true, true, true);
  update public.platform_flags set enabled = false where key = 'payments_enabled';
  update public.platform_flags set enabled = false where key = 'subscriptions_enabled';

  -- =========================================================================
  -- 1. Service booking -> Held Payment order bridge & automatic lifecycle sync
  -- =========================================================================
  insert into public.services (owner_id, name, category, price_cents, booking_enabled, deposit_required, deposit_amount_cents, active)
  values (seller, 'PROBE Grooming Full', 'grooming', 15000, true, true, 4000, true)
  returning id into svc;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.service_bookings (service_id, provider_id, buyer_id, quoted_price_cents, deposit_cents, scheduled_date, tier_name, status)
  values (svc, seller, buyer, 15000, 4000, (current_date + interval '4 days')::date, 'Deluxe Spa', 'requested')
  returning id into bk;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform public.transition_service_booking(bk, 'accepted', 16000, 'Confirmed deluxe slot');

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.create_service_booking_order(bk);
    raise exception 'PROBE FAILED: create_service_booking_order succeeded with payments_enabled = false';
  exception when others then
    if sqlerrm <> 'payments_disabled' then raise; end if;
    results := results || E'1a create_service_booking_order blocked when payments_enabled = false\n';
  end;

  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = true where key = 'payments_enabled';

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  bk_ord := public.create_service_booking_order(bk);

  -- Second call returns existing order idempotently.
  if public.create_service_booking_order(bk) <> bk_ord then
    raise exception 'PROBE FAILED: create_service_booking_order was not idempotent';
  end if;

  perform set_config('role', 'postgres', true);
  perform public.record_order_payment(bk_ord, 'full', public.order_due_cents(bk_ord), 'pi_probe_bk_1');
  select status into got from public.service_bookings where id = bk;
  if got <> 'funds_held' then
    raise exception 'PROBE FAILED: expected service booking funds_held, got %', got;
  end if;

  update public.orders set status = 'released' where id = bk_ord;
  select status into got from public.service_bookings where id = bk;
  if got <> 'completed' then
    raise exception 'PROBE FAILED: expected service booking completed on release, got %', got;
  end if;
  results := results || E'1b create_service_booking_order linked order and synced funds_held -> completed\n';

  -- =========================================================================
  -- 2. Promos draft isolation from unified_feed & paid activation + attribution
  -- =========================================================================
  insert into public.posts (author_id, content_type, body, media_url, posting_as_type)
  values (seller, 'long_video', 'PROBE Watch Video', 'https://youtube.com/watch?v=dQw4w9WgXcQ', 'person')
  returning id into host_post;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_promo_id := public.upsert_promo_draft(
    null,
    null,
    '{"headline":"PROBE Healthy Diet","category":"PET SUPPLIES","ctaText":"Shop now","destinationUrl":"https://scrlpets.com/market?tab=supplies"}',
    null,
    'growth',
    'both'
  );

  select count(*) into n from public.unified_feed where id = v_promo_id;
  if n <> 0 then
    raise exception 'PROBE FAILED: draft promo leaked into unified_feed';
  end if;

  begin
    perform public.set_promo_campaign_status(v_promo_id, 'active');
    raise exception 'PROBE FAILED: client activated unpaid promo directly';
  exception when others then
    if sqlerrm <> 'invalid_promo_transition' then raise; end if;
  end;

  begin
    perform public.activate_paid_promo_campaign(v_promo_id, 'pi_forged', 2500);
    raise exception 'PROBE FAILED: authenticated role executed service-only activate_paid_promo_campaign';
  exception when insufficient_privilege then
    results := results || E'2a draft promo hidden from unified_feed and blocked from unpaid client activation\n';
  end;

  perform set_config('role', 'postgres', true);
  perform public.activate_paid_promo_campaign(v_promo_id, 'pi_probe_promo_1', 2500);

  select count(*) into n from public.unified_feed where id = v_promo_id;
  if n <> 1 then
    raise exception 'PROBE FAILED: active paid promo missing from unified_feed';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.record_promo_interaction(v_promo_id, 'impression', host_post);
  perform public.record_promo_interaction(v_promo_id, 'click', host_post);

  select impressions_count || '/' || clicks_count into got from public.promos where id = v_promo_id;
  if got <> '1/1' then
    raise exception 'PROBE FAILED: expected 1/1 promo counters, got %', got;
  end if;

  select count(*) into n
    from public.promo_events pe
   where pe.promo_id = v_promo_id and pe.host_creator_id = seller;
  if n <> 0 then
    raise exception 'PROBE FAILED: non-owner viewer read promo_events rows (%)', n;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  select count(*) into n
    from public.promo_events pe
   where pe.promo_id = v_promo_id and pe.host_creator_id = seller;
  if n <> 2 then
    raise exception 'PROBE FAILED: expected 2 creator-attributed promo_events, got %', n;
  end if;
  results := results || E'2b paid promo activated into unified_feed and recorded host_creator_id attribution\n';

  -- =========================================================================
  -- 3. Creator monetization settings, self-tip guard & 5% tip fee split
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform public.upsert_creator_monetization_settings(true, true, true, true, 'Partner disclosure #ad');

  begin
    perform public.create_creator_tip(seller, 500, 'Self tip', host_post, null);
    raise exception 'PROBE FAILED: creator tipped themselves';
  exception when others then
    if sqlerrm <> 'creator_tips_no_self' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  tip_id := public.create_creator_tip(seller, 1000, 'Great puppy training breakdown!', host_post, null);

  select platform_fee_cents || '/' || creator_net_cents into got
    from public.creator_tips where id = tip_id;
  if got <> '50/950' then
    raise exception 'PROBE FAILED: expected 50/950 tip split, got %', got;
  end if;

  perform set_config('role', 'postgres', true);
  perform public.record_creator_tip_payment(tip_id, 'pi_probe_tip_1', 1000);
  select status into got from public.creator_tips where id = tip_id;
  if got <> 'succeeded' then
    raise exception 'PROBE FAILED: expected succeeded tip status, got %', got;
  end if;
  results := results || E'3 creator tip split 5% fee cleanly, blocked self-tips, and settled via service role\n';

  -- =========================================================================
  -- 4. Subscription webhook activation under idx_subscriptions_one_active
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = true where key = 'subscriptions_enabled';
  delete from public.subscriptions where profile_id = seller and status = 'active';
  insert into public.subscriptions (profile_id, tier_key, status, stripe_subscription_id)
  values (seller, 'pro', 'active', 'sub_probe_old_1');

  sub_id := public.activate_paid_subscription(seller, 'pro', 'sub_probe_new_2', now() + interval '30 days');
  select count(*) into n from public.subscriptions where profile_id = seller and status = 'active';
  if n <> 1 then
    raise exception 'PROBE FAILED: expected exactly 1 active subscription, got %', n;
  end if;
  results := results || E'4 activate_paid_subscription replaced active plan cleanly under unique index\n';

  -- =========================================================================
  -- 5. Social connections secret column privilege guard
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  conn_id := public.upsert_social_connection(
    null, 'webhook', '@seller_hook', null, null, 'https://hooks.example.com/secret-token', true, true
  );

  select account_handle into got from public.social_connections where id = conn_id;
  if got <> '@seller_hook' then
    raise exception 'PROBE FAILED: owner could not read safe account_handle';
  end if;

  begin
    execute 'select access_token_secret from public.social_connections limit 1';
    raise exception 'PROBE FAILED: authenticated role read access_token_secret';
  exception when insufficient_privilege then
    results := results || E'5a authenticated role blocked from reading access_token_secret\n';
  end;

  begin
    execute 'select webhook_url from public.social_connections limit 1';
    raise exception 'PROBE FAILED: authenticated role read webhook_url';
  exception when insufficient_privilege then
    results := results || E'5b authenticated role blocked from reading webhook_url\n';
  end;

  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = false where key in ('payments_enabled', 'subscriptions_enabled');
  insert into probe_out (msg) select unnest(string_to_array(btrim(results, E'\n'), E'\n'));
end $probe$;

select msg from probe_out;
rollback;
