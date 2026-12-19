-- CITYMarket — favourites security tests
-- Self-contained PGlite/PostgreSQL suite for 20261220120000_favourites.sql.
-- Runs inside a transaction and rolls back every fixture.
-- Never run against production.

begin;

create table public._favtest_results (label text not null);

create or replace function public._favtest_claims(p_role text, p_uid uuid)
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

create or replace function public._favtest_exec_as(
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
  perform set_config('request.jwt.claims', public._favtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._favtest_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._favtest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._favtest_results (label) values (p_label);
end;
$$;

create or replace function public._favtest_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._favtest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._favtest_results (label) values (p_label);
end;
$$;

create or replace function public._favtest_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._favtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._favtest_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._favtest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._favtest_results (label) values (p_label);
end;
$$;

create or replace function public._favtest_assert(
  p_condition boolean, p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._favtest_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (created as database owner, then rolled back at the end)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('55555555-5555-4555-8555-555555555501', 'approved-seller@fav.test', 'authenticated', 'authenticated',
   '{"full_name":"Approved Seller"}'::jsonb),
  ('55555555-5555-4555-8555-555555555502', 'pending-seller@fav.test', 'authenticated', 'authenticated',
   '{"full_name":"Pending Seller"}'::jsonb),
  ('55555555-5555-4555-8555-555555555503', 'buyer-one@fav.test', 'authenticated', 'authenticated',
   '{"full_name":"Buyer One","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555504', 'buyer-two@fav.test', 'authenticated', 'authenticated',
   '{"full_name":"Buyer Two","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555505', 'suspended-buyer@fav.test', 'authenticated', 'authenticated',
   '{"full_name":"Suspended Buyer","account_type":"customer"}'::jsonb);

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select '55555555-5555-4555-8555-555555555501', 'individual', 'Fav Test Store', '076000101',
       'Freetown', 'Central', 'Approved seller for favourites tests.',
       'verified', now(), d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- The sync trigger promotes a 'verified' seller to onboarding_status 'approved'.

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, district_id, locality_id
)
select '55555555-5555-4555-8555-555555555502', 'individual', 'Fav Pending Store', '076000102',
       'Freetown', 'East', 'Pending seller for favourites tests.',
       'pending', d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '66666666-6666-4666-8666-666666666601', 'fav-public-listing',
       '55555555-5555-4555-8555-555555555501',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'Favourites public listing',
       'A publicly visible listing used by the favourites security tests.',
       150.00, 'New', d.id, l.id, 'Central', array['Test detail'],
       'published', 'Fav Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '66666666-6666-4666-8666-666666666602', 'fav-unpublished-listing',
       '55555555-5555-4555-8555-555555555501',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'Favourites hidden listing',
       'An unpublished listing that buyers must not be able to favourite.',
       90.00, 'Used', d.id, l.id, 'Central', array['Test detail'],
       'unpublished', 'Fav Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '66666666-6666-4666-8666-666666666603', 'fav-removed-listing',
       '55555555-5555-4555-8555-555555555501',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'Favourites removed listing',
       'A removed listing that buyers must not be able to favourite.',
       60.00, 'Used', d.id, l.id, 'Central', array['Test detail'],
       'removed', 'Fav Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '66666666-6666-4666-8666-666666666604', 'fav-pending-seller-listing',
       '55555555-5555-4555-8555-555555555502',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'Favourites pending seller listing',
       'A listing from a seller who is not approved yet.',
       45.00, 'New', d.id, l.id, 'East', array['Test detail'],
       'pending_onboarding', 'Fav Pending Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select '66666666-6666-4666-8666-666666666605', 'fav-cascade-listing',
       '55555555-5555-4555-8555-555555555501',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       'Favourites cascade listing',
       'A second public listing used to check account deletion cleanup.',
       210.00, 'New', d.id, l.id, 'Central', array['Test detail'],
       'published', 'Fav Test Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- Suspended buyer account.
insert into public.account_suspensions (user_id, reason)
values ('55555555-5555-4555-8555-555555555505', 'Favourites test suspension');

-- ---------------------------------------------------------------------------
-- A. Schema, grants and RLS wiring
-- ---------------------------------------------------------------------------

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select relrowsecurity::text from pg_catalog.pg_class
     where oid = 'public.favourites'::regclass$q$,
  'true',
  'A1: favourites table has row level security enabled'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('anon', 'public.favourites', 'SELECT')
       or has_table_privilege('anon', 'public.favourites', 'INSERT')
       or has_table_privilege('anon', 'public.favourites', 'DELETE')
     )::text$q$,
  'false',
  'A2: anon has no access to favourites'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.favourites', 'SELECT')
       and has_column_privilege('authenticated', 'public.favourites', 'user_id', 'INSERT')
       and has_column_privilege('authenticated', 'public.favourites', 'listing_id', 'INSERT')
       and has_table_privilege('authenticated', 'public.favourites', 'DELETE')
     )::text$q$,
  'true',
  'A3: authenticated users can select, insert and delete favourites'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_column_privilege('authenticated', 'public.favourites', 'created_at', 'INSERT')
       or has_column_privilege('authenticated', 'public.favourites', 'id', 'INSERT')
     )::text$q$,
  'false',
  'A4: authenticated users cannot set server-managed favourites columns on insert'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_column_privilege('authenticated', 'public.favourites', 'user_id', 'UPDATE')
       or has_column_privilege('authenticated', 'public.favourites', 'listing_id', 'UPDATE')
     )::text$q$,
  'false',
  'A5: favourites rows cannot be updated by authenticated users'
);

