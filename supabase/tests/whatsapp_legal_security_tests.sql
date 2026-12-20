-- CITYMarket — WhatsApp contact lookup and policy acceptance security tests
-- Self-contained PGlite/PostgreSQL suite for
-- 20261221120000_whatsapp_ordering_legal_policies.sql.
-- Runs inside a transaction and rolls back every fixture.
-- Never run against production.

begin;

create table public._waltest_results (label text not null);
create table public._waltest_state (label text primary key, val text not null);

create or replace function public._waltest_claims(p_role text, p_uid uuid)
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

create or replace function public._waltest_exec_as(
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
  perform set_config('request.jwt.claims', public._waltest_claims(p_role, p_uid)::text, true);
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

create or replace function public._waltest_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._waltest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._waltest_results (label) values (p_label);
end;
$$;

create or replace function public._waltest_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._waltest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._waltest_results (label) values (p_label);
end;
$$;

create or replace function public._waltest_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._waltest_claims(p_role, p_uid)::text, true);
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

create or replace function public._waltest_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._waltest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._waltest_results (label) values (p_label);
end;
$$;

create or replace function public._waltest_assert(
  p_condition boolean, p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._waltest_results (label) values (p_label);
end;
$$;

create or replace function public._waltest_capture(p_label text, p_value text)
returns void
language sql
as $$
  insert into public._waltest_state (label, val) values (p_label, p_value)
  on conflict (label) do update set val = excluded.val;
$$;

create or replace function public._waltest_get_token()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.val from public._waltest_state s where s.label = 'visitor_token';
$$;

grant execute on function public._waltest_get_token() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Fixtures (created as database owner, then rolled back at the end)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('77777777-7777-4777-8777-777777777701', 'wa-seller@wa.test', 'authenticated', 'authenticated',
   '{"full_name":"WA Approved Seller"}'::jsonb),
  ('77777777-7777-4777-8777-777777777702', 'wa-pending@wa.test', 'authenticated', 'authenticated',
   '{"full_name":"WA Pending Seller"}'::jsonb),
  ('77777777-7777-4777-8777-777777777703', 'wa-buyer-one@wa.test', 'authenticated', 'authenticated',
   '{"full_name":"WA Buyer One","account_type":"customer"}'::jsonb),
  ('77777777-7777-4777-8777-777777777704', 'wa-buyer-two@wa.test', 'authenticated', 'authenticated',
   '{"full_name":"WA Buyer Two","account_type":"customer"}'::jsonb),
  ('77777777-7777-4777-8777-777777777705', 'wa-suspended@wa.test', 'authenticated', 'authenticated',
   '{"full_name":"WA Suspended Seller"}'::jsonb);

-- Approved seller with private verification details that must never leak.
insert into public.seller_profiles (
  user_id, seller_type, store_name, legal_name, contact_phone, city, area,
  description, business_address, business_category, verification_status,
  verified_at, district_id, locality_id, profile_photo_path,
  profile_photo_consent, onboarding_status
)
select '77777777-7777-4777-8777-777777777701', 'individual', 'WA Test Store',
       'Private Legal Name', '+23276000101', 'Freetown', 'Central',
       'Approved seller for WhatsApp contact tests.',
       '12 Private Business Street', 'Electronics', 'verified', now(),
       d.id, l.id, '77777777-7777-4777-8777-777777777701/selfie.jpg',
       true, 'approved'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- Pending (not approved) seller.
insert into public.seller_profiles (
  user_id, seller_type, store_name, legal_name, contact_phone, city, area,
  description, business_address, business_category, verification_status,
  district_id, locality_id
)
select '77777777-7777-4777-8777-777777777702', 'individual', 'WA Pending Store',
       'Pending Legal Name', '+23276000102', 'Freetown', 'East',
       'Pending seller for WhatsApp contact tests.',
       '14 Pending Street', 'Electronics', 'pending', d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- Seller whose account is suspended after approval.
insert into public.seller_profiles (
  user_id, seller_type, store_name, legal_name, contact_phone, city, area,
  description, business_address, business_category, verification_status,
  verified_at, district_id, locality_id, onboarding_status
)
select '77777777-7777-4777-8777-777777777705', 'individual', 'WA Suspended Store',
       'Suspended Legal Name', '+23276000105', 'Freetown', 'West',
       'Suspended seller for WhatsApp contact tests.',
       '16 Suspended Street', 'Electronics', 'verified', now(),
       d.id, l.id, 'approved'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.account_suspensions (user_id, reason)
values ('77777777-7777-4777-8777-777777777705', 'WhatsApp test suspension');

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '88888888-8888-4888-8888-888888888801', 'wa-public-listing',
       '77777777-7777-4777-8777-777777777701',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'WA public listing',
       'A publicly visible listing used by the WhatsApp contact tests.',
       150.00, 'New', d.id, l.id, 'Central', array['Test detail'],
       'published', 'WA Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '88888888-8888-4888-8888-888888888802', 'wa-unpublished-listing',
       '77777777-7777-4777-8777-777777777701',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'WA unpublished listing',
       'An unpublished listing that must not reveal seller contact details.',
       90.00, 'Used', d.id, l.id, 'Central', array['Test detail'],
       'unpublished', 'WA Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '88888888-8888-4888-8888-888888888803', 'wa-pending-listing',
       '77777777-7777-4777-8777-777777777702',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'WA pending seller listing',
       'A listing from a seller who is not approved yet.',
       45.00, 'New', d.id, l.id, 'East', array['Test detail'],
       'pending_onboarding', 'WA Pending Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '88888888-8888-4888-8888-888888888804', 'wa-suspended-listing',
       '77777777-7777-4777-8777-777777777705',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'WA suspended seller listing',
       'A listing from a suspended seller account.',
       75.00, 'New', d.id, l.id, 'West', array['Test detail'],
       'published', 'WA Suspended Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- ---------------------------------------------------------------------------
-- A. Schema, grants, RLS wiring and function hardening
-- ---------------------------------------------------------------------------

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select relrowsecurity::text from pg_catalog.pg_class
     where oid = 'public.policy_acceptances'::regclass$q$,
  'true',
  'A1: policy_acceptances has row level security enabled'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select relrowsecurity::text from pg_catalog.pg_class
     where oid = 'public.policy_visitor_acceptances'::regclass$q$,
  'true',
  'A2: policy_visitor_acceptances has row level security enabled'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('anon', 'public.policy_acceptances', 'SELECT')
       or has_table_privilege('anon', 'public.policy_acceptances', 'INSERT')
       or has_table_privilege('anon', 'public.policy_acceptances', 'UPDATE')
       or has_table_privilege('anon', 'public.policy_acceptances', 'DELETE')
     )::text$q$,
  'false',
  'A3: anon has no direct access to policy_acceptances'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.policy_acceptances', 'SELECT')
       and not has_table_privilege('authenticated', 'public.policy_acceptances', 'INSERT')
       and not has_table_privilege('authenticated', 'public.policy_acceptances', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.policy_acceptances', 'DELETE')
     )::text$q$,
  'true',
  'A4: authenticated users can only select policy_acceptances (no direct writes)'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('anon', 'public.policy_visitor_acceptances', 'SELECT')
       or has_table_privilege('anon', 'public.policy_visitor_acceptances', 'INSERT')
       or has_table_privilege('authenticated', 'public.policy_visitor_acceptances', 'SELECT')
       or has_table_privilege('authenticated', 'public.policy_visitor_acceptances', 'INSERT')
     )::text$q$,
  'false',
  'A5: anon and authenticated have no direct access to visitor acceptances'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('service_role', 'public.policy_acceptances', 'SELECT')
       and has_table_privilege('service_role', 'public.policy_visitor_acceptances', 'SELECT')
     )::text$q$,
  'true',
  'A6: service_role can read policy acceptance tables'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select terms_version || '|' || privacy_version || '|' || policy_revision
     from public.policy_versions()$q$,
  '1.0|1.0|2026-12-18',
  'A7: current policy versions are published consistently'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%'
     )::text
     from pg_catalog.pg_proc p
     where p.oid = 'public.accept_current_policies(text,text)'::regprocedure$q$,
  'true',
  'A8: accept_current_policies is SECURITY DEFINER with a fixed search_path'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%'
     )::text
     from pg_catalog.pg_proc p
     where p.oid = 'public.accept_policies_as_visitor(text,text)'::regprocedure$q$,
  'true',
  'A9: accept_policies_as_visitor is SECURITY DEFINER with a fixed search_path'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%'
     )::text
     from pg_catalog.pg_proc p
     where p.oid = 'public.visitor_policy_acceptance_status(text)'::regprocedure$q$,
  'true',
  'A10: visitor_policy_acceptance_status is SECURITY DEFINER with a fixed search_path'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%'
     )::text
     from pg_catalog.pg_proc p
     where p.oid = 'public.listing_whatsapp_contact(uuid)'::regprocedure$q$,
  'true',
  'A11: listing_whatsapp_contact is SECURITY DEFINER with a fixed search_path'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       pg_get_function_result('public.listing_whatsapp_contact(uuid)'::regprocedure) like '%contact_phone%'
       and pg_get_function_result('public.listing_whatsapp_contact(uuid)'::regprocedure) like '%store_name%'
       and pg_get_function_result('public.listing_whatsapp_contact(uuid)'::regprocedure) not like '%legal_name%'
       and pg_get_function_result('public.listing_whatsapp_contact(uuid)'::regprocedure) not like '%business_address%'
       and pg_get_function_result('public.listing_whatsapp_contact(uuid)'::regprocedure) not like '%profile_photo%'
     )::text$q$,
  'true',
  'A12: listing_whatsapp_contact exposes only listing, seller, store name and contact phone'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       not has_function_privilege('anon', 'public.accept_current_policies(text,text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.accept_current_policies(text,text)', 'EXECUTE')
     )::text$q$,
  'true',
  'A13: only signed-in users can execute accept_current_policies'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       not has_function_privilege('anon', 'public.listing_whatsapp_contact(uuid)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.listing_whatsapp_contact(uuid)', 'EXECUTE')
     )::text$q$,
  'true',
  'A14: only signed-in users can execute listing_whatsapp_contact'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('anon', 'public.accept_policies_as_visitor(text,text)', 'EXECUTE')
       and has_function_privilege('anon', 'public.visitor_policy_acceptance_status(text)', 'EXECUTE')
     )::text$q$,
  'true',
  'A15: visitors can execute the visitor policy acceptance functions'
);

