-- Batch R2 Commerce/Policy Seams & Security Gate 2 Hardening
-- Closes SEC-C05, SEC-C06, SEC-H02, SEC-H03, SEC-H09, SEC-M03 (rate limits), SEC-M05 (locks)
-- and G-P0-05, G-P0-06, G-P0-07, G-P1-01, G-P1-09.

-- ============================================================================
-- 1. Mandatory AAL2 Admin/Staff RBAC & Immutable Admin Audit Log (SEC-C05/C06/H09)
-- ============================================================================

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  action text not null,
  target_kind text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_log_created
  on public.admin_audit_log (created_at desc);
create index if not exists idx_admin_audit_log_target
  on public.admin_audit_log (target_id, created_at desc);

create or replace function public.enforce_admin_audit_log_immutable()
returns trigger
language plpgsql
as $fn$
begin
  raise exception 'audit_log_immutable';
end;
$fn$;

drop trigger if exists trg_admin_audit_log_immutable on public.admin_audit_log;
create trigger trg_admin_audit_log_immutable
  before update or delete on public.admin_audit_log
  for each row execute function public.enforce_admin_audit_log_immutable();

alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from anon, authenticated, public;
grant select on table public.admin_audit_log to authenticated;
grant all on table public.admin_audit_log to service_role;

alter table public.platform_roles
  drop constraint if exists platform_roles_role_check;
alter table public.platform_roles
  add constraint platform_roles_role_check check (
    role = any (array[
      'admin',
      'moderator',
      'super_admin',
      'finance_adjudicator',
      'verification_reviewer',
      'support_agent',
      'content_editor'
    ])
  );

create or replace function public.has_platform_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
     and exists (
       select 1
         from public.platform_roles pr
        where pr.profile_id = auth.uid()
          and pr.role = any(allowed_roles)
     );
$fn$;

revoke execute on function public.has_platform_role(text[]) from anon, public;
grant execute on function public.has_platform_role(text[]) to authenticated, service_role;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['admin', 'super_admin']);
$fn$;

revoke execute on function public.is_platform_admin() from anon, public;
grant execute on function public.is_platform_admin() to authenticated, service_role;

create or replace function public.is_platform_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['moderator']);
$fn$;

revoke execute on function public.is_platform_moderator() from anon, public;
grant execute on function public.is_platform_moderator() to authenticated, service_role;

create or replace function public.can_moderate_platform()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['admin', 'super_admin', 'moderator']);
$fn$;

revoke execute on function public.can_moderate_platform() from anon, public;
grant execute on function public.can_moderate_platform() to authenticated, service_role;

create or replace function public.can_handle_support()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['admin', 'super_admin', 'moderator', 'support_agent']);
$fn$;

revoke execute on function public.can_handle_support() from anon, public;
grant execute on function public.can_handle_support() to authenticated, service_role;

create or replace function public.can_review_verifications()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['admin', 'super_admin', 'verification_reviewer']);
$fn$;

revoke execute on function public.can_review_verifications() from anon, public;
grant execute on function public.can_review_verifications() to authenticated, service_role;

create or replace function public.can_adjudicate_finance()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.has_platform_role(array['admin', 'super_admin', 'finance_adjudicator']);
$fn$;

revoke execute on function public.can_adjudicate_finance() from anon, public;
grant execute on function public.can_adjudicate_finance() to authenticated, service_role;

drop policy if exists "admins read admin audit log" on public.admin_audit_log;
create policy "admins read admin audit log" on public.admin_audit_log
  for select to authenticated
  using (public.is_platform_admin());

