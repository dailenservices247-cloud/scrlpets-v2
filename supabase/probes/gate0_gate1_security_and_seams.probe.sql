-- Probes Option A Gate 0 / Gate 1 security hardening and Batch R1 seams:
-- 1. Promo pending_payment status transition + upsert_promo_draft destinationUrl validation
-- 2. Transport quote order-hijack refusal (non-party, non-awaiting_payment, unverified/self-dealing)
-- 3. profiles GPS/postal_code column SELECT revocation + search_profiles_public RPC
-- 4. listings "own insert listings" restrict_posting_to_managers enforcement
-- 5. syndication_logs client INSERT revocation
-- 6. tree_extended_creatures anon page_visible = false protection
-- 7. start_listing_inquiry & start_creature_inquiry block and suspension checks
-- 8. storage.buckets 'media' 50 MB size limit and safe MIME allowlist

begin;
create temp table probe_out (msg text) on commit drop;

do $probe$
declare
  seller      uuid := '00000000-0000-0000-0000-000000000011';
  buyer       uuid := '00000000-0000-0000-0000-000000000001';
  third_user  uuid;
  hauler      uuid;
  v_promo_id  uuid;
  v_svc_unver uuid;
  v_svc_haul  uuid;
  v_svc_self  uuid;
  v_ord       uuid;
  v_qid       uuid;
  v_brand     uuid;
  v_lst       uuid;
  v_hidden_c  uuid;
  v_child_c   uuid;
  n           integer;
  got         text;
  results     text := '';