-- ---------------------------------------------------------------------------
-- B. Registered-user policy acceptance
-- ---------------------------------------------------------------------------

select public._waltest_err(
  'anon', null,
  $q$select * from public.accept_current_policies('1.0', '1.0')$q$,
  '42501',
  'B1: anonymous visitors cannot record a user acceptance'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.accept_current_policies('0.9', '1.0')$q$,
  '22023',
  'B2: acceptance with a stale Terms version is rejected'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.accept_current_policies('1.0', '0.9')$q$,
  '22023',
  'B3: acceptance with a stale Privacy version is rejected'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.accept_current_policies(null, null)$q$,
  '22023',
  'B4: acceptance without versions is rejected'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.policy_acceptances$q$,
  '0',
  'B5: rejected acceptance attempts leave no records'
);

select public._waltest_ok(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.accept_current_policies('1.0', '1.0')$q$,
  'B6: signed-in buyer can accept the current policies'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select user_id::text || '|' || terms_version || '|' || privacy_version || '|' || policy_revision || '|' || acceptance_status
     from public.policy_acceptances
     where user_id = '77777777-7777-4777-8777-777777777703'$q$,
  '77777777-7777-4777-8777-777777777703|1.0|1.0|2026-12-18|accepted',
  'B7: acceptance record stores user, versions, revision and status'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (accepted_at > now() - interval '5 minutes')::text
     from public.policy_acceptances
     where user_id = '77777777-7777-4777-8777-777777777703'$q$,
  'true',
  'B8: acceptance record stores a server timestamp'
);

