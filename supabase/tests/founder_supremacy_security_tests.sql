-- CITYMarket — founder supremacy, individual staff permissions, security
-- remediation, audit logging and support announcement tests.
-- Self-contained PGlite/PostgreSQL suite. Runs in a transaction and rolls back.

begin;

create table public._fst_results (label text not null);

create or replace function public._fst_claims(p_role text, p_uid uuid)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object('role', case when p_role = 'postgres' then 'authenticated' else p_role end)
    || case
         when p_uid is null then '{}'::jsonb
         else jsonb_build_object('sub', p_uid::text, 'email', 'test-' || p_uid::text || '@example.test')
       end;
$$;

create or replace function public._fst_exec_as(
  p_role text,
  p_uid uuid,
  p_sql text
)
returns table(ok boolean, sqlstate text, message text)
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_state text;
  v_msg text;
begin
  perform set_config('request.jwt.claims', public._fst_claims(p_role, p_uid)::text, true);
  begin
    execute format('set local role %I', p_role);
    execute p_sql;
    execute 'reset role';
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return query select true, null::text, null::text;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    begin
      execute 'reset role';
    exception when others then
      null;
    end;
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return query select false, v_state, v_msg;
  end;
end;
$$;

create or replace function public._fst_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._fst_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._fst_results (label) values (p_label);
end;
$$;

create or replace function public._fst_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._fst_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._fst_results (label) values (p_label);
end;
$$;

create or replace function public._fst_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._fst_claims(p_role, p_uid)::text, true);
  begin
    execute format('set local role %I', p_role);
    execute p_sql into v_value;
    execute 'reset role';
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return v_value;
  exception when others then
    begin
      execute 'reset role';
    exception when others then
      null;
    end;
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    raise exception 'FAIL [%]: query failed with SQLSTATE % — % (SQL: %)',
      p_label, SQLSTATE, SQLERRM, p_sql;
  end;
end;
$$;

create or replace function public._fst_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._fst_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._fst_results (label) values (p_label);
end;
$$;

create or replace function public._fst_assert(
  p_condition boolean,
  p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._fst_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (local, rolled back)
--   ...01 founder
--   ...02 staff A (permissions assigned during tests)
--   ...03 staff B (suspension target)
--   ...04 admin (non-founder admin role)
--   ...05 ordinary buyer
--   ...06 advertiser
--   ...07 seller
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('99999999-9999-4999-8999-999999999901', 'founder@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Founder"}'::jsonb),
  ('99999999-9999-4999-8999-999999999902', 'staffa@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Staff A","account_type":"customer"}'::jsonb),
  ('99999999-9999-4999-8999-999999999903', 'staffb@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Staff B","account_type":"customer"}'::jsonb),
  ('99999999-9999-4999-8999-999999999904', 'admin@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Admin","account_type":"customer"}'::jsonb),
  ('99999999-9999-4999-8999-999999999905', 'buyer@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Buyer","account_type":"customer"}'::jsonb),
  ('99999999-9999-4999-8999-999999999906', 'advertiser@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Advertiser","account_type":"customer"}'::jsonb),
  ('99999999-9999-4999-8999-999999999907', 'seller@fst.test', 'authenticated', 'authenticated',
   '{"full_name":"FST Seller","account_type":"seller","phone":"+23276123456"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('99999999-9999-4999-8999-999999999901', 'founder');

update public.seller_profiles
set store_name = 'FST Test Store',
    contact_phone = '+23276123456',
    verification_status = 'verified',
    verified_at = now(),
    onboarding_status = 'approved',
    onboarding_approved_at = now()
where user_id = '99999999-9999-4999-8999-999999999907';

insert into public.listings (
  slug, seller_id, category_id, title, description, price,
  district_id, locality_id, status, seller_name, seller_type
) values (
  'fst-security-test-listing',
  '99999999-9999-4999-8999-999999999907',
  (select id from public.categories where slug = 'property' and parent_id is null),
  'FST Test Listing',
  'A public listing used only by the founder supremacy test suite.',
  1500,
  (select id from public.districts where slug = 'western-urban'),
  (
    select l.id from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'western-urban' and l.slug = 'freetown'
  ),
  'published', 'FST Test Store', 'individual'
);

-- ---------------------------------------------------------------------------
-- A. Account suspension privacy (finding C2)
-- ---------------------------------------------------------------------------

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('authenticated', 'public.account_suspended_flag(uuid)', 'EXECUTE')
       or has_function_privilege('anon', 'public.account_suspended_flag(uuid)', 'EXECUTE')
     )::text$q$,
  'false',
  'A1: internal suspension helper is not callable by clients'
);