create or replace function public.write_admin_audit_log(
  actor_profile uuid,
  action_name text,
  t_kind text default null,
  t_id text default null,
  extra jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  resolved_role text;
begin
  if actor_profile is not null then
    select pr.role into resolved_role
      from public.platform_roles pr
     where pr.profile_id = actor_profile
     order by case pr.role
       when 'super_admin' then 1
       when 'admin' then 2
       when 'finance_adjudicator' then 3
       when 'verification_reviewer' then 4
       when 'moderator' then 5
       when 'support_agent' then 6
       else 7
     end asc
     limit 1;
  end if;

  insert into public.admin_audit_log (actor_id, actor_role, action, target_kind, target_id, details)
  values (actor_profile, resolved_role, action_name, t_kind, t_id, coalesce(extra, '{}'::jsonb));
end;
$fn$;

revoke all on function public.write_admin_audit_log(uuid, text, text, text, jsonb) from anon, authenticated, public;

create or replace function public.manage_platform_role(
  target_profile uuid,
  role_name text,
  grant_role boolean,
  reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'admin_required';
  end if;
  if role_name not in (
    'admin', 'moderator', 'super_admin', 'finance_adjudicator',
    'verification_reviewer', 'support_agent', 'content_editor'
  ) then
    raise exception 'invalid_role';
  end if;
  if not grant_role and target_profile = uid and role_name in ('admin', 'super_admin') then
    raise exception 'cannot_revoke_own_admin';
  end if;

  if grant_role then
    insert into public.platform_roles (profile_id, role)
    values (target_profile, role_name)
    on conflict (profile_id, role) do nothing;
  else
    delete from public.platform_roles
     where profile_id = target_profile
       and role = role_name;
  end if;

  perform public.write_admin_audit_log(
    uid,
    case when grant_role then 'role_granted' else 'role_revoked' end,
    'profile',
    target_profile::text,
    jsonb_build_object('role', role_name, 'reason', clean_reason)
  );
end;
$fn$;

revoke execute on function public.manage_platform_role(uuid, text, boolean, text) from anon, public;
grant execute on function public.manage_platform_role(uuid, text, boolean, text) to authenticated;

-- Scoped Moderator / Support / Verification RLS & RPCs -------------------------
drop policy if exists "admins read all reports" on public.content_reports;
create policy "admins read all reports" on public.content_reports
  for select to authenticated
  using (public.can_moderate_platform());

drop policy if exists "admins read moderation actions" on public.moderation_actions;
create policy "admins read moderation actions" on public.moderation_actions
  for select to authenticated
  using (public.can_moderate_platform());

drop policy if exists "read own suspension or admin" on public.account_suspensions;
create policy "read own suspension or admin" on public.account_suspensions
  for select to authenticated
  using (
    profile_id = (select auth.uid())
    or public.can_moderate_platform()
  );

create or replace function public.resolve_report(
  target_report uuid, decision text, notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  r record;
  subject uuid;
begin
  if not public.can_moderate_platform() then raise exception 'admin_required'; end if;
  if decision not in ('dismissed', 'content_hidden', 'account_suspended') then
    raise exception 'invalid_decision';
  end if;
  select * into r from public.content_reports where id = target_report;
  if r is null then raise exception 'not_found'; end if;

  if decision = 'content_hidden' then
    if r.target_kind = 'post' then
      update public.posts set deleted_at = now() where id = r.target_id and deleted_at is null;
    elsif r.target_kind = 'listing' then
      update public.listings set deleted_at = now() where id = r.target_id and deleted_at is null;
    elsif r.target_kind = 'comment' then
      update public.comments set body = '', deleted_at = now()
       where id = r.target_id and deleted_at is null;
    end if;
  elsif decision = 'account_suspended' then
    subject := case r.target_kind
      when 'profile' then r.target_id
      when 'post' then (select author_id from public.posts where id = r.target_id)
      when 'listing' then (select seller_id from public.listings where id = r.target_id)
      when 'comment' then (select author_id from public.comments where id = r.target_id)
    end;
    if subject is not null then
      if subject = uid then
        raise exception 'cannot_suspend_self';
      end if;
      if exists (
        select 1 from public.platform_roles pr
         where pr.profile_id = subject
           and pr.role in ('admin', 'super_admin')
      ) and not public.is_platform_admin() then
        raise exception 'cannot_suspend_admin';
      end if;
      insert into public.account_suspensions (profile_id, actor_id, reason)
      values (subject, uid, notes)
      on conflict (profile_id) do nothing;
    end if;
  end if;

  update public.content_reports
     set status = 'resolved', resolved_by = uid, resolved_at = now(), resolution = decision
   where id = target_report;

  insert into public.moderation_actions (report_id, actor_id, action, target_kind, target_id, notes)
  values (target_report, uid, decision, r.target_kind, r.target_id, notes);

  perform public.write_admin_audit_log(
    uid,
    'report_' || decision,
    r.target_kind,
    r.target_id::text,
    jsonb_build_object('report_id', target_report, 'notes', nullif(btrim(coalesce(notes, '')), ''))
  );
end;
$fn$;

revoke execute on function public.resolve_report(uuid, text, text) from anon, public;
grant execute on function public.resolve_report(uuid, text, text) to authenticated;

create or replace function public.suspend_account(
  target_profile uuid,
  reason text default null,
  duration_days integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
begin
  if not public.can_moderate_platform() then
    raise exception 'admin_required';
  end if;
  if target_profile = uid then
    raise exception 'cannot_suspend_self';
  end if;
  if exists (
    select 1 from public.platform_roles pr
     where pr.profile_id = target_profile
       and pr.role in ('admin', 'super_admin')
  ) and not public.is_platform_admin() then
    raise exception 'cannot_suspend_admin';
  end if;
  if clean_reason is null or length(clean_reason) < 4 then
    raise exception 'reason_required';
  end if;
  if exists (select 1 from public.account_suspensions where profile_id = target_profile) then
    raise exception 'already_suspended';
  end if;

  insert into public.account_suspensions (profile_id, actor_id, reason)
  values (target_profile, uid, clean_reason);

  insert into public.moderation_actions (actor_id, action, target_kind, target_id, notes)
  values (uid, 'account_suspended', 'profile', target_profile, clean_reason);

  perform public.write_admin_audit_log(
    uid,
    'account_suspended',
    'profile',
    target_profile::text,
    jsonb_build_object('reason', clean_reason, 'duration_days', duration_days)
  );
end;
$fn$;

revoke execute on function public.suspend_account(uuid, text, integer) from anon, public;
grant execute on function public.suspend_account(uuid, text, integer) to authenticated;

create or replace function public.reactivate_account(target_profile uuid, reason text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
begin
  if not public.can_moderate_platform() then
    raise exception 'admin_required';
  end if;
  if length(btrim(coalesce(reason, ''))) < 4 then
    raise exception 'reason_required';
  end if;

  delete from public.account_suspensions where profile_id = target_profile;
  if not found then
    raise exception 'not_suspended';
  end if;

  insert into public.moderation_actions (actor_id, action, target_kind, target_id, notes)
  values (uid, 'account_unsuspended', 'profile', target_profile, btrim(reason));

  perform public.write_admin_audit_log(
    uid,
    'account_unsuspended',
    'profile',
    target_profile::text,
    jsonb_build_object('reason', btrim(reason))
  );
end;
$fn$;

revoke execute on function public.reactivate_account(uuid, text) from anon, public;
grant execute on function public.reactivate_account(uuid, text) to authenticated;

drop policy if exists "own read tickets" on public.support_tickets;
create policy "own read tickets" on public.support_tickets
  for select to authenticated
  using (profile_id = (select auth.uid()) or public.can_handle_support());

create or replace function public.update_support_ticket(
  target_ticket uuid, new_status text, note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
begin
  if not public.can_handle_support() then raise exception 'admin_required'; end if;
  if new_status not in ('open', 'in_progress', 'resolved') then
    raise exception 'bad_status';
  end if;
  update public.support_tickets
     set status = new_status,
         admin_notes = case
           when note is null then admin_notes
           else coalesce(admin_notes || chr(10), '') || note
         end,
         resolved_at = case when new_status = 'resolved' then now() else resolved_at end
   where id = target_ticket;
  if not found then raise exception 'not_found'; end if;

  perform public.write_admin_audit_log(
    uid,
    'support_ticket_updated',
    'support_ticket',
    target_ticket::text,
    jsonb_build_object('status', new_status)
  );
end;
$fn$;

create or replace function public.admin_ticket_notes(target_ticket uuid)
returns text
language sql
stable
security definer
set search_path = public
as $fn$
  select case
    when public.can_handle_support()
      then (select t.admin_notes from public.support_tickets t where t.id = target_ticket)
    else null
  end;
$fn$;

create or replace function public.admin_ticket_notes_bulk(target_tickets uuid[])
returns table (ticket_id uuid, notes text)
language sql
stable
security definer
set search_path = public
as $fn$
  select t.id, t.admin_notes
    from public.support_tickets t
   where public.can_handle_support()
     and t.id = any(coalesce(target_tickets, '{}'::uuid[]));
$fn$;

drop policy if exists "admin reads seller programs" on public.seller_programs;
drop policy if exists "own or admin reads seller programs" on public.seller_programs;
create policy "own or admin reads seller programs" on public.seller_programs
  for select to authenticated
  using (profile_id = (select auth.uid()) or public.can_review_verifications());

drop policy if exists "admins read verification events" on public.verification_events;
create policy "admins read verification events" on public.verification_events
  for select to authenticated
  using (public.can_review_verifications());

create or replace function public.review_seller_program(
  target_program uuid,
  decision text,
  notes text default null,
  reason_code text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  owner_profile uuid;
begin
  if not public.can_review_verifications() then raise exception 'admin_required'; end if;
  if decision not in ('approved', 'rejected') then raise exception 'invalid_decision'; end if;
  if decision = 'rejected' and coalesce(reason_code, '') = '' then
    raise exception 'reason_required';
  end if;

  update public.seller_programs
     set status = decision,
         reviewed_by = uid,
         reviewed_at = now(),
         review_notes = notes,
         rejection_reason = case when decision = 'rejected' then reason_code else null end
   where id = target_program
  returning profile_id into owner_profile;

  if owner_profile is null then raise exception 'not_found'; end if;

  insert into public.verification_events (subject_kind, subject_id, actor_id, action, detail)
  values ('program', target_program, uid, decision, notes);

  perform public.write_admin_audit_log(
    uid,
    'seller_program_' || decision,
    'seller_program',
    target_program::text,
    jsonb_build_object('profile_id', owner_profile, 'reason_code', reason_code)
  );
end;
$fn$;

revoke execute on function public.review_seller_program(uuid, text, text, text) from anon, public;
grant execute on function public.review_seller_program(uuid, text, text, text) to authenticated;

drop policy if exists "members read published guides and admins read drafts" on public.guides;
create policy "members read published guides and admins read drafts" on public.guides
  for select to authenticated
  using (
    published_at is not null
    or public.has_platform_role(array['admin', 'super_admin', 'content_editor'])
  );

create or replace function public.upsert_guide(
  guide_slug text,
  guide_title text,
  guide_summary text,
  guide_body text,
  guide_audience text,
  publish boolean default false,
  guide_category text default null,
  guide_species text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  gid uuid;
begin
  if not public.has_platform_role(array['admin', 'super_admin', 'content_editor']) then
    raise exception 'admin_required';
  end if;
  insert into public.guides (slug, title, summary, body, audience, published_at, category, species)
  values (
    guide_slug, guide_title, guide_summary, guide_body, guide_audience,
    case when publish then now() else null end,
    nullif(btrim(coalesce(guide_category, '')), ''),
    nullif(btrim(coalesce(guide_species, '')), '')
  )
  on conflict (slug) do update
    set title = excluded.title,
        summary = excluded.summary,
        body = excluded.body,
        audience = excluded.audience,
        updated_at = now(),
        category = excluded.category,
        species = excluded.species,
        published_at = case when publish then coalesce(public.guides.published_at, now()) else null end
  returning id into gid;

  perform public.write_admin_audit_log(
    uid,
    'guide_upserted',
    'guide',
    gid::text,
    jsonb_build_object('slug', guide_slug, 'published', publish)
  );
  return gid;
end;
$fn$;

-- Settlement Approvals (Dual-Control >= $500) & Anti-Self-Dealing ---------------
create table if not exists public.order_settlement_approvals (
  order_id uuid primary key references public.orders(id) on delete cascade,
  proposed_by uuid not null references public.profiles(id) on delete cascade,
  branch text not null,
  note text,
  remedy integer,
  created_at timestamptz not null default now()
);

alter table public.order_settlement_approvals enable row level security;
revoke all on table public.order_settlement_approvals from anon, authenticated, public;
grant select on table public.order_settlement_approvals to authenticated;
grant all on table public.order_settlement_approvals to service_role;

drop policy if exists "adjudicators read settlement approvals" on public.order_settlement_approvals;
create policy "adjudicators read settlement approvals" on public.order_settlement_approvals
  for select to authenticated
  using (public.can_adjudicate_finance());

create or replace function public.propose_order_settlement(
  target_order uuid,
  branch text,
  note text default null,
  remedy integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  o record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.can_adjudicate_finance() then raise exception 'not_permitted'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if branch not in (
    'refusal_no_cause', 'no_show_buyer', 'no_show_seller', 'wrong_animal',
    'guarantee_vet_costs', 'guarantee_replacement', 'guarantee_refund_on_return',
    'guarantee_not_covered', 'guarantee_ambiguous', 'seller_refund'
  ) then
    raise exception 'unknown_branch';
  end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if o.status in ('released', 'refunded', 'cancelled') then raise exception 'already_settled'; end if;
  if uid in (o.buyer_id, o.seller_id) then
    raise exception 'admin_self_dealing_forbidden';
  end if;

  insert into public.order_settlement_approvals (order_id, proposed_by, branch, note, remedy)
  values (target_order, uid, branch, note, remedy)
  on conflict (order_id) do update
    set proposed_by = excluded.proposed_by,
        branch = excluded.branch,
        note = excluded.note,
        remedy = excluded.remedy,
        created_at = now();

  perform public.write_admin_audit_log(
    uid,
    'settlement_proposed',
    'order',
    target_order::text,
    jsonb_build_object('branch', branch, 'remedy', remedy)
  );
end;
$fn$;

revoke execute on function public.propose_order_settlement(uuid, text, text, integer) from anon, public;
grant execute on function public.propose_order_settlement(uuid, text, text, integer) to authenticated;

create or replace function public.settle_order(
  target_order uuid, branch text, note text default null, remedy integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  o record;
  proposal record;
  proposed_by_id uuid := null;
  adjudicator_count integer;
  total_dispute_cents integer;
  base integer;
  price integer;
  dep integer;
  trans integer;
  keep_b integer;
  keep_s integer;
  final_status text;
  is_seller_refund boolean := false;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if o.status in ('released', 'refunded', 'cancelled') then raise exception 'already_settled'; end if;

  if branch = 'seller_refund' and uid = o.seller_id then
    is_seller_refund := true;
  elsif not public.can_adjudicate_finance() then
    raise exception 'not_permitted';
  end if;

  if not is_seller_refund then
    if uid in (o.buyer_id, o.seller_id) then
      raise exception 'admin_self_dealing_forbidden';
    end if;

    total_dispute_cents := coalesce(o.amount_cents, 0) + coalesce(o.transport_cents, 0) + coalesce(o.shipping_cents, 0);
    if total_dispute_cents >= 50000 then
      select count(distinct pr.profile_id) into adjudicator_count
        from public.platform_roles pr
       where pr.role in ('admin', 'super_admin', 'finance_adjudicator');

      if adjudicator_count >= 2 then
        select * into proposal
          from public.order_settlement_approvals
         where order_id = target_order
         for update;

        if not found then
          raise exception 'dual_control_second_admin_required';
        end if;
        if proposal.proposed_by = uid
           or proposal.branch <> branch
           or proposal.remedy is distinct from remedy then
          raise exception 'dual_control_second_admin_required';
        end if;
        proposed_by_id := proposal.proposed_by;
        delete from public.order_settlement_approvals where order_id = target_order;
      end if;
    end if;
  end if;

  if branch = 'guarantee_refund_on_return' and o.animal_returned_at is null then
    raise exception 'animal_not_returned';
  end if;

  base := o.amount_cents - o.deposit_cents;

  case branch
    when 'refusal_no_cause'           then price := base; dep := 0;               trans := 0;
    when 'no_show_buyer'              then price := base; dep := 0;               trans := 0;
    when 'no_show_seller'             then price := base; dep := o.deposit_cents; trans := o.transport_cents;
    when 'wrong_animal'               then price := base; dep := o.deposit_cents; trans := o.transport_cents;
    when 'guarantee_refund_on_return' then price := base; dep := o.deposit_cents; trans := 0;
    when 'guarantee_ambiguous'        then price := base; dep := o.deposit_cents; trans := 0;
    when 'guarantee_vet_costs'        then price := least(coalesce(remedy, 0), o.amount_cents);
                                           dep := 0; trans := 0;
    when 'guarantee_replacement'      then price := 0; dep := 0; trans := 0;
    when 'guarantee_not_covered'      then price := 0; dep := 0; trans := 0;
    when 'seller_refund'              then price := base; dep := o.deposit_cents; trans := o.transport_cents;
    else raise exception 'unknown_branch';
  end case;

  if o.picked_up_at is null then
    trans := o.transport_cents;
  elsif branch not in ('no_show_seller') then
    trans := 0;
  end if;

  if branch = 'guarantee_not_covered' or branch = 'guarantee_replacement' then
    keep_b := o.buyer_fee_cents - o.buyer_fee_credit_cents;
    keep_s := o.seller_fee_cents - o.seller_fee_credit_cents;
  elsif branch in ('refusal_no_cause', 'no_show_buyer') then
    keep_b := 0;
    keep_s := round(o.deposit_cents * o.seller_fee_bps / 10000.0)::integer;
  elsif branch = 'guarantee_vet_costs' then
    keep_b := o.buyer_fee_cents - o.buyer_fee_credit_cents;
    keep_s := o.seller_fee_cents - o.seller_fee_credit_cents;
  else
    keep_b := 0;
    keep_s := 0;
  end if;

  final_status := case when price + dep + trans > 0 then 'refunded' else 'released' end;

  update public.orders set
    status = final_status,
    settlement_branch = branch,
    refund_price_cents = price,
    refund_deposit_cents = dep,
    refund_transport_cents = trans,
    settled_buyer_fee_cents = keep_b,
    settled_seller_fee_cents = keep_s,
    remedy_cents = case when branch = 'guarantee_vet_costs' then price else null end,
    updated_at = now()
  where id = target_order;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (
    target_order,
    uid,
    o.status,
    final_status,
    coalesce(note, '') || ' [' || branch || ' price=' || price ||
    ' deposit=' || dep || ' transport=' || trans ||
    ' keptBuyerFee=' || keep_b || ' keptSellerFee=' || keep_s || ']'
  );

  if not is_seller_refund then
    perform public.write_admin_audit_log(
      uid,
      'order_settled',
      'order',
      target_order::text,
      jsonb_build_object(
        'branch', branch,
        'final_status', final_status,
        'proposed_by', proposed_by_id
      )
    );
  end if;
end;
$fn$;

revoke execute on function public.settle_order(uuid, text, text, integer) from anon, public;
grant execute on function public.settle_order(uuid, text, text, integer) to authenticated;

create or replace function public.admin_dispute_queue()
returns table (
  order_id uuid,
  buyer_username text,
  seller_username text,
  title_snapshot text,
  fulfilment text,
  status text,
  amount_cents integer,
  deposit_cents integer,
  transport_cents integer,
  buyer_fee_cents integer,
  seller_fee_cents integer,
  picked_up_at timestamptz,
  handover_at timestamptz,
  delivered_at timestamptz,
  animal_returned_at timestamptz,
  carrier text,
  tracking_number text,
  inspection_ends_at timestamptz,
  anchor_verified boolean,
  guarantee_branch text,
  guarantee_headline text,
  dispute_reason text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $fn$
  select
    o.id,
    b.username,
    s.username,
    o.title_snapshot,
    o.fulfilment,
    o.status,
    o.amount_cents,
    o.deposit_cents,
    o.transport_cents,
    o.buyer_fee_cents,
    o.seller_fee_cents,
    o.picked_up_at,
    o.handover_at,
    o.delivered_at,
    o.animal_returned_at,
    o.carrier,
    o.tracking_number,
    o.inspection_ends_at,
    exists (
      select 1 from public.order_events e
       where e.order_id = o.id
         and (e.note like '%anchor verified%' or e.note like '%code and anchor%')
    ),
    public.listing_guarantee_branch(o.listing_id),
    (select g.headline from public.listing_guarantee_text(o.listing_id) g),
    (select e.note from public.order_events e
      where e.order_id = o.id and e.to_status = 'disputed'
      order by e.created_at desc limit 1),
    o.created_at
  from public.orders o
  left join public.profiles b on b.id = o.buyer_id
  left join public.profiles s on s.id = o.seller_id
  where public.can_adjudicate_finance()
    and o.status = 'disputed'
  order by o.created_at asc;
$fn$;

create or replace function public.admin_order_events(target_order uuid)
returns table (created_at timestamptz, from_status text, to_status text, note text, actor text)
language sql
stable
security definer
set search_path = public
as $fn$
  select e.created_at, e.from_status, e.to_status, e.note, p.username
    from public.order_events e
    left join public.profiles p on p.id = e.actor_id
   where public.can_adjudicate_finance()
     and e.order_id = target_order
   order by e.created_at asc;
$fn$;

drop function if exists public.confirm_shipment_delivered(uuid);
create or replace function public.confirm_shipment_delivered(
  target_order uuid,
  actor_profile uuid default null,
  delivery_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  o record;
  clean_note text := coalesce(nullif(btrim(coalesce(delivery_note, '')), ''), 'carrier confirmed delivery');
begin
  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if o.fulfilment <> 'shipped' then raise exception 'not_a_shipped_order'; end if;
  if o.status <> 'dispatched' then raise exception 'not_dispatched'; end if;

  update public.orders set
    status = 'inspection',
    delivered_at = now(),
    handover_at = now(),
    inspection_ends_at = now() + make_interval(hours => o.inspection_hours),
    updated_at = now()
  where id = target_order;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (target_order, actor_profile, o.status, 'inspection', clean_note);

  if actor_profile is not null then
    perform public.write_admin_audit_log(
      actor_profile,
      'manual_shipment_delivery_confirmed',
      'order',
      target_order::text,
      jsonb_build_object('note', clean_note)
    );
  end if;
end;
$fn$;

revoke all on function public.confirm_shipment_delivered(uuid, uuid, text) from anon, authenticated, public;
grant execute on function public.confirm_shipment_delivered(uuid, uuid, text) to service_role;


-- ============================================================================
-- 2. Lockout RPCs: service_role only (SEC-H02)
-- ============================================================================

revoke all on function public.record_login_failure(text) from public, anon, authenticated;
grant execute on function public.record_login_failure(text) to service_role;

revoke all on function public.is_locked_out(text) from public, anon, authenticated;
grant execute on function public.is_locked_out(text) to service_role;

revoke all on function public.clear_login_failures(text) from public, anon, authenticated;
grant execute on function public.clear_login_failures(text) to service_role;


-- ============================================================================
-- 3. Service Bookings Server Pricing, 'service' Fulfilment & Order Sync (SEC-H03 / G-P0-05)
-- ============================================================================

drop policy if exists "buyer inserts requested service booking" on public.service_bookings;
revoke insert, update, delete on table public.service_bookings from anon, authenticated;

create or replace function public.request_service_booking(
  target_service uuid,
  selected_tier text default null,
  scheduled_for date default current_date,
  preferred_window text default null,
  subject_name text default null,
  metadata jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  s record;
  tier_clean text := nullif(btrim(coalesce(selected_tier, '')), '');
  tier_elem jsonb;
  matched_price integer := null;
  computed_price integer := null;
  computed_deposit integer := 0;
  bid uuid;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if scheduled_for is null then raise exception 'date_required'; end if;

  select * into s
    from public.services
   where id = target_service
     and active = true
     and booking_enabled = true;

  if s is null then raise exception 'service_unavailable'; end if;
  if s.owner_id = uid then raise exception 'self_booking'; end if;
  if public.is_blocked_between(uid, s.owner_id) then raise exception 'blocked'; end if;

  if tier_clean is not null then
    for tier_elem in
      select value
        from jsonb_array_elements(coalesce(s.service_tier_rates, '[]'::jsonb))
    loop
      if btrim(coalesce(tier_elem ->> 'name', '')) = tier_clean then
        if (tier_elem ->> 'priceCents') is not null then
          matched_price := (tier_elem ->> 'priceCents')::integer;
        end if;
        exit;
      end if;
    end loop;

    if matched_price is null then
      raise exception 'invalid_service_tier';
    end if;
    computed_price := matched_price;
  else
    computed_price := s.price_cents;
  end if;

  if computed_price is not null and computed_price < 0 then
    raise exception 'invalid_price';
  end if;

  if coalesce(s.deposit_required, false) and coalesce(s.deposit_amount_cents, 0) > 0 then
    if computed_price is not null then
      computed_deposit := least(s.deposit_amount_cents, computed_price);
    else
      computed_deposit := s.deposit_amount_cents;
    end if;
  end if;

  insert into public.service_bookings (
    service_id, provider_id, buyer_id, tier_name,
    quoted_price_cents, deposit_cents, scheduled_date, time_window,
    creature_name, intake_metadata, status
  )
  values (
    s.id, s.owner_id, uid, tier_clean,
    computed_price, computed_deposit, scheduled_for,
    nullif(btrim(coalesce(preferred_window, '')), ''),
    nullif(btrim(coalesce(subject_name, '')), ''),
    coalesce(metadata, '{}'::jsonb),
    'requested'
  )
  returning id into bid;

  return bid;
end;
$fn$;

revoke execute on function public.request_service_booking(uuid, text, date, text, text, jsonb) from anon, public;
grant execute on function public.request_service_booking(uuid, text, date, text, text, jsonb) to authenticated;

alter table public.orders drop constraint if exists orders_fulfilment_check;
alter table public.orders add constraint orders_fulfilment_check
  check (fulfilment = any (array['in_person', 'transported', 'shipped', 'service']));

create or replace function public.create_service_booking_order(target_booking uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  b record;
  s record;
  price integer;
  dep integer;
  b_bps integer;
  s_bps integer;
  b_fee integer;
  s_fee integer;
  oid uuid;
  title_text text;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  select * into b
    from public.service_bookings
   where id = target_booking
     for update;

  if b is null then raise exception 'not_found'; end if;
  if uid is distinct from b.buyer_id then raise exception 'not_the_buyer'; end if;

  if b.order_id is not null then
    return b.order_id;
  end if;

  if b.status <> 'accepted' then
    raise exception 'booking_not_accepted';
  end if;

  if not public.can_receive_payouts(b.provider_id) then
    raise exception 'seller_cannot_receive_payouts';
  end if;

  select * into s from public.services where id = b.service_id;
  if s is null then raise exception 'service_not_found'; end if;

  price := coalesce(b.quoted_price_cents, s.price_cents);
  if price is null or price <= 0 then
    raise exception 'booking_not_priced';
  end if;

  dep := least(greatest(coalesce(b.deposit_cents, 0), 0), price);
  b_bps := public.buyer_fee_bps();
  s_bps := public.seller_fee_bps_for(b.provider_id);
  b_fee := least(round(price * b_bps / 10000.0)::integer, public.buyer_fee_cap_cents());
  s_fee := round(price * s_bps / 10000.0)::integer;

  title_text := left(
    s.name || coalesce(' · ' || nullif(btrim(coalesce(b.tier_name, '')), ''), ''),
    160
  );

  insert into public.orders (
    buyer_id, seller_id, listing_id, title_snapshot,
    amount_cents, shipping_cents, deposit_cents, currency,
    buyer_fee_bps, seller_fee_bps, buyer_fee_cents, seller_fee_cents,
    inspection_hours, fulfilment, status
  )
  values (
    uid, b.provider_id, null, title_text,
    price, 0, dep, coalesce(s.currency, 'usd'),
    b_bps, s_bps, b_fee, s_fee,
    24, 'service', 'awaiting_payment'
  )
  returning id into oid;

  update public.service_bookings
     set order_id = oid,
         updated_at = now()
   where id = target_booking;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (oid, uid, null, 'awaiting_payment', 'service booking order created');

  return oid;
end;
$fn$;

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
  o record;
  next_quote integer;
  next_meta jsonb;
begin
  if uid is null and role_name <> 'service_role' then
    raise exception 'auth_required';
  end if;
  if role_name <> 'service_role' and public.is_suspended(uid) then
    raise exception 'account_suspended';
  end if;

  select * into b from public.service_bookings where id = target_booking for update;
  if b is null then raise exception 'not_found'; end if;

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
    if role_name <> 'service_role' and uid <> b.provider_id then raise exception 'not_the_provider'; end if;
    if quoted_cents is not null then
      if quoted_cents < 0 then raise exception 'invalid_quote'; end if;
      next_quote := quoted_cents;
    end if;
  elsif b.status = 'requested' and new_status = 'declined' then
    if role_name <> 'service_role' and uid <> b.provider_id then raise exception 'not_the_provider'; end if;
  elsif b.status = 'accepted' and new_status = 'funds_held' then
    if role_name <> 'service_role' then raise exception 'payment_capture_required'; end if;
  elsif b.status in ('accepted', 'funds_held') and new_status = 'completed' then
    if role_name <> 'service_role' and uid <> b.provider_id then raise exception 'not_the_provider'; end if;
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

  if b.order_id is not null then
    select * into o from public.orders where id = b.order_id for update;
    if found then
      if new_status = 'completed' and o.status = 'funds_held' then
        update public.orders
           set status = 'inspection',
               handover_at = coalesce(handover_at, now()),
               inspection_ends_at = now() + make_interval(hours => o.inspection_hours),
               updated_at = now()
         where id = o.id;
        insert into public.order_events (order_id, actor_id, from_status, to_status, note)
        values (o.id, uid, o.status, 'inspection', 'provider marked service completed');
      elsif new_status = 'cancelled' and o.status in ('draft', 'awaiting_payment') then
        update public.orders
           set status = 'cancelled',
               updated_at = now()
         where id = o.id;
        insert into public.order_events (order_id, actor_id, from_status, to_status, note)
        values (o.id, uid, o.status, 'cancelled', 'service booking cancelled');
      end if;
    end if;
  end if;

  return target_booking;
end;
$fn$;

create or replace function public.mark_dispatched(target_order uuid, note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  o record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if o.fulfilment = 'shipped' then raise exception 'use_record_shipment'; end if;
  if uid <> o.seller_id then raise exception 'not_the_seller'; end if;
  if o.status <> 'funds_held' then raise exception 'funds_not_held'; end if;

  update public.orders set status = 'dispatched', dispatched_at = now(), updated_at = now()
   where id = target_order;
  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (target_order, uid, o.status, 'dispatched', coalesce(note, 'dispatched'));
end;
$fn$;

create or replace function public.expire_ghost_service_bookings()
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  n integer := 0;
  r record;
begin
  for r in
    select id, order_id
      from public.service_bookings
     where (status = 'requested' and created_at < now() - interval '24 hours')
        or (status = 'accepted' and updated_at < now() - interval '48 hours'
            and (order_id is null or exists (
              select 1 from public.orders o
               where o.id = service_bookings.order_id
                 and o.status in ('draft', 'awaiting_payment')
            )))
     for update skip locked
  loop
    update public.service_bookings
       set status = 'cancelled',
           intake_metadata = coalesce(intake_metadata, '{}'::jsonb) || jsonb_build_object(
             'auto_expired_at', now(),
             'auto_expired_reason', 'ghost_timeout'
           ),
           updated_at = now()
     where id = r.id;

    if r.order_id is not null then
      update public.orders
         set status = 'cancelled',
             updated_at = now()
       where id = r.order_id
         and status in ('draft', 'awaiting_payment');
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$fn$;

revoke all on function public.expire_ghost_service_bookings() from anon, authenticated, public;
grant execute on function public.expire_ghost_service_bookings() to service_role;


-- ============================================================================
-- 4. Orders: Stock Restores, 'shipped' Single Checkout, Locks & Returns (G-P0-06/07/SEC-M05)
-- ============================================================================

alter table public.orders
  add column if not exists stock_restored boolean not null default false,
  add column if not exists tax_cents integer not null default 0 check (tax_cents >= 0);

grant select (stock_restored, tax_cents) on public.orders to authenticated;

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
       + coalesce(o.tax_cents, 0)
       + o.buyer_fee_cents
       - coalesce(o.buyer_fee_credit_cents, 0)
    from public.orders o
   where o.id = target_order;
$fn$;

create or replace function public.restore_order_stock(target_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  o record;
  it record;
begin
  select * into o from public.orders where id = target_order for update;
  if o is null or coalesce(o.stock_restored, false) then
    return;
  end if;

  for it in
    select listing_id, variant_id, quantity
      from public.order_items
     where order_id = target_order
  loop
    if it.variant_id is not null then
      update public.listing_variants
         set stock_quantity = stock_quantity + it.quantity,
             updated_at = now()
       where id = it.variant_id
         and stock_quantity is not null;
    elsif it.listing_id is not null then
      update public.listings
         set stock_quantity = stock_quantity + it.quantity,
             updated_at = now()
       where id = it.listing_id
         and stock_quantity is not null;
    end if;
  end loop;

  update public.orders
     set stock_restored = true,
         updated_at = now()
   where id = target_order;
end;
$fn$;

revoke all on function public.restore_order_stock(uuid) from anon, authenticated, public;
grant execute on function public.restore_order_stock(uuid) to service_role;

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
  elsif new.status in ('cancelled', 'refunded') and old.status is distinct from new.status then
    update public.service_bookings
       set status = 'cancelled', updated_at = now()
     where order_id = new.id
       and status in ('requested', 'accepted', 'funds_held');

    if not coalesce(new.stock_restored, false) then
      perform public.restore_order_stock(new.id);
    end if;
  end if;

  return new;
end;
$fn$;

drop function if exists public.create_order(uuid, uuid, text, text);
create or replace function public.create_order(
  target_listing uuid,
  transport_service uuid default null,
  pickup_region text default null,
  delivery_region text default null,
  requested_fulfilment text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  l record;
  svc record;
  oid uuid;
  b_bps integer;
  s_bps integer;
  b_fee integer;
  s_fee integer;
  dep integer;
  hauler uuid := null;
  transport integer := 0;
  ship_cents integer := 0;
  mode text := 'in_person';
  req_mode text := nullif(btrim(coalesce(requested_fulfilment, '')), '');
  from_r text := upper(btrim(coalesce(pickup_region, '')));
  to_r text := upper(btrim(coalesce(delivery_region, '')));
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;

  select * into l from public.listings where id = target_listing and deleted_at is null for update;
  if l is null then raise exception 'listing_not_found'; end if;
  if l.seller_id = uid then raise exception 'cannot_buy_own_listing'; end if;
  if l.availability <> 'available' then raise exception 'listing_unavailable'; end if;
  if l.price_cents <= 0 then raise exception 'listing_not_priced'; end if;

  if l.creature_id is not null then
    if not public.is_verified_seller(l.seller_id) then raise exception 'seller_not_verified'; end if;
    if not public.is_animal_listable(l.creature_id) then raise exception 'animal_not_listable'; end if;
    if l.price_cents >= public.buyer_verification_threshold_cents()
       and not public.is_identity_verified(uid) then
      raise exception 'buyer_verification_required';
    end if;
  end if;

  if not public.can_receive_payouts(l.seller_id) then raise exception 'seller_cannot_receive_payouts'; end if;

  if transport_service is not null then
    select * into svc from public.services where id = transport_service and active;
    if svc is null then raise exception 'transport_service_not_found'; end if;
    if svc.category <> 'transport' then raise exception 'not_a_transport_service'; end if;
    if not public.can_transport(svc.owner_id) then raise exception 'transporter_not_bookable'; end if;
    if svc.owner_id = uid or svc.owner_id = l.seller_id then
      raise exception 'transporter_cannot_be_a_party';
    end if;
    if from_r = '' or to_r = '' then raise exception 'route_required'; end if;
    if not exists (select 1 from public.transport_coverage c where c.service_id = svc.id and c.region_code = from_r)
       or not exists (select 1 from public.transport_coverage c where c.service_id = svc.id and c.region_code = to_r) then
      raise exception 'route_not_covered';
    end if;
    hauler := svc.owner_id;
    transport := coalesce(svc.price_cents, 0);
    mode := 'transported';
  elsif req_mode = 'shipped' then
    if not ('shipping' = any(coalesce(l.fulfillment_options, array['shipping']::text[]))) then
      raise exception 'shipping_unavailable';
    end if;
    mode := 'shipped';
    ship_cents := coalesce(l.shipping_fee_cents, 0);
  elsif req_mode is not null and req_mode <> 'in_person' then
    raise exception 'invalid_fulfilment_mode';
  end if;

  if l.stock_quantity is not null then
    if l.stock_quantity < 1 then raise exception 'insufficient_stock'; end if;
    update public.listings
       set stock_quantity = stock_quantity - 1,
           updated_at = now()
     where id = l.id;
  end if;

  b_bps := public.buyer_fee_bps();
  s_bps := public.seller_fee_bps_for(l.seller_id);
  b_fee := least(round(l.price_cents * b_bps / 10000.0)::integer, public.buyer_fee_cap_cents());
  s_fee := round(l.price_cents * s_bps / 10000.0)::integer;
  dep := round(l.price_cents * coalesce(l.deposit_bps, 0) / 10000.0)::integer;

  insert into public.orders (
    buyer_id, seller_id, listing_id, title_snapshot, amount_cents, shipping_cents, currency,
    buyer_fee_bps, seller_fee_bps, buyer_fee_cents, seller_fee_cents,
    deposit_cents, inspection_hours,
    fulfilment, status, transporter_id, transport_cents,
    pickup_region, delivery_region
  )
  values (
    uid, l.seller_id, l.id, l.title, l.price_cents, ship_cents, l.currency,
    b_bps, s_bps, b_fee, s_fee,
    dep, greatest(coalesce(l.inspection_hours, 24), 24),
    mode, 'awaiting_payment', hauler, transport,
    nullif(from_r, ''), nullif(to_r, '')
  )
  returning id into oid;

  if l.stock_quantity is not null or mode = 'shipped' then
    insert into public.order_items (
      order_id, listing_id, variant_id, title_snapshot, variant_title_snapshot,
      quantity, unit_price_cents, line_total_cents, shipping_fee_cents
    )
    values (oid, l.id, null, l.title, null, 1, l.price_cents, l.price_cents, ship_cents);
  end if;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (
    oid, uid, null, 'awaiting_payment',
    'order created; mode=' || mode || ', buyer ' || b_bps || 'bps=' || b_fee ||
    ', seller ' || s_bps || 'bps=' || s_fee || ', deposit=' || dep ||
    case when hauler is null then '' else ', transport=' || transport || ' ' || from_r || '->' || to_r end
  );
  return oid;
end;
$fn$;

revoke execute on function public.create_order(uuid, uuid, text, text, text) from anon, public;
grant execute on function public.create_order(uuid, uuid, text, text, text) to authenticated;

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
  item_currency text;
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

  perform 1 from public.cart_items ci where ci.buyer_id = uid for update;

  select count(*) into cart_count from public.cart_items where buyer_id = uid;
  if cart_count = 0 then raise exception 'cart_empty'; end if;

  for seller_rec in
    select distinct l.seller_id
      from public.cart_items ci
      join public.listings l on l.id = ci.listing_id
     where ci.buyer_id = uid
     order by l.seller_id
  loop
    if seller_rec.seller_id = uid then raise exception 'cannot_buy_own_listing'; end if;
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
      select * into l_row from public.listings where id = item_rec.listing_id for update;
      if l_row is null or l_row.deleted_at is not null or l_row.availability <> 'available' then
        raise exception 'listing_unavailable';
      end if;
      if l_row.creature_id is not null then
        raise exception 'animal_not_cart_eligible';
      end if;
      if mode = 'in_person' and not ('local_pickup' = any(coalesce(l_row.fulfillment_options, array['shipping']::text[]))) then
        raise exception 'local_pickup_unavailable';
      end if;

      item_currency := lower(coalesce(nullif(btrim(l_row.currency), ''), 'usd'));
      if group_currency is not null and group_currency <> item_currency then
        raise exception 'mixed_currency_not_supported';
      end if;
      group_currency := item_currency;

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
          if v_row.stock_quantity < item_rec.quantity then raise exception 'insufficient_stock'; end if;
          update public.listing_variants
             set stock_quantity = stock_quantity - item_rec.quantity, updated_at = now()
           where id = v_row.id;
        elsif l_row.stock_quantity is not null then
          if l_row.stock_quantity < item_rec.quantity then raise exception 'insufficient_stock'; end if;
          update public.listings
             set stock_quantity = stock_quantity - item_rec.quantity, updated_at = now()
           where id = l_row.id;
        end if;
      else
        unit_cents := l_row.price_cents;
        if l_row.stock_quantity is not null then
          if l_row.stock_quantity < item_rec.quantity then raise exception 'insufficient_stock'; end if;
          update public.listings
             set stock_quantity = stock_quantity - item_rec.quantity, updated_at = now()
           where id = l_row.id;
        end if;
      end if;

      if unit_cents is null or unit_cents <= 0 then raise exception 'listing_not_priced'; end if;

      line_cents := unit_cents * item_rec.quantity;
      group_subtotal := group_subtotal + line_cents;
      if mode = 'shipped' then
        group_shipping := greatest(group_shipping, coalesce(l_row.shipping_fee_cents, 0));
      end if;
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

create or replace function public.sign_deal_contract(
  target_contract uuid,
  buyer_sig text,
  transport_service uuid default null,
  pickup_region text default null,
  delivery_region text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  c record;
  l record;
  svc record;
  oid uuid;
  b_bps integer;
  s_bps integer;
  b_fee integer;
  s_fee integer;
  hauler uuid := null;
  transport integer := 0;
  surcharge integer := 0;
  mode text := 'in_person';
  p_policy text := 'paid_on_show_up';
  from_r text := upper(btrim(coalesce(pickup_region, '')));
  to_r text := upper(btrim(coalesce(delivery_region, '')));
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if public.is_suspended(uid) then raise exception 'account_suspended'; end if;
  if buyer_sig is null or btrim(buyer_sig) = '' then raise exception 'buyer_signature_required'; end if;

  select * into c from public.deal_contracts where id = target_contract for update;
  if c is null then raise exception 'contract_not_found'; end if;
  if c.buyer_id <> uid then raise exception 'not_the_buyer'; end if;
  if c.status <> 'sent' then raise exception 'contract_already_resolved'; end if;

  select * into l from public.listings where id = c.listing_id and deleted_at is null for update;
  if l is null then raise exception 'listing_not_found'; end if;
  if l.availability <> 'available' then raise exception 'listing_unavailable'; end if;

  if l.creature_id is not null then
    if not public.is_verified_seller(l.seller_id) then raise exception 'seller_not_verified'; end if;
    if not public.is_animal_listable(l.creature_id) then raise exception 'animal_not_listable'; end if;
    if c.agreed_price_cents >= public.buyer_verification_threshold_cents()
       and not public.is_identity_verified(uid) then
      raise exception 'buyer_verification_required';
    end if;
  end if;

  if not public.can_receive_payouts(l.seller_id) then raise exception 'seller_cannot_receive_payouts'; end if;

  if transport_service is not null then
    select * into svc from public.services where id = transport_service and active;
    if svc is null then raise exception 'transport_service_not_found'; end if;
    if svc.category <> 'transport' then raise exception 'not_a_transport_service'; end if;
    if not public.can_transport(svc.owner_id) then raise exception 'transporter_not_bookable'; end if;
    if svc.owner_id = uid or svc.owner_id = l.seller_id then
      raise exception 'transporter_cannot_be_a_party';
    end if;
    if from_r = '' or to_r = '' then raise exception 'route_required'; end if;
    if not exists (select 1 from public.transport_coverage where service_id = svc.id and region_code = from_r)
       or not exists (select 1 from public.transport_coverage where service_id = svc.id and region_code = to_r) then
      raise exception 'route_not_covered';
    end if;
    hauler := svc.owner_id;
    transport := coalesce(svc.price_cents, 0);
    surcharge := greatest(500, round(transport * 0.05)::integer);
    p_policy := coalesce(svc.payout_policy, 'paid_on_show_up');
    mode := 'transported';
  end if;

  b_bps := public.buyer_fee_bps();
  s_bps := public.seller_fee_bps_for(l.seller_id);
  b_fee := least(round(c.agreed_price_cents * b_bps / 10000.0)::integer, public.buyer_fee_cap_cents());
  s_fee := round(c.agreed_price_cents * s_bps / 10000.0)::integer;

  insert into public.orders (
    buyer_id, seller_id, listing_id, contract_id, title_snapshot,
    amount_cents, currency, buyer_fee_bps, seller_fee_bps, buyer_fee_cents, seller_fee_cents,
    deposit_cents, inspection_hours, fulfilment, transporter_id,
    transport_cents, transport_surcharge_cents, transport_payout_policy,
    pickup_region, delivery_region
  )
  values (
    uid, l.seller_id, l.id, c.id, l.title,
    c.agreed_price_cents, l.currency, b_bps, s_bps, b_fee, s_fee,
    c.deposit_cents, greatest(coalesce(l.inspection_hours, 24), 24),
    mode, hauler, transport, surcharge, p_policy,
    nullif(from_r, ''), nullif(to_r, '')
  )
  returning id into oid;

  update public.deal_contracts set
    buyer_signature = btrim(buyer_sig),
    buyer_signed_at = now(),
    order_id = oid,
    status = 'signed'
  where id = target_contract;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (
    oid, uid, null, 'draft',
    'order created via signed contract; agreed price=' || c.agreed_price_cents ||
    ', deposit=' || c.deposit_cents ||
    case when hauler is null then '' else ', transport=' || transport || ' policy=' || p_policy end
  );

  return oid;
end;
$fn$;

create or replace function public.record_order_payment(
  target_order uuid,
  payment_kind text,
  amount integer,
  payment_intent_id text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  o record;
  captured integer;
  due integer;
  pid uuid;
begin
  if payment_intent_id is null or btrim(payment_intent_id) = '' then
    raise exception 'payment_intent_required';
  end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if o.status in ('released', 'refunded', 'cancelled') then raise exception 'order_closed'; end if;

  select id into pid from public.order_payments
   where stripe_payment_intent_id = payment_intent_id;
  if pid is not null then return pid; end if;

  insert into public.order_payments
    (order_id, kind, amount_cents, stripe_payment_intent_id, status, captured_at)
  values (target_order, payment_kind, amount, payment_intent_id, 'captured', now())
  returning id into pid;

  captured := public.order_captured_cents(target_order);
  due := public.order_due_cents(target_order);

  if captured >= due then
    update public.orders set
      status = 'funds_held',
      handover_code = coalesce(handover_code, (
        select string_agg(substr('ACDEFHJKLMNPRTUVWXY34679', 1 + floor(random() * 24)::int, 1), '')
          from generate_series(1, 6)
      )),
      updated_at = now()
    where id = target_order;
    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (target_order, null, o.status, 'funds_held', 'fully captured');
  elsif o.status <> 'deposit_held' then
    update public.orders set status = 'deposit_held', updated_at = now() where id = target_order;
    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (target_order, null, o.status, 'deposit_held', 'deposit captured');
  end if;

  return pid;
end;
$fn$;

create or replace function public.confirm_supply_delivery(target_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  o record;
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if uid <> o.buyer_id then raise exception 'not_the_buyer'; end if;
  if o.fulfilment <> 'shipped' then raise exception 'not_a_shipped_order'; end if;
  if o.status <> 'dispatched' then raise exception 'not_dispatched'; end if;

  if o.listing_id is not null and exists (
    select 1 from public.listings l
     where l.id = o.listing_id
       and l.creature_id is not null
  ) then
    raise exception 'animal_requires_carrier_delivery';
  end if;

  update public.orders set
    status = 'inspection',
    delivered_at = now(),
    handover_at = coalesce(handover_at, now()),
    inspection_ends_at = now() + make_interval(hours => o.inspection_hours),
    updated_at = now()
  where id = target_order;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (target_order, uid, o.status, 'inspection', 'buyer confirmed package delivery');
end;
$fn$;

revoke execute on function public.confirm_supply_delivery(uuid) from anon, public;
grant execute on function public.confirm_supply_delivery(uuid) to authenticated;

create or replace function public.request_supply_return(target_order uuid, reason text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  o record;
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
begin
  if uid is null then raise exception 'auth_required'; end if;
  if not public.is_flag_enabled('payments_enabled') then raise exception 'payments_disabled'; end if;
  if clean_reason is null or length(clean_reason) < 4 then
    raise exception 'reason_required';
  end if;

  select * into o from public.orders where id = target_order for update;
  if o is null then raise exception 'not_found'; end if;
  if uid <> o.buyer_id then raise exception 'not_the_buyer'; end if;
  if o.fulfilment <> 'shipped' then raise exception 'not_a_shipped_order'; end if;
  if o.status not in ('dispatched', 'inspection') then raise exception 'return_window_closed'; end if;

  if o.listing_id is not null and exists (
    select 1 from public.listings l
     where l.id = o.listing_id
       and l.creature_id is not null
  ) then
    raise exception 'not_supply_order';
  end if;

  update public.orders set status = 'disputed', updated_at = now() where id = target_order;

  insert into public.order_events (order_id, actor_id, from_status, to_status, note)
  values (target_order, uid, o.status, 'disputed', 'buyer requested supply return RMA: ' || clean_reason);
end;
$fn$;

revoke execute on function public.request_supply_return(uuid, text) from anon, public;
grant execute on function public.request_supply_return(uuid, text) to authenticated;

create or replace function public.expire_unpaid_cart_orders()
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  n integer := 0;
  r record;
begin
  for r in
    select o.id
      from public.orders o
     where o.status = 'awaiting_payment'
       and o.fulfilment in ('shipped', 'in_person')
       and exists (select 1 from public.order_items oi where oi.order_id = o.id)
       and o.created_at < now() - interval '2 hours'
       and public.order_captured_cents(o.id) = 0
     for update skip locked
  loop
    update public.orders set status = 'cancelled', updated_at = now() where id = r.id;
    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (r.id, null, 'awaiting_payment', 'cancelled', 'unpaid order timeout restored stock');
    n := n + 1;
  end loop;
  return n;
end;
$fn$;

revoke all on function public.expire_unpaid_cart_orders() from anon, authenticated, public;
grant execute on function public.expire_unpaid_cart_orders() to service_role;

create or replace function public.resolve_order_dispute_webhook(
  target_order uuid default null,
  payment_intent_id text default null,
  dispute_id text default null,
  outcome text default 'won'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  oid uuid := target_order;
  clean_pi text := nullif(btrim(coalesce(payment_intent_id, '')), '');
  clean_dp text := nullif(btrim(coalesce(dispute_id, '')), '');
  o record;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  if oid is null and clean_pi is not null then
    select op.order_id into oid
      from public.order_payments op
     where op.stripe_payment_intent_id = clean_pi
     limit 1;
  end if;
  if oid is null and clean_pi is not null then
    select o2.id into oid
      from public.orders o2
     where o2.stripe_payment_intent_id = clean_pi
     limit 1;
  end if;
  if oid is null and clean_dp is not null then
    select o2.id into oid
      from public.orders o2
     where o2.stripe_dispute_id = clean_dp
     limit 1;
  end if;
  if oid is null then raise exception 'order_not_found'; end if;

  select * into o from public.orders where id = oid for update;
  if o is null then raise exception 'order_not_found'; end if;

  if outcome = 'won' then
    update public.orders
       set payout_frozen = false,
           status = case when o.status = 'disputed' then 'inspection' else o.status end,
           inspection_ends_at = case
             when o.status = 'disputed' then greatest(coalesce(o.inspection_ends_at, now()), now())
             else o.inspection_ends_at
           end,
           updated_at = now()
     where id = oid;

    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (
      oid, null, o.status,
      case when o.status = 'disputed' then 'inspection' else o.status end,
      'stripe dispute won (' || coalesce(clean_dp, 'unknown') || ')'
    );
  else
    update public.orders
       set payout_frozen = true,
           status = 'refunded',
           settlement_branch = coalesce(o.settlement_branch, 'seller_refund'),
           refund_price_cents = coalesce(o.refund_price_cents, 0),
           refund_deposit_cents = coalesce(o.refund_deposit_cents, 0),
           refund_transport_cents = coalesce(o.refund_transport_cents, 0),
           settled_buyer_fee_cents = coalesce(o.settled_buyer_fee_cents, 0),
           settled_seller_fee_cents = coalesce(o.settled_seller_fee_cents, 0),
           updated_at = now()
     where id = oid;

    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (oid, null, o.status, 'refunded', 'stripe dispute lost (' || coalesce(clean_dp, 'unknown') || ')');
  end if;

  return oid;
end;
$fn$;

revoke all on function public.resolve_order_dispute_webhook(uuid, text, text, text) from anon, authenticated, public;
grant execute on function public.resolve_order_dispute_webhook(uuid, text, text, text) to service_role;

create or replace function public.record_external_stripe_refund(
  target_order uuid default null,
  payment_intent_id text default null,
  refunded_cents integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  oid uuid := target_order;
  clean_pi text := nullif(btrim(coalesce(payment_intent_id, '')), '');
  o record;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  if oid is null and clean_pi is not null then
    select op.order_id into oid
      from public.order_payments op
     where op.stripe_payment_intent_id = clean_pi
     limit 1;
  end if;
  if oid is null and clean_pi is not null then
    select o2.id into oid
      from public.orders o2
     where o2.stripe_payment_intent_id = clean_pi
     limit 1;
  end if;
  if oid is null then raise exception 'order_not_found'; end if;

  select * into o from public.orders where id = oid for update;
  if o is null then raise exception 'order_not_found'; end if;

  if clean_pi is not null then
    update public.order_payments
       set status = 'refunded'
     where order_id = oid
       and stripe_payment_intent_id = clean_pi
       and status = 'captured';
  end if;

  if o.status not in ('refunded', 'cancelled') then
    update public.orders
       set status = 'refunded',
           payout_frozen = true,
           settlement_branch = coalesce(o.settlement_branch, 'seller_refund'),
           refund_price_cents = coalesce(o.refund_price_cents, 0),
           refund_deposit_cents = coalesce(o.refund_deposit_cents, 0),
           refund_transport_cents = coalesce(o.refund_transport_cents, 0),
           settled_buyer_fee_cents = coalesce(o.settled_buyer_fee_cents, 0),
           settled_seller_fee_cents = coalesce(o.settled_seller_fee_cents, 0),
           updated_at = now()
     where id = oid;

    insert into public.order_events (order_id, actor_id, from_status, to_status, note)
    values (
      oid, null, o.status, 'refunded',
      'external stripe refund recorded (' || coalesce(refunded_cents::text, '?') || ' cents)'
    );
  end if;

  return oid;
end;
$fn$;

revoke all on function public.record_external_stripe_refund(uuid, text, integer) from anon, authenticated, public;
grant execute on function public.record_external_stripe_refund(uuid, text, integer) to service_role;

create or replace function public.record_order_tax(target_order uuid, amount_tax integer)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  update public.orders
     set tax_cents = greatest(coalesce(amount_tax, 0), 0),
         updated_at = now()
   where id = target_order;
end;
$fn$;

revoke all on function public.record_order_tax(uuid, integer) from anon, authenticated, public;
grant execute on function public.record_order_tax(uuid, integer) to service_role;


-- ============================================================================
-- 5. Vet Attestation, Moderation Appeals & DB Rate Limits (G-P1-01/09 / SEC-M03)
-- ============================================================================

create or replace function public.enforce_vet_attestation_immutable()
returns trigger
language plpgsql
as $fn$
begin
  if coalesce(current_setting('scrlpets.vet_attestation_definer', true), '') = 'on' then
    new.updated_at := now();
    return new;
  end if;
  if new.vet_attested_by is distinct from old.vet_attested_by
     or new.vet_attested_at is distinct from old.vet_attested_at then
    raise exception 'vet_attestation_not_self_writable';
  end if;
  new.updated_at := now();
  return new;
end;
$fn$;

create or replace function public.enforce_vet_attestation_absent_on_insert()
returns trigger
language plpgsql
as $fn$
begin
  if coalesce(current_setting('scrlpets.vet_attestation_definer', true), '') = 'on' then
    return new;
  end if;
  if new.vet_attested_by is not null or new.vet_attested_at is not null then
    raise exception 'vet_attestation_not_self_writable';
  end if;
  return new;
end;
$fn$;

create or replace function public.attest_animal_record(
  target_creature uuid,
  note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_note text := nullif(btrim(coalesce(note, '')), '');
begin
  if not public.can_review_verifications() then
    raise exception 'admin_required';
  end if;
  if not exists (select 1 from public.creatures where id = target_creature) then
    raise exception 'creature_not_found';
  end if;

  perform set_config('scrlpets.vet_attestation_definer', 'on', true);

  insert into public.animal_records (
    creature_id, vet_attested_by, vet_attested_at, updated_at
  )
  values (target_creature, uid, now(), now())
  on conflict (creature_id) do update
    set vet_attested_by = uid,
        vet_attested_at = now(),
        updated_at = now();

  perform public.write_admin_audit_log(
    uid,
    'vet_record_attested',
    'creature',
    target_creature::text,
    jsonb_build_object('note', clean_note)
  );
end;
$fn$;

revoke execute on function public.attest_animal_record(uuid, text) from anon, public;
grant execute on function public.attest_animal_record(uuid, text) to authenticated;

alter table public.moderation_actions
  drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions
  add constraint moderation_actions_action_check check (
    action = any (array[
      'dismissed',
      'content_hidden',
      'account_suspended',
      'account_unsuspended',
      'appeal_upheld',
      'appeal_denied',
      'content_restored'
    ])
  );

create table if not exists public.moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  appellant_id uuid not null references public.profiles(id) on delete cascade,
  appeal_kind text not null check (appeal_kind in ('suspension', 'content_removal', 'dmca')),
  target_id uuid,
  reason text not null check (length(btrim(reason)) between 8 and 2000),
  status text not null default 'pending' check (status in ('pending', 'upheld', 'denied')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_notes text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_moderation_appeals_status
  on public.moderation_appeals (status, created_at asc);

alter table public.moderation_appeals enable row level security;
revoke insert, update, delete on table public.moderation_appeals from anon, authenticated, public;

drop policy if exists "own or moderator reads appeals" on public.moderation_appeals;
create policy "own or moderator reads appeals" on public.moderation_appeals
  for select to authenticated
  using (
    appellant_id = (select auth.uid())
    or public.can_moderate_platform()
  );

create or replace function public.submit_moderation_appeal(
  kind text,
  appeal_target uuid default null,
  appeal_reason text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  clean_reason text := btrim(coalesce(appeal_reason, ''));
  aid uuid;
begin
  -- Suspended users are explicitly allowed to appeal their own suspension.
  if uid is null then raise exception 'auth_required'; end if;
  if kind not in ('suspension', 'content_removal', 'dmca') then
    raise exception 'invalid_appeal_kind';
  end if;
  if length(clean_reason) < 8 or length(clean_reason) > 2000 then
    raise exception 'invalid_appeal_reason';
  end if;

  insert into public.moderation_appeals (appellant_id, appeal_kind, target_id, reason)
  values (uid, kind, appeal_target, clean_reason)
  returning id into aid;

  return aid;
end;
$fn$;

revoke execute on function public.submit_moderation_appeal(text, uuid, text) from anon, public;
grant execute on function public.submit_moderation_appeal(text, uuid, text) to authenticated;

create or replace function public.resolve_moderation_appeal(
  target_appeal uuid,
  outcome text,
  notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  ap record;
  clean_notes text := nullif(btrim(coalesce(notes, '')), '');
begin
  if not public.can_moderate_platform() then
    raise exception 'admin_required';
  end if;
  if outcome not in ('upheld', 'denied') then
    raise exception 'invalid_outcome';
  end if;

  select * into ap from public.moderation_appeals where id = target_appeal for update;
  if ap is null then raise exception 'not_found'; end if;
  if ap.status <> 'pending' then raise exception 'appeal_already_resolved'; end if;

  update public.moderation_appeals
     set status = outcome,
         reviewed_by = uid,
         review_notes = clean_notes,
         reviewed_at = now()
   where id = target_appeal;

  if outcome = 'upheld' then
    if ap.appeal_kind = 'suspension' then
      delete from public.account_suspensions where profile_id = ap.appellant_id;
      insert into public.moderation_actions (actor_id, action, target_kind, target_id, notes)
      values (uid, 'account_unsuspended', 'profile', ap.appellant_id, coalesce(clean_notes, 'Appeal upheld'));
    elsif ap.appeal_kind in ('content_removal', 'dmca') and ap.target_id is not null then
      update public.posts set deleted_at = null where id = ap.target_id and author_id = ap.appellant_id;
      update public.listings set deleted_at = null where id = ap.target_id and seller_id = ap.appellant_id;
      insert into public.moderation_actions (actor_id, action, target_kind, target_id, notes)
      values (uid, 'content_restored', ap.appeal_kind, ap.target_id, coalesce(clean_notes, 'Appeal upheld'));
    end if;
  end if;

  insert into public.moderation_actions (actor_id, action, target_kind, target_id, notes)
  values (
    uid,
    case when outcome = 'upheld' then 'appeal_upheld' else 'appeal_denied' end,
    ap.appeal_kind,
    coalesce(ap.target_id, ap.appellant_id),
    clean_notes
  );

  perform public.write_admin_audit_log(
    uid,
    'moderation_appeal_' || outcome,
    'moderation_appeal',
    target_appeal::text,
    jsonb_build_object('appellant_id', ap.appellant_id, 'kind', ap.appeal_kind, 'notes', clean_notes)
  );
end;
$fn$;

revoke execute on function public.resolve_moderation_appeal(uuid, text, text) from anon, public;
grant execute on function public.resolve_moderation_appeal(uuid, text, text) to authenticated;

create table if not exists public.rate_limit_buckets (
  key text primary key,
  count integer not null default 1,
  reset_at timestamptz not null
);

alter table public.rate_limit_buckets enable row level security;
revoke all on table public.rate_limit_buckets from anon, authenticated, public;
grant all on table public.rate_limit_buckets to service_role;

create or replace function public.check_rate_limit(
  bucket_key text,
  max_hits integer,
  window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $fn$
declare
  now_ts timestamptz := now();
  new_count integer;
begin
  if current_user not in ('postgres', 'service_role') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if coalesce(max_hits, 0) <= 0 or coalesce(window_seconds, 0) <= 0 then
    return false;
  end if;

  insert into public.rate_limit_buckets (key, count, reset_at)
  values (bucket_key, 1, now_ts + make_interval(secs => window_seconds))
  on conflict (key) do update
    set count = case
          when public.rate_limit_buckets.reset_at <= now_ts then 1
          else public.rate_limit_buckets.count + 1
        end,
        reset_at = case
          when public.rate_limit_buckets.reset_at <= now_ts then now_ts + make_interval(secs => window_seconds)
          else public.rate_limit_buckets.reset_at
        end
  returning count into new_count;

  return new_count <= max_hits;
end;
$fn$;

revoke all on function public.check_rate_limit(text, integer, integer) from anon, authenticated, public;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

notify pgrst, 'reload schema';