select public._waltest_capture(
  'b1_accepted_at',
  public._waltest_scalar(
    'postgres', null,
    $q$select accepted_at::text from public.policy_acceptances
       where user_id = '77777777-7777-4777-8777-777777777703'$q$,
    'B9a: read stored acceptance timestamp'
  )
);

select public._waltest_ok(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.accept_current_policies(' 1.0 ', '1.0')$q$,
  'B9b: repeated acceptance with the current version (trimmed) succeeds'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text || '|' ||
       (bool_and(accepted_at::text = (select val from public._waltest_state where label = 'b1_accepted_at')))::text
     from public.policy_acceptances
     where user_id = '77777777-7777-4777-8777-777777777703'$q$,
  '1|true',
  'B9c: repeated acceptance is idempotent and keeps the original timestamp'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text || '|' || min(terms_version) || '|' || min(privacy_version)
     from public.policy_acceptances$q$,
  '1|1.0|1.0',
  'B10: buyer can read their own acceptance record through RLS'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777704',
  $q$select count(*)::text from public.policy_acceptances$q$,
  '0',
  'B11: another user cannot see this buyer''s acceptance record'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777704',
  $q$insert into public.policy_acceptances (user_id, terms_version, privacy_version, policy_revision)
     values ('77777777-7777-4777-8777-777777777704', '1.0', '1.0', '2026-12-18')$q$,
  '42501',
  'B12: users cannot insert acceptance rows directly'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$update public.policy_acceptances set accepted_at = now() - interval '1 year'$q$,
  '42501',
  'B13: users cannot alter their own acceptance row directly'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$delete from public.policy_acceptances$q$,
  '42501',
  'B14: users cannot delete acceptance rows directly'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$insert into public.policy_acceptances (user_id, terms_version, privacy_version, policy_revision)
     values ('77777777-7777-4777-8777-777777777704', '1.0', '1.0', '2026-12-18')$q$,
  '42501',
  'B15: a user cannot insert an acceptance for another user'
);