select public._fst_ok(
  'postgres', null,
  $q$insert into public.account_suspensions (user_id, reason)
     values ('99999999-9999-4999-8999-999999999905', 'Suspension privacy test')$q$,
  'A2: fixture suspension row created'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.account_is_suspended('99999999-9999-4999-8999-999999999905')::text$q$,
  'false',
  'A3: signed-in user cannot check another account suspension status'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.account_is_suspended('99999999-9999-4999-8999-999999999905')::text$q$,
  'true',
  'A4: signed-in user can check their own suspension status'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.account_is_suspended('99999999-9999-4999-8999-999999999905')::text$q$,
  'true',
  'A5: founder can still check account suspension status'
);

select public._fst_err(
  'anon', null,
  $q$select public.account_is_suspended('99999999-9999-4999-8999-999999999905')$q$,
  '42501',
  'A6: anonymous callers cannot execute the suspension check at all'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999907',
  $q$select public.listing_is_public(
       (select id from public.listings where slug = 'fst-security-test-listing')
     )::text$q$,
  'true',
  'A7: listing visibility still works for a non-suspended seller'
);

-- ---------------------------------------------------------------------------
-- B. Advertisement moderation bypass fixes (finding C1)
-- ---------------------------------------------------------------------------

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone,
       district_id, locality_id, area, image_path
     ) values (
       '99999999-9999-4999-8999-999999999906',
       (select id from public.categories where slug = 'property' and parent_id is null),
       'FST flyer for security checks',
       'Owner created advertisement used for moderation bypass tests.',
       '+23276111222',
       (select id from public.districts where slug = 'western-urban'),
       (
         select l.id from public.localities l
         join public.districts d on d.id = l.district_id
         where d.slug = 'western-urban' and l.slug = 'freetown'
       ),
       'Freetown',
       '99999999-9999-4999-8999-999999999906/flyer.jpg'
     )$q$,
  'B1: advertiser can create an advertisement'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone,
       district_id, locality_id, image_path, moderation_note, moderated_by,
       moderated_at, paused_by_moderation, created_at
     ) values (
       '99999999-9999-4999-8999-999999999906',
       (select id from public.categories where slug = 'property' and parent_id is null),
       'FST flyer with spoofed moderation',
       'Owner tries to write moderation metadata on insert.',
       '+23276111222',
       (select id from public.districts where slug = 'western-urban'),
       (
         select l.id from public.localities l
         join public.districts d on d.id = l.district_id
         where d.slug = 'western-urban' and l.slug = 'freetown'
       ),
       '99999999-9999-4999-8999-999999999906/flyer-2.jpg',
       'Spoofed note',
       '99999999-9999-4999-8999-999999999901',
       now(),
       true,
       now() - interval '30 days'
     )$q$,
  'B2: create advertisement while attempting to spoof moderation metadata'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       moderation_note is null
       and moderated_by is null
       and moderated_at is null
       and paused_by_moderation = false
       and created_at > now() - interval '1 minute'
     )::text
     from public.advertisements
     where title = 'FST flyer with spoofed moderation'$q$,
  'true',
  'B3: owner-supplied moderation metadata and created_at are reset on insert'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer with spoofed moderation'),
       'paused',
       'Hidden for visibility check'
     )$q$,
  'B3b: founder pauses the second advertisement'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999907',
  $q$select count(*)::text from public.advertisements
     where title = 'FST flyer with spoofed moderation'$q$,
  '0',
  'B3c: a paused advertisement is not readable through RLS by unrelated signed-in users'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select count(*)::text from public.advertisements
     where title = 'FST flyer with spoofed moderation'$q$,
  '1',
  'B3d: the founder can still read paused advertisements'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements
     set moderation_note = 'Owner note'
     where title = 'FST flyer for security checks'$q$,
  '42501',
  'B4: owner cannot overwrite moderation_note'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements
     set moderated_by = '99999999-9999-4999-8999-999999999901'
     where title = 'FST flyer for security checks'$q$,
  '42501',
  'B5: owner cannot overwrite moderated_by'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements
     set paused_by_moderation = true
     where title = 'FST flyer for security checks'$q$,
  '42501',
  'B6: owner cannot write paused_by_moderation'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements
     set created_at = now() - interval '90 days'
     where title = 'FST flyer for security checks'$q$,
  '42501',
  'B7: owner cannot backdate created_at to bypass daily ad limits'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer for security checks'),
       'paused',
       'Paused by staff pending review'
     )$q$,
  'B8: founder can pause an advertisement for moderation'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (status = 'paused' and paused_by_moderation = true)::text
     from public.advertisements where title = 'FST flyer for security checks'$q$,
  'true',
  'B9: moderation pause sets paused_by_moderation'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements set status = 'published'
     where title = 'FST flyer for security checks'$q$,
  '42501',
  'B10: owner cannot resume an advertisement paused by staff'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements
     set title = 'FST flyer for security checks edited'
     where title = 'FST flyer for security checks'$q$,
  'B11: owner can still edit content of a moderation-paused advertisement'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select status from public.advertisements
     where title = 'FST flyer for security checks edited'$q$,
  'paused',
  'B12: moderation pause is preserved when owner edits content'
);