-- ---------------------------------------------------------------------------
-- B. Anonymous access
-- ---------------------------------------------------------------------------

select public._favtest_err(
  'anon', null,
  $q$select * from public.favourites$q$,
  '42501',
  'B1: anonymous visitors cannot read favourites'
);

select public._favtest_err(
  'anon', null,
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555503',
             '66666666-6666-4666-8666-666666666601')$q$,
  '42501',
  'B2: anonymous visitors cannot add favourites'
);

-- ---------------------------------------------------------------------------
-- C. Buyers can only manage their own favourites
-- ---------------------------------------------------------------------------

select public._favtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555503',
             '66666666-6666-4666-8666-666666666601')$q$,
  'C1: buyer can favourite a public listing'
);

select public._favtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$select count(*)::text from public.favourites$q$,
  '1',
  'C2: buyer sees their own favourite'
);

select public._favtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$select count(*)::text from public.favourites$q$,
  '0',
  'C3: another buyer cannot see the first buyer''s favourites'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$update public.favourites
     set listing_id = '66666666-6666-4666-8666-666666666602'$q$,
  '42501',
  'C4: buyers cannot update favourite rows'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555503',
             '66666666-6666-4666-8666-666666666601')$q$,
  '42501',
  'C5: buyer cannot add a favourite on behalf of another user'
);

select public._favtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$with removed as (
       delete from public.favourites
       where listing_id = '66666666-6666-4666-8666-666666666601'
       returning 1
     )
     select count(*)::text from removed$q$,
  '0',
  'C6: buyer cannot delete another buyer''s favourite'
);

select public._favtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$select count(*)::text from public.favourites$q$,
  '1',
  'C7: first buyer''s favourite is still present after the other buyer''s delete attempt'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555503',
             '66666666-6666-4666-8666-666666666601')$q$,
  '23505',
  'C8: the same listing cannot be favourited twice by the same buyer'
);

-- ---------------------------------------------------------------------------
-- D. Only publicly visible listings can be favourited
-- ---------------------------------------------------------------------------

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555504',
             '66666666-6666-4666-8666-666666666602')$q$,
  '42501',
  'D1: unpublished listing cannot be favourited'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555504',
             '66666666-6666-4666-8666-666666666603')$q$,
  '42501',
  'D2: removed listing cannot be favourited'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555504',
             '66666666-6666-4666-8666-666666666604')$q$,
  '42501',
  'D3: listing from a not-yet-approved seller cannot be favourited'
);

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555504',
             '66666666-6666-4666-8666-666666666699')$q$,
  '42501',
  'D4: non-existent listing cannot be favourited'
);

-- ---------------------------------------------------------------------------
-- E. Suspended accounts cannot add favourites
-- ---------------------------------------------------------------------------

select public._favtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555505',
             '66666666-6666-4666-8666-666666666601')$q$,
  '42501',
  'E1: suspended buyer cannot add a favourite'
);

-- ---------------------------------------------------------------------------
-- F. Removing favourites and cascade cleanup
-- ---------------------------------------------------------------------------

select public._favtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$delete from public.favourites
     where listing_id = '66666666-6666-4666-8666-666666666601'$q$,
  'F1: buyer can remove their own favourite'
);

select public._favtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$select count(*)::text from public.favourites$q$,
  '0',
  'F2: favourite is gone after removal'
);

select public._favtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555503',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555503',
             '66666666-6666-4666-8666-666666666601')$q$,
  'F3: buyer can favourite a listing again after removing it'
);

select public._favtest_ok(
  'postgres', null,
  $q$delete from public.listings
     where id = '66666666-6666-4666-8666-666666666601'$q$,
  'F4: deleting a listing succeeds even when it is favourited'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.favourites
     where listing_id = '66666666-6666-4666-8666-666666666601'$q$,
  '0',
  'F5: favourites are removed automatically when the listing is deleted'
);

select public._favtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$insert into public.favourites (user_id, listing_id)
     values ('55555555-5555-4555-8555-555555555504',
             '66666666-6666-4666-8666-666666666605')$q$,
  'F6: second buyer favourites the cascade listing'
);

select public._favtest_ok(
  'postgres', null,
  $q$delete from auth.users
     where id = '55555555-5555-4555-8555-555555555504'$q$,
  'F7: deleting a buyer account succeeds even with favourites'
);

select public._favtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.favourites
     where user_id = '55555555-5555-4555-8555-555555555504'$q$,
  '0',
  'F8: favourites are removed automatically when the buyer account is deleted'
);

select count(*) as passed_checks from public._favtest_results;

rollback;