select public._waltest_err(
  'anon', null,
  $q$select * from public.policy_acceptances$q$,
  '42501',
  'B16: anonymous visitors cannot read policy acceptances'
);

select public._waltest_ok(
  'authenticated', '77777777-7777-4777-8777-777777777704',
  $q$select * from public.accept_current_policies('1.0', '1.0')$q$,
  'B17: second buyer accepts the current policies'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text || '|' ||
       (bool_and(accepted_at::text = (select val from public._waltest_state where label = 'b1_accepted_at')))::text
     from public.policy_acceptances
     where user_id = '77777777-7777-4777-8777-777777777703'$q$,
  '1|true',
  'B18: another user''s acceptance call cannot modify this buyer''s record'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777704',
  $q$select count(*)::text from public.policy_acceptances$q$,
  '1',
  'B19: each user only sees their own single acceptance record'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text from public.policy_acceptances
     where terms_version = '1.0' and privacy_version = '1.0' and acceptance_status = 'accepted'$q$,
  '1',
  'B20: acceptance persists across a fresh request context (logout/login)'
);

-- A user with only an older acceptance must accept the current version again.
insert into public.policy_acceptances (
  user_id, terms_version, privacy_version, policy_revision,
  acceptance_status, accepted_at
) values (
  '77777777-7777-4777-8777-777777777702', '0.9', '0.9', '2025-01-01',
  'accepted', now() - interval '30 days'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777702',
  $q$select count(*)::text from public.policy_acceptances
     where terms_version = '1.0' and privacy_version = '1.0'$q$,
  '0',
  'B21: an older policy acceptance does not satisfy the current version'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777702',
  $q$select count(*)::text from public.policy_acceptances$q$,
  '1',
  'B22: the older acceptance remains visible as history'
);

select public._waltest_ok(
  'authenticated', '77777777-7777-4777-8777-777777777702',
  $q$select * from public.accept_current_policies('1.0', '1.0')$q$,
  'B23: user with an old acceptance can accept the current version'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777702',
  $q$select count(*)::text || '|' || (bool_or(terms_version = '1.0' and accepted_at is not null))::text
        || '|' || (count(*) filter (where terms_version = '0.9'))::text
     from public.policy_acceptances$q$,
  '2|true|1',
  'B24: renewed acceptance adds a new current record and keeps history'
);