-- Simulate time passing at the system level (the owner-facing API cannot move
-- created_at or expires_at directly).
update public.advertisements
set created_at = now() - interval '40 days',
    expires_at = now() - interval '1 day'
where title = 'FST flyer for security checks edited';

select public._fst_assert(
  (select expires_at <= now() and status = 'paused' and paused_by_moderation = true
   from public.advertisements where title = 'FST flyer for security checks edited'),
  'B13: simulated expiry of the moderation-paused advertisement'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$select public.advertisement_renew(
       (select id from public.advertisements where title = 'FST flyer for security checks edited'),
       14
     )$q$,
  'B14: owner can renew a moderation-paused advertisement'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (status = 'paused' and paused_by_moderation = true)::text
     from public.advertisements where title = 'FST flyer for security checks edited'$q$,
  'true',
  'B15: renewing a moderation-paused ad never republishes it'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer for security checks edited'),
       'published',
       'Approved'
     )$q$,
  'B16: founder can republish a moderation-paused advertisement'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (status = 'published' and paused_by_moderation = false)::text
     from public.advertisements where title = 'FST flyer for security checks edited'$q$,
  'true',
  'B17: republishing clears paused_by_moderation'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements set status = 'paused'
     where title = 'FST flyer for security checks edited'$q$,
  'B18: owner can pause their own advertisement'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$update public.advertisements set status = 'published'
     where title = 'FST flyer for security checks edited'$q$,
  'B19: owner can resume their own non-moderation pause'
);

-- ---------------------------------------------------------------------------
-- C. Audit logging for listings, categories, locations and staff
-- ---------------------------------------------------------------------------

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'unpublished',
       'Temporarily hidden'
     )$q$,
  'C1: founder can unpublish a listing'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.admin_audit_log
     where action = 'listing.unpublished'
       and target_type = 'listing'
       and target_id = (select id::text from public.listings where slug = 'fst-security-test-listing')
       and actor_id = '99999999-9999-4999-8999-999999999901'
       and details ->> 'result' = 'success'$q$,
  '1',
  'C2: listing moderation writes an audit record with actor and result'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_create_category('FST Audit Category', 'fst-audit-category', 'Created for tests')$q$,
  'C3: founder can create a category'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_update_category(
       (select id from public.categories where slug = 'fst-audit-category'),
       'FST Audit Category Renamed', 'Updated for tests', 'Tagline', 5
     )$q$,
  'C4: founder can update a category'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_set_category_active(
       (select id from public.categories where slug = 'fst-audit-category'),
       false
     )$q$,
  'C5: founder can deactivate a category'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       (select count(*) from public.admin_audit_log where action = 'category.create'
          and target_id = (select id::text from public.categories where slug = 'fst-audit-category'))
       || '/' ||
       (select count(*) from public.admin_audit_log where action = 'category.update'
          and target_id = (select id::text from public.categories where slug = 'fst-audit-category'))
       || '/' ||
       (select count(*) from public.admin_audit_log where action = 'category.deactivate'
          and target_id = (select id::text from public.categories where slug = 'fst-audit-category'))
     )$q$,
  '1/1/1',
  'C6: category create, update and deactivate are all audited'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_create_locality(
       (select id from public.districts where slug = 'western-urban'),
       'FST Audit Town',
       'town'
     )$q$,
  'C7: founder can create a locality'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_update_locality(
       (select l.id from public.localities l join public.districts d on d.id = l.district_id
        where d.slug = 'western-urban' and l.name = 'FST Audit Town'),
       'FST Audit Town Renamed',
       'community'
     )$q$,
  'C8: founder can update a locality'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_set_locality_active(
       (select l.id from public.localities l join public.districts d on d.id = l.district_id
        where d.slug = 'western-urban' and l.name = 'FST Audit Town Renamed'),
       false
     )$q$,
  'C9: founder can deactivate a locality'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       (select count(*) from public.admin_audit_log where action = 'location.create'
          and details ->> 'name' = 'FST Audit Town')
       || '/' ||
       (select count(*) from public.admin_audit_log where action = 'location.update'
          and details ->> 'name' = 'FST Audit Town Renamed')
       || '/' ||
       (select count(*) from public.admin_audit_log where action = 'location.deactivate'
          and details ->> 'name' = 'FST Audit Town Renamed')
     )$q$,
  '1/1/1',
  'C10: locality create, update and deactivate are all audited'
);

