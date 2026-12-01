-- Probes Batch R3 & Security Gate 3 SQL contracts (rolled back):
-- 1. my_profile_location() returns owner postal_code while profiles(postal_code) SELECT stays revoked
-- 2. idx_listings_brand_external_sku_uniq enforces per-brand external_sku uniqueness without cross-brand collisions
-- 3. notification_preferences + push_tokens + preference-enforced notify() + DM/order/booking triggers
-- 4. Verified reviews linked to released orders & completed service bookings + points_on_review() non-null ref_id
-- 5. Per-litter buyer_applications waitlists (distinct litters open, same litter duplicate blocked)
-- 6. inbox_conversation_summaries() & feed_rows_paginated() SQL listing exclusion when hide_fixtures=true

begin;
create temp table probe_out (msg text) on commit drop;

do $probe$
declare
  seller    uuid := '00000000-0000-0000-0000-000000000011';
  buyer     uuid := '00000000-0000-0000-0000-000000000001';
  brand_a   uuid;
  brand_b   uuid;
  loc_row   record;
  v_lst     uuid;
  v_ord     uuid;
  v_svc     uuid;
  v_bk      uuid;
  v_conv    uuid;
  v_dam     uuid;
  v_lit1    uuid;
  v_lit2    uuid;
  v_app1    uuid;
  v_app2    uuid;
  v_rev     uuid;
  v_sum_cnt integer;
  v_feed_bad integer;
  v_cnt     integer;
  results   text := '';