-- Deleting the account removes its acceptance records (cascade).
select public._waltest_ok(
  'authenticated', '77777777-7777-4777-8777-777777777704',
  $q$select 1$q$,
  'B25: buyer two account exists before cascade check'
);

select public._waltest_ok(
  'postgres', null,
  $q$delete from auth.users where id = '77777777-7777-4777-8777-777777777704'$q$,
  'B26: deleting a user account succeeds even with acceptance records'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.policy_acceptances
     where user_id = '77777777-7777-4777-8777-777777777704'$q$,
  '0',
  'B27: acceptance records are removed with the user account'
);

-- ---------------------------------------------------------------------------
-- C. Visitor policy acceptance
-- ---------------------------------------------------------------------------

select public._waltest_err(
  'anon', null,
  $q$select * from public.accept_policies_as_visitor('0.9', '1.0')$q$,
  '22023',
  'C1: visitor acceptance with a stale version is rejected'
);

select public._waltest_capture(
  'visitor_token',
  public._waltest_scalar(
    'anon', null,
    $q$select visitor_token from public.accept_policies_as_visitor('1.0', '1.0')$q$,
    'C2: visitor can accept the current policies'
  )
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (val ~ '^[0-9a-f]{64}$')::text from public._waltest_state
     where label = 'visitor_token'$q$,
  'true',
  'C3: visitor token is a 256-bit random hex token'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text || '|' || min(terms_version) || '|' || min(privacy_version)
        || '|' || min(policy_revision) || '|' || min(acceptance_status)
     from public.policy_visitor_acceptances$q$,
  '1|1.0|1.0|2026-12-18|accepted',
  'C4: visitor acceptance is stored with versions, revision and status'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (token_hash = encode(sha256(convert_to((select val from public._waltest_state where label = 'visitor_token'), 'UTF8')), 'hex'))::text
     from public.policy_visitor_acceptances$q$,
  'true',
  'C5: only the SHA-256 hash of the visitor token is stored'
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select exists(
       select 1 from public.policy_visitor_acceptances
       where token_hash = (select val from public._waltest_state where label = 'visitor_token')
     )::text$q$,
  'false',
  'C6: the raw visitor token is never stored'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text || '|' || terms_version || '|' || privacy_version || '|' || policy_revision
     from public.visitor_policy_acceptance_status(public._waltest_get_token())$q$,
  'true|1.0|1.0|2026-12-18',
  'C7: visitor token validates against the current policy versions'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text || '|' || coalesce(terms_version, 'null') || '|' || coalesce(policy_revision, 'null')
     from public.visitor_policy_acceptance_status('0000000000000000000000000000000000000000000000000000000000000000')$q$,
  'false|null|null',
  'C8: unknown visitor token is reported as not accepted'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text from public.visitor_policy_acceptance_status(public._waltest_get_token() || '0')$q$,
  'false',
  'C9: tampered visitor token is rejected'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text || '|' || (accepted_at is not null)::text
     from public.visitor_policy_acceptance_status('')$q$,
  'false|false',
  'C10: empty visitor token is rejected'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text from public.visitor_policy_acceptance_status(null)$q$,
  'false',
  'C11: null visitor token is rejected'
);

select public._waltest_err(
  'anon', null,
  $q$select * from public.policy_visitor_acceptances$q$,
  '42501',
  'C12: anonymous visitors cannot read visitor acceptance rows'
);

select public._waltest_err(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select * from public.policy_visitor_acceptances$q$,
  '42501',
  'C13: signed-in users cannot read visitor acceptance rows directly'
);

select public._waltest_err(
  'anon', null,
  $q$insert into public.policy_visitor_acceptances (token_hash, terms_version, privacy_version, policy_revision)
     values (repeat('a', 64), '1.0', '1.0', '2026-12-18')$q$,
  '42501',
  'C14: visitors cannot forge visitor acceptance rows directly'
);