-- Append-only enforcement

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.admin_audit_log', 'INSERT')
       or has_table_privilege('authenticated', 'public.admin_audit_log', 'UPDATE')
       or has_table_privilege('authenticated', 'public.admin_audit_log', 'DELETE')
       or has_table_privilege('service_role', 'public.admin_audit_log', 'UPDATE')
       or has_table_privilege('service_role', 'public.admin_audit_log', 'DELETE')
     )::text$q$,
  'false',
  'C11: no client or service role write grants on admin_audit_log'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$delete from public.admin_audit_log where target_type = 'listing'$q$,
  '42501',
  'C12: even the founder cannot delete audit records through the API'
);

select public._fst_err(
  'postgres', null,
  $q$delete from public.admin_audit_log where target_type = 'listing'$q$,
  '42501',
  'C13: audit records are protected by an append-only trigger'
);

select public._fst_err(
  'postgres', null,
  $q$update public.admin_audit_log set action = 'tampered' where target_type = 'listing'$q$,
  '42501',
  'C14: audit records cannot be modified'
);

-- ---------------------------------------------------------------------------
-- D. Founder supremacy and staff permission system
-- ---------------------------------------------------------------------------

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       select count(*)::text from public.admin_permissions
       where code in (
         'dashboard_statistics', 'buyer_account_management', 'seller_account_management',
         'seller_verification', 'product_moderation', 'advertisement_moderation',
         'category_management', 'location_management', 'order_management',
         'reports_complaints', 'transport_verification', 'audit_records'
       )
     )$q$,
  '12',
  'D1: permission catalog contains all twelve required permissions'
);

-- 1. Founder can appoint staff
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999902', 'staff')$q$,
  'T1: founder can appoint a staff member'
);

-- 2. Founder can revoke staff roles (checked later with staff B as well)
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999903', 'support')$q$,
  'T2a: founder can appoint a support account'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_revoke_staff_role('99999999-9999-4999-8999-999999999903', 'support')$q$,
  'T2: founder can revoke a staff role'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.staff_roles
     where user_id = '99999999-9999-4999-8999-999999999903'$q$,
  '0',
  'T2b: revoked role is removed'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.admin_audit_log
     where target_type = 'staff'
       and target_id = '99999999-9999-4999-8999-999999999902'
       and action = 'staff.grant'
       and actor_id = '99999999-9999-4999-8999-999999999901'$q$,
  '1',
  'D2: staff appointment is audited with the acting founder'
);

-- 3. Founder can grant individual permissions
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999902', 'category_management')$q$,
  'T3: founder can grant an individual permission'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.has_admin_permission('category_management')::text$q$,
  'true',
  'T3b: staff member holds only the assigned permission'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.has_admin_permission('advertisement_moderation')::text$q$,
  'false',
  'T3c: staff are not auto-granted other permissions'
);

-- 5. Staff can access assigned modules (category management)
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_create_category('FST Staff Category', 'fst-staff-category', 'Created by staff')$q$,
  'T5: staff with category_management can use category management'
);

-- 6. Staff cannot access unassigned modules
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'published', 'Should not work'
     )$q$,
  '42501',
  'T6: staff without product_moderation cannot moderate listings'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer for security checks edited'),
       'paused', 'Should not work'
     )$q$,
  '42501',
  'T6b: staff without advertisement_moderation cannot moderate advertisements'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_create_locality(
       (select id from public.districts where slug = 'western-urban'), 'FST Denied Town'
     )$q$,
  '42501',
  'T6c: staff without location_management cannot manage locations'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.transport_admin_overview()$q$,
  '42501',
  'T6d: staff without transport_verification cannot use transport admin RPCs'
);