begin
  perform set_config('role', 'postgres', true);
  select id into third_user
    from public.profiles
   where id not in (buyer, seller)
   order by created_at asc
   limit 1;
  select id into hauler
    from public.profiles
   where id not in (buyer, seller, third_user)
   order by created_at asc
   limit 1;

  if third_user is null or hauler is null then
    raise exception 'PROBE INVALID: expected at least 4 profiles in dev fixtures';
  end if;

  delete from public.account_suspensions where profile_id in (seller, buyer, third_user, hauler);
  delete from public.blocks where blocker_id in (seller, buyer, third_user) or blocked_id in (seller, buyer, third_user);

  -- =========================================================================
  -- 1. Promo draft -> pending_payment & destinationUrl validation
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_promo_id := public.upsert_promo_draft(
    null,
    null,
    '{"headline":"PROBE Safe Campaign","category":"SUPPLIES","ctaText":"Shop","destinationUrl":"/market?tab=supplies"}',
    null,
    'starter',
    'both'
  );

  perform public.set_promo_campaign_status(v_promo_id, 'pending_payment');
  select status into got from public.promos where id = v_promo_id;
  if got <> 'pending_payment' then
    raise exception 'PROBE FAILED: expected promo status pending_payment, got %', got;
  end if;

  begin
    perform public.upsert_promo_draft(
      null,
      null,
      '{"headline":"XSS","destinationUrl":"javascript:alert(1)"}',
      null,
      'starter',
      'feed'
    );
    raise exception 'PROBE FAILED: upsert_promo_draft accepted javascript: destinationUrl';
  exception when others then
    if sqlerrm <> 'invalid_destination_url' then raise; end if;
  end;

  begin
    perform public.upsert_promo_draft(
      null,
      null,
      '{"headline":"OpenRedirect","destinationUrl":"//evil.example/steal"}',
      null,
      'starter',
      'feed'
    );
    raise exception 'PROBE FAILED: upsert_promo_draft accepted // protocol-relative destinationUrl';
  exception when others then
    if sqlerrm <> 'invalid_destination_url' then raise; end if;
  end;
  results := results || E'1 promo pending_payment allowed and unsafe destinationUrl rejected\n';

  -- =========================================================================
  -- 2. Transport quote order-hijack guards (party, status, verified hauler)
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  delete from public.seller_programs where profile_id in (third_user, hauler) and program_type = 'transporter';
  delete from public.seller_payout_accounts where profile_id in (third_user, hauler);

  insert into public.seller_programs (profile_id, program_type, status, credential_number, issuing_authority)
  values (hauler, 'transporter', 'approved', 'APHIS-OPT-A-1', 'USDA APHIS');
  perform public.upsert_payout_account(hauler, 'acct_probe_opta_haul', true, true, true);
  perform public.upsert_payout_account(seller, 'acct_probe_opta_seller', true, true, true);

  insert into public.services (owner_id, name, category, price_cents, active)
  values (third_user, 'PROBE Unverified Van', 'transport', 20000, true)
  returning id into v_svc_unver;

  insert into public.services (owner_id, name, category, price_cents, active)
  values (hauler, 'PROBE Verified Hauler', 'transport', 25000, true)
  returning id into v_svc_haul;

  insert into public.services (owner_id, name, category, price_cents, active)
  values (seller, 'PROBE Seller Own Van', 'transport', 18000, true)
  returning id into v_svc_self;

  insert into public.listings (seller_id, title, price_cents, availability)
  values (seller, 'PROBE Crate Order Target', 30000, 'available')
  returning id into v_lst;

  insert into public.orders (buyer_id, seller_id, listing_id, amount_cents, status)
  values (buyer, seller, v_lst, 30000, 'awaiting_payment')
  returning id into v_ord;

  -- Non-party attacker tries to attach a quote to buyer/seller's order
  perform set_config('request.jwt.claims', json_build_object('sub', third_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.request_transport_quote(v_svc_haul, 'OH', 'MI', null, null, v_ord, null);
    raise exception 'PROBE FAILED: non-party attached transport quote to third-party order';
  exception when others then
    if sqlerrm <> 'not_order_party' then raise; end if;
  end;

  -- Legitimate buyer tries to book unverified transporter
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.request_transport_quote(v_svc_unver, 'OH', 'MI', null, null, v_ord, null);
    raise exception 'PROBE FAILED: unverified transporter accepted in request_transport_quote';
  exception when others then
    if sqlerrm <> 'transporter_not_verified' then raise; end if;
  end;

  -- Legitimate buyer tries to book seller (order party self-dealing)
  perform set_config('role', 'postgres', true);
  insert into public.seller_programs (profile_id, program_type, status, credential_number, issuing_authority)
  values (seller, 'transporter', 'approved', 'APHIS-OPT-A-SELF', 'USDA APHIS')
  on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.request_transport_quote(v_svc_self, 'OH', 'MI', null, null, v_ord, null);
    raise exception 'PROBE FAILED: order seller allowed as third-party transporter';
  exception when others then
    if sqlerrm <> 'cannot_quote_order_party' then raise; end if;
  end;

  -- Valid quote created while awaiting_payment, then order advances to funds_held before accept
  v_qid := public.request_transport_quote(v_svc_haul, 'OH', 'MI', null, null, v_ord, null);

  perform set_config('request.jwt.claims', json_build_object('sub', hauler, 'role', 'authenticated')::text, true);
  perform public.respond_transport_quote(v_qid, 26000, 'USDA climate van ready');

  perform set_config('role', 'postgres', true);
  update public.orders set status = 'funds_held' where id = v_ord;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.accept_transport_quote(v_qid);
    raise exception 'PROBE FAILED: accept_transport_quote overwrote already-funded order';
  exception when others then
    if sqlerrm <> 'order_not_awaiting_payment' then raise; end if;
  end;
  results := results || E'2 transport quote hijack, self-dealing, unverified hauler, and funded-order overwrite blocked\n';

  -- =========================================================================
  -- 3. profiles GPS / postal_code SELECT revoked + search_profiles_public works
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  if has_column_privilege('anon', 'public.profiles', 'latitude', 'SELECT')
     or has_column_privilege('anon', 'public.profiles', 'longitude', 'SELECT')
     or has_column_privilege('anon', 'public.profiles', 'postal_code', 'SELECT')
     or has_column_privilege('authenticated', 'public.profiles', 'latitude', 'SELECT')
     or has_column_privilege('authenticated', 'public.profiles', 'longitude', 'SELECT')
     or has_column_privilege('authenticated', 'public.profiles', 'postal_code', 'SELECT') then
    raise exception 'PROBE FAILED: profiles GPS or postal_code still SELECT-granted to client roles';
  end if;

  update public.profiles
     set city = 'Columbus', state_code = 'OH', postal_code = '43215', latitude = 39.9612, longitude = -82.9988
   where id = seller;

  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  select count(*) into n
    from public.search_profiles_public(null, 'OH', 'Columbus', '43215', 39.9612, -82.9988, 25, 20)
   where city = 'Columbus';
  if n < 1 then
    raise exception 'PROBE FAILED: search_profiles_public returned 0 rows for matching location';
  end if;
  results := results || E'3 profiles GPS/postal columns withheld from clients while search_profiles_public works\n';

  -- =========================================================================
  -- 4. Restricted brand listings block contributors while permitting managers
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.brands (owner_id, name, slug, brand_type, restrict_posting_to_managers)
  values (seller, 'PROBE Restricted Kennel', 'probe-restr-' || substr(md5(random()::text), 1, 8), 'kennel', true)
  returning id into v_brand;

  insert into public.brand_memberships (brand_id, profile_id, role)
  values (v_brand, seller, 'owner'),
         (v_brand, third_user, 'contributor')
  on conflict (brand_id, profile_id) do update set role = excluded.role;

  perform set_config('request.jwt.claims', json_build_object('sub', third_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.listings (seller_id, posting_as_type, brand_id, title, price_cents, availability)
    values (third_user, 'brand', v_brand, 'PROBE Unauthorized Brand Listing', 4500, 'available');
    raise exception 'PROBE FAILED: contributor inserted listing on restricted brand';
  exception when insufficient_privilege then
    null;
  when check_violation then
    null;
  when others then
    if sqlstate <> '42501' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', seller, 'role', 'authenticated')::text, true);
  insert into public.listings (seller_id, posting_as_type, brand_id, title, price_cents, availability)
  values (seller, 'brand', v_brand, 'PROBE Manager Brand Listing', 4500, 'available');
  results := results || E'4 listings INSERT honors restrict_posting_to_managers\n';

  -- =========================================================================
  -- 5. syndication_logs client INSERT revoked
  -- =========================================================================
  begin
    insert into public.syndication_logs (author_id, platform, status, detail)
    values (seller, 'webhook', 'sent', 'forged client log');
    raise exception 'PROBE FAILED: authenticated user inserted into syndication_logs';
  exception when insufficient_privilege then
    results := results || E'5 syndication_logs direct client INSERT blocked\n';
  end;

  -- =========================================================================
  -- 6. tree_extended_creatures hides page_visible = false from anon / strangers
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.creatures (owner_id, name, species, slug, page_visible, in_roster)
  values (third_user, 'PROBE Hidden Sire', 'dog', 'probe-hid-' || substr(md5(random()::text), 1, 8), false, false)
  returning id into v_hidden_c;

  insert into public.creatures (owner_id, name, species, slug, page_visible, in_roster)
  values (seller, 'PROBE Visible Offspring', 'dog', 'probe-kid-' || substr(md5(random()::text), 1, 8), true, true)
  returning id into v_child_c;

  insert into public.creature_lineage (creature_id, parent_id, parent_type)
  values (v_child_c, v_hidden_c, 'sire');

  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  select count(*) into n from public.tree_extended_creatures(seller, false) where id = v_hidden_c;
  if n <> 0 then
    raise exception 'PROBE FAILED: anon bypassed page_visible via only_visible = false';
  end if;
  results := results || E'6 tree_extended_creatures enforces page_visible for non-owners\n';

  -- =========================================================================
  -- 7. start_listing_inquiry & start_creature_inquiry enforce block + suspension
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  insert into public.blocks (blocker_id, blocked_id)
  values (seller, third_user)
  on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', third_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform * from public.start_listing_inquiry(v_lst);
    raise exception 'PROBE FAILED: blocked user started listing inquiry';
  exception when others then
    if sqlerrm <> 'blocked' then raise; end if;
  end;

  begin
    perform * from public.start_creature_inquiry(v_child_c);
    raise exception 'PROBE FAILED: blocked user started creature inquiry';
  exception when others then
    if sqlerrm <> 'blocked' then raise; end if;
  end;

  perform set_config('role', 'postgres', true);
  delete from public.blocks where blocker_id = seller and blocked_id = third_user;
  insert into public.account_suspensions (profile_id, actor_id, reason)
  values (third_user, seller, 'PROBE suspension check');

  perform set_config('request.jwt.claims', json_build_object('sub', third_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform * from public.start_listing_inquiry(v_lst);
    raise exception 'PROBE FAILED: suspended user started listing inquiry';
  exception when others then
    if sqlerrm <> 'account_suspended' then raise; end if;
  end;
  results := results || E'7 inquiry RPCs enforce block and suspension boundaries\n';

  -- =========================================================================
  -- 8. storage.buckets 'media' enforces 50 MB size limit and safe MIME list
  -- =========================================================================
  perform set_config('role', 'postgres', true);
  select count(*) into n
    from storage.buckets
   where id = 'media'
     and file_size_limit = 52428800
     and allowed_mime_types is not null
     and not ('image/svg+xml' = any(allowed_mime_types))
     and not ('text/html' = any(allowed_mime_types))
     and ('image/jpeg' = any(allowed_mime_types))
     and ('video/mp4' = any(allowed_mime_types))
     and ('audio/webm' = any(allowed_mime_types));
  if n <> 1 then
    raise exception 'PROBE FAILED: media bucket missing 50MB file_size_limit or safe allowed_mime_types';
  end if;
  results := results || E'8 storage media bucket enforces 50MB cap and excludes SVG/HTML MIME types\n';

  insert into probe_out (msg) select unnest(string_to_array(btrim(results, E'\n'), E'\n'));
end $probe$;

select msg from probe_out;
rollback;