begin
  perform set_config('role', 'postgres', true);
  update public.platform_flags set enabled = true where key = 'payments_enabled';
  delete from public.account_suspensions where profile_id in (seller, buyer);
  delete from public.blocks where (blocker_id = seller and blocked_id = buyer) or (blocker_id = buyer and blocked_id = seller);

  -- =========================================================================
  -- 1. my_profile_location() + profiles(postal_code) SELECT still revoked
  -- =========================================================================
  if has_column_privilege('authenticated', 'public.profiles', 'postal_code', 'SELECT') then
    raise exception 'PROBE FAILED: authenticated unexpectedly has SELECT on profiles.postal_code';
  end if;

  update public.profiles
     set city = 'Austin', state_code = 'TX', postal_code = '78701', latitude = 30.2672, longitude = -97.7431
   where id = seller;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select * into loc_row from public.my_profile_location();
  if loc_row.postal_code <> '78701' or loc_row.city <> 'Austin' then
    raise exception 'PROBE FAILED: my_profile_location() returned unexpected row (%)', loc_row;
  end if;
  results := results || E'1 my_profile_location returns owner postal_code safely\n';

  -- =========================================================================
  -- 2. Partial unique index on listings(brand_id, external_sku)
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.brands (owner_id, name, slug, brand_type) values (seller, 'Probe Brand A', 'probe-r3-brand-a-' || substr(gen_random_uuid()::text, 1, 6), 'kennel') returning id into brand_a;
  insert into public.brands (owner_id, name, slug, brand_type) values (buyer, 'Probe Brand B', 'probe-r3-brand-b-' || substr(gen_random_uuid()::text, 1, 6), 'kennel') returning id into brand_b;

  insert into public.listings (seller_id, brand_id, posting_as_type, title, price_cents, external_sku, availability)
  values (seller, brand_a, 'brand', 'SKU Item A1', 2500, 'PROBE-SKU-1', 'available');
  insert into public.listings (seller_id, brand_id, posting_as_type, title, price_cents, external_sku, availability)
  values (buyer, brand_b, 'brand', 'SKU Item B1', 2500, 'PROBE-SKU-1', 'available');

  begin
    insert into public.listings (seller_id, brand_id, posting_as_type, title, price_cents, external_sku, availability)
    values (seller, brand_a, 'brand', 'SKU Item A Dup', 2500, 'PROBE-SKU-1', 'available');
    raise exception 'PROBE FAILED: duplicate (brand_id, external_sku) was allowed on active listing';
  exception when unique_violation then
    null;
  end;
  results := results || E'2 per-brand external_sku uniqueness enforced\n';

  -- =========================================================================
  -- 3. notification_preferences, push_tokens & DM/order/booking triggers
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.notification_preferences (profile_id, messages, milestones, pack_activity, sounds)
  values (buyer, false, true, false, true)
  on conflict (profile_id) do update set messages = false, pack_activity = false;

  perform public.upsert_push_token('probe-apns-token-1', 'ios');

  perform set_config('role', 'postgres', true);
  select count(*) into v_cnt from public.push_tokens where profile_id = buyer and token = 'probe-apns-token-1' and platform = 'ios';
  if v_cnt <> 1 then
    raise exception 'PROBE FAILED: upsert_push_token did not persist row';
  end if;

  delete from public.notifications where recipient_id = buyer;
  perform public.notify(buyer, seller, 'follow', 'profile', seller);
  perform public.notify(buyer, seller, 'message', 'profile', seller);
  perform public.notify(buyer, seller, 'order_update', 'profile', seller);

  select count(*) into v_cnt from public.notifications where recipient_id = buyer;
  if v_cnt <> 1 then
    raise exception 'PROBE FAILED: expected only mandatory order_update to bypass muted prefs (got % rows)', v_cnt;
  end if;

  -- Unmute messages & test DM trigger + inbox_conversation_summaries()
  update public.notification_preferences set messages = true where profile_id = buyer;
  delete from public.notifications where recipient_id = buyer;

  insert into public.conversations (user_a, user_b, status, initiated_by)
  values (least(seller, buyer), greatest(seller, buyer), 'active', seller)
  on conflict (user_a, user_b) do update set status = 'active'
  returning id into v_conv;

  insert into public.messages (conversation_id, sender_id, body)
  values (v_conv, seller, 'Hello R3 probe message');

  select count(*) into v_cnt
    from public.notifications
   where recipient_id = buyer and kind = 'message' and target_kind = 'conversation' and target_id = v_conv;
  if v_cnt < 1 then
    raise exception 'PROBE FAILED: DM insert trigger did not create message notification';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into v_sum_cnt from public.inbox_conversation_summaries() where conversation_id = v_conv and last_body = 'Hello R3 probe message' and is_unread = true;
  if v_sum_cnt <> 1 then
    raise exception 'PROBE FAILED: inbox_conversation_summaries() did not return unread latest message';
  end if;
  results := results || E'3 notification_preferences, push_tokens, triggers & inbox summaries work\n';

  -- =========================================================================
  -- 4. Reviews linked to released orders & completed service bookings
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.listings (seller_id, title, price_cents, availability)
  values (seller, 'PROBE Order Review Item', 5000, 'available')
  returning id into v_lst;
  insert into public.orders (buyer_id, seller_id, listing_id, amount_cents, status)
  values (buyer, seller, v_lst, 5000, 'funds_held')
  returning id into v_ord;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.reviews (order_id, reviewer_id, subject_id, rating, body)
    values (v_ord, buyer, seller, 5, 'Too early');
    raise exception 'PROBE FAILED: allowed review insert on unreleased funds_held order';
  exception when insufficient_privilege then
    null;
  end;

  perform set_config('role', 'postgres', true);
  update public.orders set status = 'released' where id = v_ord;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.reviews (order_id, reviewer_id, subject_id, rating, title, body)
  values (v_ord, buyer, seller, 5, 'Great supplies', 'Arrived on time.')
  returning id into v_rev;

  perform set_config('role', 'postgres', true);
  select count(*) into v_cnt
    from public.point_ledger
   where ref_type = 'order' and ref_id = v_ord and reason in ('review_written', 'review_received');
  if v_cnt <> 2 then
    raise exception 'PROBE FAILED: points_on_review() did not award both sides with order ref_id (got %)', v_cnt;
  end if;

  insert into public.services (owner_id, category, name, city, area, price_cents, active)
  values (seller, 'grooming', 'PROBE Review Service', 'Austin', 'TX', 6000, true)
  returning id into v_svc;
  insert into public.service_bookings (service_id, buyer_id, provider_id, quoted_price_cents, scheduled_date, status)
  values (v_svc, buyer, seller, 6000, current_date + 7, 'completed')
  returning id into v_bk;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.reviews (service_booking_id, reviewer_id, subject_id, rating, body)
  values (v_bk, buyer, seller, 5, 'Prompt groomer.');
  results := results || E'4 order & service_booking reviews + points_on_review work\n';

  -- =========================================================================
  -- 5. Per-litter waitlist uniqueness on buyer_applications
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.creatures (owner_id, name, slug, species, in_roster)
  values (seller, 'Probe Dam R3', 'probe-dam-r3-' || substr(gen_random_uuid()::text, 1, 6), 'dog', true)
  returning id into v_dam;
  insert into public.litters (owner_id, dam_id, name, species)
  values (seller, v_dam, 'Probe Litter 1', 'dog') returning id into v_lit1;
  insert into public.litters (owner_id, dam_id, name, species)
  values (seller, v_dam, 'Probe Litter 2', 'dog') returning id into v_lit2;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into public.buyer_applications (buyer_id, seller_id, listing_id, litter_id, message, preferred_sex, intended_purpose)
  values (buyer, seller, null, v_lit1, 'Waitlist litter 1', 'female', 'companion')
  returning id into v_app1;
  insert into public.buyer_applications (buyer_id, seller_id, listing_id, litter_id, message, preferred_sex, intended_purpose)
  values (buyer, seller, null, v_lit2, 'Waitlist litter 2', 'any', 'working_sport')
  returning id into v_app2;

  begin
    insert into public.buyer_applications (buyer_id, seller_id, listing_id, litter_id, message)
    values (buyer, seller, null, v_lit1, 'Duplicate litter 1');
    raise exception 'PROBE FAILED: duplicate open waitlist for same litter_id was allowed';
  exception when unique_violation then
    null;
  end;
  results := results || E'5 per-litter waitlists & structured screening work\n';

  -- =========================================================================
  -- 6. feed_rows_paginated excludes kind='listing' when hide_fixtures=true
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  select count(*) into v_feed_bad
    from public.feed_rows_paginated(false, true, null, null, 25)
   where kind = 'listing';
  if v_feed_bad <> 0 then
    raise exception 'PROBE FAILED: feed_rows_paginated returned % listing rows with hide_fixtures=true', v_feed_bad;
  end if;
  results := results || E'6 feed_rows_paginated excludes listings cleanly\n';

  perform set_config('role', 'postgres', true);
  insert into probe_out(msg) values (results);
end
$probe$;

select msg from probe_out;
rollback;