-- 7. Restricted data access denied at RLS level until permission is assigned
select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select count(*)::text from public.account_suspensions$q$,
  '0',
  'T7: staff without account permission cannot read account suspension records'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select (count(*) >= 1)::text from public.account_suspensions$q$,
  'true',
  'T7b: founder can still read account suspension records'
);

-- 8. Staff cannot grant themselves permissions
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999902', 'product_moderation')$q$,
  '42501',
  'T8: staff cannot grant themselves permissions'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.has_admin_permission('product_moderation')::text$q$,
  'false',
  'T8b: self-grant attempt did not change permissions'
);

-- 9. Staff cannot grant permissions to other accounts
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999905', 'order_management')$q$,
  '42501',
  'T9: staff cannot grant permissions to other accounts'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999905', 'staff')$q$,
  '42501',
  'T9b: staff cannot appoint other staff'
);

-- 10-11. Admins cannot promote themselves or modify founder authority
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999904', 'admin')$q$,
  'D3: founder appoints an administrator'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999904', 'seller_account_management')$q$,
  'D4: founder grants a permission to the administrator'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_account_suspension('99999999-9999-4999-8999-999999999903', true, 'Buyer without permission')$q$,
  '42501',
  'D4b: seller_account_management does not allow managing buyer accounts'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999904', 'buyer_account_management')$q$,
  'D4c: founder grants buyer_account_management to the administrator'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_account_suspension('99999999-9999-4999-8999-999999999903', true, 'Buyer account check')$q$,
  'D4d: buyer_account_management allows managing a buyer account'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_account_suspension('99999999-9999-4999-8999-999999999903', false, null)$q$,
  'D4e: buyer_account_management allows reinstating a buyer account'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999904', 'admin')$q$,
  '42501',
  'T10: administrators cannot promote themselves or change roles'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999904', 'audit_records')$q$,
  '42501',
  'T10b: administrators cannot extend their own permissions'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_revoke_staff_role('99999999-9999-4999-8999-999999999901', 'founder')$q$,
  '42501',
  'T11: administrators cannot revoke the founder role'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_revoke_staff_role('99999999-9999-4999-8999-999999999901', 'admin')$q$,
  '42501',
  'T11b: administrators cannot modify the founder account roles'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_revoke_staff_permission('99999999-9999-4999-8999-999999999901', 'category_management')$q$,
  '42501',
  'T11c: administrators cannot modify founder permissions'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999901', 'billing')$q$,
  '42501',
  'T11d: administrators cannot modify founder authority'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_staff_suspended('99999999-9999-4999-8999-999999999901', true, 'Attempt')$q$,
  '42501',
  'T11e: administrators cannot suspend the founder'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_account_suspension('99999999-9999-4999-8999-999999999901', true, 'Attempt')$q$,
  '42501',
  'T11f: account suspension RPC also refuses founder targets'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.is_founder()::text$q$,
  'true',
  'T11g: founder identity survives all escalation attempts'
);

select public._fst_assert(
  exists (
    select 1 from public.staff_roles
    where user_id = '99999999-9999-4999-8999-999999999901' and role = 'founder'
  ),
  'T11g2: founder role row survives all escalation attempts'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_role('99999999-9999-4999-8999-999999999904', 'founder')$q$,
  '22023',
  'D5: even the founder cannot grant the founder role through the API'
);

-- 12. Ordinary users cannot access staff-management operations
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_list_staff_detailed()$q$,
  '42501',
  'T12: ordinary users cannot list staff'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_set_staff_suspended('99999999-9999-4999-8999-999999999902', true, 'No')$q$,
  '42501',
  'T12b: ordinary users cannot suspend staff'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_staff_activity(null, 10)$q$,
  '42501',
  'T12c: ordinary users cannot read staff activity'
);