select public._waltest_err(
  'anon', null,
  $q$update public.policy_visitor_acceptances set acceptance_status = 'withdrawn'$q$,
  '42501',
  'C15: visitors cannot update visitor acceptance rows'
);

select public._waltest_err(
  'anon', null,
  $q$delete from public.policy_visitor_acceptances$q$,
  '42501',
  'C16: visitors cannot delete visitor acceptance rows'
);

-- A visitor acceptance for an older policy version is not valid today.
insert into public.policy_visitor_acceptances (
  token_hash, terms_version, privacy_version, policy_revision
) values (
  encode(sha256(convert_to('legacy-visitor-token', 'UTF8')), 'hex'),
  '0.9', '0.9', '2025-01-01'
);

select public._waltest_expect_scalar(
  'anon', null,
  $q$select valid::text from public.visitor_policy_acceptance_status('legacy-visitor-token')$q$,
  'false',
  'C17: a visitor acceptance for an older policy version is no longer valid'
);

select public._waltest_capture(
  'visitor_token_two',
  public._waltest_scalar(
    'anon', null,
    $q$select visitor_token from public.accept_policies_as_visitor('1.0', '1.0')$q$,
    'C18: a second visitor acceptance can be recorded'
  )
);

select public._waltest_expect_scalar(
  'postgres', null,
  $q$select (
       (select val from public._waltest_state where label = 'visitor_token')
       <> (select val from public._waltest_state where label = 'visitor_token_two')
       and (select count(*) from public.policy_visitor_acceptances) = 3
     )::text$q$,
  'true',
  'C19: each visitor acceptance gets a distinct token'
);

-- ---------------------------------------------------------------------------
-- D. WhatsApp seller contact lookup
-- ---------------------------------------------------------------------------

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select seller_id::text || '|' || store_name || '|' || contact_phone
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888801')$q$,
  '77777777-7777-4777-8777-777777777701|WA Test Store|+23276000101',
  'D1: buyer gets the correct seller contact for a public listing'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select listing_id::text
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888801')$q$,
  '88888888-8888-4888-8888-888888888801',
  'D2: contact lookup returns the requested listing id'
);

select public._waltest_err(
  'anon', null,
  $q$select * from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888801')$q$,
  '42501',
  'D3: anonymous visitors cannot call the seller contact lookup'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select (public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888801') is not null)::text$q$,
  'true',
  'D4: public listing lookup returns a row (sanity check)'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888802')$q$,
  '0',
  'D5: unpublished listing does not reveal seller contact details'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888803')$q$,
  '0',
  'D6: listing from a not-yet-approved seller does not reveal contact details'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888804')$q$,
  '0',
  'D7: suspended seller listing does not reveal contact details'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text
     from public.listing_whatsapp_contact('88888888-8888-4888-8888-888888888899')$q$,
  '0',
  'D8: unknown listing id returns no seller contact'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text
     from public.listing_whatsapp_contact(null)$q$,
  '0',
  'D9: null listing id returns no seller contact'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text from public.seller_profiles$q$,
  '0',
  'D10: buyers still cannot read seller_profiles directly (RLS unchanged)'
);

select public._waltest_err(
  'anon', null,
  $q$select * from public.seller_profiles$q$,
  '42501',
  'D11: anonymous visitors still cannot read seller_profiles'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text from public.listing_photos
     where listing_id = '88888888-8888-4888-8888-888888888802'$q$,
  '0',
  'D12: non-public listing photos remain hidden'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text from public.listings
     where id in ('88888888-8888-4888-8888-888888888802',
                  '88888888-8888-4888-8888-888888888803',
                  '88888888-8888-4888-8888-888888888804')$q$,
  '0',
  'D13: non-public listings remain hidden from buyers through RLS'
);

select public._waltest_expect_scalar(
  'authenticated', '77777777-7777-4777-8777-777777777703',
  $q$select count(*)::text from public.listings
     where id = '88888888-8888-4888-8888-888888888801'$q$,
  '1',
  'D14: public listing remains readable for WhatsApp order details'
);

select count(*) as passed_checks from public._waltest_results;

rollback;