-- 14-15. Direct Supabase API / DB writes rejected by grants and RLS
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$insert into public.admin_staff_permissions (user_id, permission)
     values ('99999999-9999-4999-8999-999999999902', 'audit_records')$q$,
  '42501',
  'T14: direct permission table insert is denied'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$delete from public.admin_staff_permissions
     where user_id = '99999999-9999-4999-8999-999999999902'$q$,
  '42501',
  'T14b: direct permission table delete is denied'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$insert into public.staff_roles (user_id, role)
     values ('99999999-9999-4999-8999-999999999902', 'admin')$q$,
  '42501',
  'T14c: direct staff_roles insert is denied'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select * from public.staff_roles$q$,
  '42501',
  'T14d: direct staff_roles read is denied'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$update public.listings set status = 'published'
     where slug = 'fst-security-test-listing'$q$,
  'T15: unauthorized listing update is filtered by row level security'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select status::text from public.listings
     where slug = 'fst-security-test-listing'$q$,
  'unpublished',
  'T15a: unauthorized listing update left the listing unchanged'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$update public.categories set is_active = false
     where slug = 'fst-staff-category'$q$,
  '42501',
  'T15b: direct category update denied by grants'
);

-- 4. Founder can revoke individual permissions
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_revoke_staff_permission('99999999-9999-4999-8999-999999999902', 'category_management')$q$,
  'T4: founder can revoke an individual permission'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.has_admin_permission('category_management')::text$q$,
  'false',
  'T4b: revoked permission is removed immediately'
);

-- 17. Revoked permissions stop working immediately in the same session/identity
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_update_category(
       (select id from public.categories where slug = 'fst-staff-category'),
       'FST Staff Category Retry', '', '', 0
     )$q$,
  '42501',
  'T17: revoked permission immediately blocks module access'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999902', 'product_moderation')$q$,
  'T17b: founder grants product_moderation to staff A'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'published', 'Restored by staff'
     )$q$,
  'T5b: staff with product_moderation can moderate listings'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999902', 'transport_verification')$q$,
  'D6: founder grants transport_verification to staff A'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.transport_admin_overview()$q$,
  'T5c: staff with transport_verification can use transport admin RPCs'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999902', 'advertisement_moderation')$q$,
  'T5d: founder grants advertisement_moderation to staff A'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer for security checks edited'),
       'paused', 'Staff moderation check'
     )$q$,
  'T5e: staff with advertisement_moderation can moderate advertisements'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       status = 'paused'
       and paused_by_moderation = true
       and moderated_by = '99999999-9999-4999-8999-999999999902'
       and exists (
         select 1 from public.admin_audit_log
         where action = 'advertisement.paused'
           and target_type = 'advertisement'
           and target_id = (select id::text from public.advertisements where title = 'FST flyer for security checks edited')
           and actor_id = '99999999-9999-4999-8999-999999999902'
           and details ->> 'result' = 'success'
       )
     )::text
     from public.advertisements where title = 'FST flyer for security checks edited'$q$,
  'true',
  'T5f: staff ad moderation records who paused it and writes an audit entry'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_advertisement(
       (select id from public.advertisements where title = 'FST flyer for security checks edited'),
       'published', 'Restored after staff moderation check'
     )$q$,
  'T5g: founder can restore the advertisement after staff moderation'
);

-- Founder retains access to all admin modules (T16)
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.transport_admin_overview()$q$,
  'T16: founder can still use transport admin functions'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_list_staff_detailed()$q$,
  'T16b: founder can list detailed staff accounts'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_staff_activity(null, 50)$q$,
  'T16c: founder can review staff permission history'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select coalesce(array_length(public.current_admin_permissions(), 1), 0)::text$q$,
  '12',
  'T16d: founder has all permissions available'
);

-- Suspension of staff removes access immediately and reinstatement restores it
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_set_staff_suspended('99999999-9999-4999-8999-999999999902', true, 'Investigation')$q$,
  'D7: founder can suspend a staff account'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'unpublished', 'Should not work while suspended'
     )$q$,
  '42501',
  'D7b: suspended staff lose access immediately even with assigned permissions'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_set_staff_suspended('99999999-9999-4999-8999-999999999902', false, null)$q$,
  'D8: founder can reinstate a staff account'
);

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'unpublished', 'Back after reinstatement'
     )$q$,
  'D8b: reinstated staff regain their assigned permissions'
);

-- Role revocation clears permissions and stops access
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_revoke_staff_role('99999999-9999-4999-8999-999999999902', 'staff')$q$,
  'D9: founder revokes staff role from staff A'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.admin_staff_permissions
     where user_id = '99999999-9999-4999-8999-999999999902'$q$,
  '0',
  'D9b: revoking the last staff role clears assigned permissions'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'published', 'Should not work'
     )$q$,
  '42501',
  'D9c: a removed staff member cannot use module RPCs even with leftover perms'
);

-- Admin with a specific permission can only operate within that module
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_list_staff()$q$,
  '42501',
  'D11: non-founder administrators cannot list staff'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999904',
  $q$select public.admin_set_category_active(
       (select id from public.categories where slug = 'fst-staff-category'), false
     )$q$,
  '42501',
  'D12: administrator with seller permission cannot manage categories'
);

-- Staff activity history includes role and permission audit rows
select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select (
       exists (select 1 from public.admin_staff_activity('99999999-9999-4999-8999-999999999902', 200)
               where action = 'staff.permission_grant')
       and exists (select 1 from public.admin_staff_activity('99999999-9999-4999-8999-999999999902', 200)
               where action = 'staff.permission_revoke')
       and exists (select 1 from public.admin_staff_activity('99999999-9999-4999-8999-999999999902', 200)
               where action = 'staff.suspend')
       and exists (select 1 from public.admin_staff_activity('99999999-9999-4999-8999-999999999902', 200)
               where action = 'staff.reinstate')
       and exists (select 1 from public.admin_staff_activity('99999999-9999-4999-8999-999999999902', 200)
               where action = 'staff.revoke')
     )::text$q$,
  'true',
  'D13: staff history records role, permission, suspend and reinstate operations'
);

-- Audit logs for role and permission changes have previous/new details
select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       exists (select 1 from public.admin_audit_log
               where target_type = 'staff' and action = 'staff.grant'
                 and details ->> 'role' = 'staff'
                 and details ->> 'result' = 'success'
                 and actor_id = '99999999-9999-4999-8999-999999999901'
                 and created_at is not null)
       and exists (select 1 from public.admin_audit_log
               where target_type = 'staff' and action = 'staff.permission_grant'
                 and details ->> 'permission' = 'product_moderation')
       and exists (select 1 from public.admin_audit_log
               where target_type = 'staff' and action = 'staff.permission_revoke'
                 and details ->> 'permission' = 'category_management')
     )::text$q$,
  'true',
  'D14: staff audit records include role, permission, actor and database timestamp'
);

-- 13. Direct RPC privilege-escalation rejected by staff and ordinary users
select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_grant_staff_permission('99999999-9999-4999-8999-999999999905', 'dashboard_statistics')$q$,
  '42501',
  'T13: ordinary user direct RPC escalation rejected'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_revoke_staff_role('99999999-9999-4999-8999-999999999901', 'founder')$q$,
  '42501',
  'T13b: ordinary user direct RPC against founder rejected'
);

-- 18. Rejected sensitive operations recorded in the append-only audit log
select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999902',
  $q$select public.admin_record_denied_attempt('staff', 'admin_grant_staff_permission', '99999999-9999-4999-8999-999999999902')$q$,
  'T18: denied-attempt recorder accepts an authenticated actor'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       count(*) = 1
       and bool_and(actor_id = '99999999-9999-4999-8999-999999999902')
       and bool_and(action = 'denied.staff')
       and bool_and(target_type = 'staff')
       and bool_and(details ->> 'result' = 'denied')
       and bool_and(created_at is not null)
     )::text
     from public.admin_audit_log
     where action = 'denied.staff'$q$,
  'true',
  'T18b: rejected sensitive operation is recorded with trusted actor, result and timestamp'
);

select public._fst_err(
  'anon', null,
  $q$select public.admin_record_denied_attempt('staff', 'x', 'y')$q$,
  '42501',
  'T18c: anonymous callers cannot write denied-attempt records'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.admin_record_denied_attempt('not_a_module', 'x', 'y')$q$,
  '22023',
  'T18d: denied-attempt recorder accepts only whitelisted modules'
);

-- ---------------------------------------------------------------------------
-- E. WhatsApp contact lookups: suspension block and rate limiting
-- ---------------------------------------------------------------------------

select public._fst_ok(
  'authenticated', '99999999-9999-4999-8999-999999999901',
  $q$select public.admin_moderate_listing(
       (select id from public.listings where slug = 'fst-security-test-listing'),
       'published', 'Restored for contact lookup checks'
     )$q$,
  'E0: founder republishes the fixture listing before contact checks'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select * from public.listing_whatsapp_contact(
       (select id from public.listings where slug = 'fst-security-test-listing')
     )$q$,
  '42501',
  'E1: suspended accounts cannot retrieve seller WhatsApp contact details'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$select count(*)::text from public.listing_whatsapp_contact(
       (select id from public.listings where slug = 'fst-security-test-listing')
     )$q$,
  '1',
  'E2: legitimate signed-in buyer can still retrieve seller contact details'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (count(*) >= 1)::text from public.whatsapp_contact_requests
     where user_id = '99999999-9999-4999-8999-999999999906'$q$,
  'true',
  'E3: contact lookups are logged for rate limiting'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.whatsapp_contact_requests', 'SELECT')
       or has_table_privilege('authenticated', 'public.whatsapp_contact_requests', 'INSERT')
       or has_table_privilege('anon', 'public.whatsapp_contact_requests', 'SELECT')
     )::text$q$,
  'false',
  'E4: the contact request log has no client table access'
);

-- Fill the rate-limit window, then verify the next request is refused.
select public._fst_ok(
  'postgres', null,
  $q$insert into public.whatsapp_contact_requests (user_id, listing_id)
     select '99999999-9999-4999-8999-999999999906',
            (select id from public.listings where slug = 'fst-security-test-listing')
     from generate_series(1, 19)$q$,
  'E5: fixture fills the per-account contact request window'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999906',
  $q$select * from public.listing_whatsapp_contact(
       (select id from public.listings where slug = 'fst-security-test-listing')
     )$q$,
  '54000',
  'E6: contact lookups are rate-limited per account'
);

-- ---------------------------------------------------------------------------
-- F. Support (donation) announcement windows and persistence
-- ---------------------------------------------------------------------------

select public._fst_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.support_announcement_displays', 'INSERT')
       or has_table_privilege('authenticated', 'public.support_announcement_displays', 'UPDATE')
       or has_table_privilege('authenticated', 'public.support_announcement_displays', 'DELETE')
     )::text$q$,
  'false',
  'F1: announcement display tracking is not directly writable by clients'
);

select public._fst_err(
  'anon', null,
  $q$select * from public.support_announcement_displays$q$,
  '42501',
  'F2: anonymous users cannot read announcement tracking'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 08:59:00+00'
     ) ->> 'show'$q$,
  'false',
  'F3: announcement is not due before 09:00 Africa/Freetown'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 09:00:00+00'
     ) ->> 'show'$q$,
  'true',
  'F4: announcement is due at the 09:00 morning window'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 10:30:00+00'
     ) ->> 'show'$q$,
  'false',
  'F5: morning announcement is not shown twice for the same account'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999906',
       timestamptz '2026-12-19 09:05:00+00'
     ) ->> 'show'$q$,
  'true',
  'F6: tracking is per account'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 17:59:00+00'
     ) ->> 'show'$q$,
  'false',
  'F7: evening announcement is not due before 18:00'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 18:00:00+00'
     ) ->> 'show'$q$,
  'true',
  'F8: announcement is due at the 18:00 evening window'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-19 20:00:00+00'
     ) ->> 'show'$q$,
  'false',
  'F9: evening announcement is not repeated for the same account'
);

select public._fst_expect_scalar(
  'postgres', null,
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905',
       timestamptz '2026-12-20 09:00:00+00'
     ) ->> 'show'$q$,
  'true',
  'F10: announcement is due again on the next day morning window'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999907',
  $q$select ((public.claim_support_announcement() ->> 'show') in ('true', 'false'))::text
     from (select 1) s$q$,
  'true',
  'F11: signed-in account can call claim_support_announcement'
);

select public._fst_err(
  'anon', null,
  $q$select public.claim_support_announcement()$q$,
  '42501',
  'F12: anonymous callers cannot claim the announcement'
);

select public._fst_err(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select public.support_announcement_claim_internal(
       '99999999-9999-4999-8999-999999999905', now()
     )$q$,
  '42501',
  'F13: internal announcement helper is not callable by clients'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999905',
  $q$select (count(*) = 3)::text from public.support_announcement_displays$q$,
  'true',
  'F14: accounts can read only their own announcement display records'
);

select public._fst_expect_scalar(
  'authenticated', '99999999-9999-4999-8999-999999999907',
  $q$select count(*)::text from public.support_announcement_displays
     where user_id <> '99999999-9999-4999-8999-999999999907'$q$,
  '0',
  'F15: one account cannot read another account announcement records'
);

select count(*) as passed_checks from public._fst_results;

rollback;
