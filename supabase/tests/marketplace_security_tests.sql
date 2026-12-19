-- Salone Market — automated marketplace security tests
-- Covers the locations, categories and listings migrations (Stage 1 + Stage 2).
--
-- Runs inside a transaction and rolls back all fixtures and helper objects.
-- Intended for a disposable/local PostgreSQL database (see
-- scripts/run-sql-tests.mjs, which uses ephemeral PGlite). It never weakens
-- RLS, never leaves test data behind, and must not be run against production.
--
-- Every assertion raises on failure; the final result lists passed checks.

begin;

create table public._pgtest_results (label text not null);

create or replace function public._pgtest_claims(p_role text, p_uid uuid)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object('role', case when p_role = 'postgres' then 'authenticated' else p_role end)
    || case
         when p_uid is null then '{}'::jsonb
         else jsonb_build_object(
           'sub', p_uid::text,
           'email', 'test-' || p_uid::text || '@example.test'
         )
       end;
$$;

create or replace function public._pgtest_exec_as(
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
  perform set_config(
    'request.jwt.claims',
    public._pgtest_claims(p_role, p_uid)::text,
    true
  );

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

create or replace function public._pgtest_ok(
  p_role text,
  p_uid uuid,
  p_sql text,
  p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._pgtest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._pgtest_results (label) values (p_label);
end;
$$;

create or replace function public._pgtest_err(
  p_role text,
  p_uid uuid,
  p_sql text,
  p_state text,
  p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._pgtest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._pgtest_results (label) values (p_label);
end;
$$;

create or replace function public._pgtest_scalar(
  p_role text,
  p_uid uuid,
  p_sql text,
  p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config(
    'request.jwt.claims',
    public._pgtest_claims(p_role, p_uid)::text,
    true
  );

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

create or replace function public._pgtest_expect_scalar(
  p_role text,
  p_uid uuid,
  p_sql text,
  p_expected text,
  p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._pgtest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._pgtest_results (label) values (p_label);
end;
$$;

create or replace function public._pgtest_assert(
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
  insert into public._pgtest_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (created as database owner, then rolled back at the end)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111101', 'founder@test.local', 'authenticated', 'authenticated', '{"full_name":"Founder Test"}'::jsonb),
  ('11111111-1111-4111-8111-111111111102', 'seller-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Seller A Test"}'::jsonb),
  ('11111111-1111-4111-8111-111111111103', 'seller-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Seller B Test"}'::jsonb),
  ('11111111-1111-4111-8111-111111111104', 'seller-pending@test.local', 'authenticated', 'authenticated', '{"full_name":"Seller Pending Test"}'::jsonb),
  ('11111111-1111-4111-8111-111111111105', 'customer@test.local', 'authenticated', 'authenticated', '{"full_name":"Customer Test"}'::jsonb),
  ('11111111-1111-4111-8111-111111111106', 'seller-suspended@test.local', 'authenticated', 'authenticated', '{"full_name":"Seller Suspended Test"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('11111111-1111-4111-8111-111111111101', 'founder');

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select '11111111-1111-4111-8111-111111111102', 'individual', 'A Store', '076000001',
       'Freetown', 'Central', 'Verified seller A store description for tests.',
       'verified', now(), d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select '11111111-1111-4111-8111-111111111103', 'individual', 'B Store', '076000002',
       'Freetown', 'West', 'Verified seller B store description for tests.',
       'verified', now(), d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select '11111111-1111-4111-8111-111111111104', 'individual', 'Pending Store', '076000003',
       'Freetown', 'East', 'Pending seller store description for tests.',
       'pending', null, d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select '11111111-1111-4111-8111-111111111106', 'individual', 'Suspended Store', '076000004',
       'Freetown', 'East', 'Suspended seller store description for tests.',
       'suspended', null, d.id, l.id
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222201', 'test-listing-one',
       '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       (select id from public.categories where slug = 'laptops-computers'),
       'Verified listing one',
       'A complete description for the first verified test listing.',
       1200.00, 'New', d.id, l.id, 'Central', array['Warranty', 'Pickup available'],
       'published', 'A Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222202', 'test-listing-two',
       '11111111-1111-4111-8111-111111111103',
       (select id from public.categories where slug = 'fashion' and parent_id is null),
       null,
       'Verified listing two',
       'A complete description for the second verified test listing.',
       45.50, 'Used', d.id, l.id, 'West', array['Lightly used'],
       'published', 'B Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222203', 'test-listing-three',
       '11111111-1111-4111-8111-111111111106',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       (select id from public.categories where slug = 'laptops-computers'),
       'Suspended seller listing',
       'A listing that existed before the seller was suspended by staff.',
       300.00, 'New', d.id, l.id, 'East', array['Test detail'],
       'published', 'Suspended Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222204', 'test-listing-four',
       '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null,
       'Removed seller listing',
       'A listing that was removed by marketplace staff for policy reasons.',
       99.00, 'Used', d.id, l.id, 'Central', array['Test detail'],
       'removed', 'A Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222205', 'test-listing-five',
       '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null,
       'Unpublished seller listing',
       'An unpublished listing that must never be exposed to public visitors.',
       75.00, 'Used', d.id, l.id, 'Central', array['Test detail'],
       'unpublished', 'A Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

create table public._pgtest_ids (key text primary key, id uuid not null);
grant select on table public._pgtest_ids to anon, authenticated, service_role;

insert into public._pgtest_ids (key, id) values
  ('district_western_urban', (select id from public.districts where slug = 'western-urban')),
  ('district_kailahun', (select id from public.districts where slug = 'kailahun')),
  ('district_bo', (select id from public.districts where slug = 'bo')),
  ('locality_freetown', (
    select l.id
    from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'western-urban' and l.slug = 'freetown'
  )),
  ('locality_kailahun', (
    select l.id
    from public.localities l
    where l.district_id = (select id from public.districts where slug = 'kailahun')
      and l.slug = 'kailahun'
  )),
  ('category_electronics', (
    select id from public.categories where slug = 'electronics' and parent_id is null
  )),
  ('category_fashion', (
    select id from public.categories where slug = 'fashion' and parent_id is null
  )),
  ('category_laptops', (
    select id from public.categories where slug = 'laptops-computers'
  )),
  ('category_mens_clothing', (
    select id from public.categories where slug = 'mens-clothing'
  )),
  ('category_food_groceries', (
    select id from public.categories where slug = 'food-groceries' and parent_id is null
  ));

-- ---------------------------------------------------------------------------
-- 1. Schema, seed counts, RLS and least-privilege checks
-- ---------------------------------------------------------------------------

select public._pgtest_assert(
  (select count(*) from public.districts) = 16,
  'seed: 16 districts'
);
select public._pgtest_assert(
  (select count(*) from public.localities) = 285,
  'seed: 285 localities'
);
select public._pgtest_assert(
  (select count(*) from public.categories where parent_id is null) = 17,
  'seed: 17 top-level categories'
);
select public._pgtest_assert(
  (select count(*) from public.categories where parent_id is not null) = 46,
  'seed: 46 subcategories'
);

select public._pgtest_assert(
  (select bool_and(c.relrowsecurity) from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('districts', 'localities', 'categories', 'category_suggestions', 'listings')),
  'rls enabled on all new marketplace tables'
);

select public._pgtest_assert(
  not has_column_privilege('anon', 'public.localities', 'created_by', 'SELECT')
  and not has_column_privilege('authenticated', 'public.localities', 'created_by', 'SELECT')
  and not has_column_privilege('anon', 'public.categories', 'created_by', 'SELECT')
  and not has_column_privilege('authenticated', 'public.categories', 'created_by', 'SELECT'),
  'created_by omitted from public/anonymous selectable columns'
);

select public._pgtest_assert(
  not has_table_privilege('anon', 'public.districts', 'INSERT')
  and not has_table_privilege('authenticated', 'public.districts', 'INSERT')
  and not has_table_privilege('authenticated', 'public.districts', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.districts', 'DELETE')
  and not has_table_privilege('authenticated', 'public.localities', 'INSERT')
  and not has_table_privilege('authenticated', 'public.localities', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.localities', 'DELETE')
  and not has_table_privilege('authenticated', 'public.categories', 'INSERT')
  and not has_table_privilege('authenticated', 'public.categories', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.categories', 'DELETE'),
  'authenticated has no direct insert/update/delete grants on locations/categories'
);

select public._pgtest_assert(
  has_table_privilege('authenticated', 'public.listings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.listings', 'DELETE')
  and has_any_column_privilege('authenticated', 'public.listings', 'INSERT')
  and has_any_column_privilege('authenticated', 'public.listings', 'UPDATE')
  and not has_table_privilege('anon', 'public.listings', 'INSERT')
  and not has_table_privilege('anon', 'public.listings', 'UPDATE')
  and not has_table_privilege('anon', 'public.listings', 'DELETE')
  and not has_table_privilege('anon', 'public.category_suggestions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.category_suggestions', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.category_suggestions', 'DELETE'),
  'least-privilege grants on listings and category suggestions'
);

select public._pgtest_assert(
  not has_function_privilege('anon', 'public.admin_create_category(text,text,text,text,uuid,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_update_category(uuid,text,text,text,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_set_category_active(uuid,boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_review_category_suggestion(uuid,text,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_create_locality(uuid,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_update_locality(uuid,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.admin_set_locality_active(uuid,boolean)', 'EXECUTE'),
  'anon cannot execute founder admin RPCs'
);

select public._pgtest_assert(
  (select bool_and(
     p.prosecdef
     and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
   )
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'admin_create_locality', 'admin_update_locality', 'admin_set_locality_active',
       'admin_create_category', 'admin_update_category', 'admin_set_category_active',
       'admin_review_category_suggestion', 'category_is_public', 'is_founder',
       'listing_is_public', 'guard_listing_write', 'guard_category_hierarchy',
       'guard_locality_district', 'sync_listing_seller_snapshot'
     )),
  'all privileged/helper functions are SECURITY DEFINER with fixed empty search_path'
);

-- ---------------------------------------------------------------------------
-- 2. Existing accounts are preserved and legacy fields keep working
-- ---------------------------------------------------------------------------

select public._pgtest_assert(
  (select count(*) from public.profiles
   where id in (
     '11111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111102',
     '11111111-1111-4111-8111-111111111103', '11111111-1111-4111-8111-111111111104',
     '11111111-1111-4111-8111-111111111105', '11111111-1111-4111-8111-111111111106'
   )) = 6,
  'auth users still receive profiles automatically'
);

select public._pgtest_assert(
  (select city = 'Freetown' and area = 'Central' and store_name = 'A Store'
   from public.seller_profiles
   where user_id = '11111111-1111-4111-8111-111111111102'),
  'legacy seller city/area fields are retained'
);

-- ---------------------------------------------------------------------------
-- 3. Founder-only administration (non-founder and anon rejected)
-- ---------------------------------------------------------------------------

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select public.admin_create_locality((select id from public.districts where slug = 'western-urban'), 'Test Place', 'town')$q$,
  '42501',
  'customer cannot create localities'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select public.admin_update_locality((select id from public.localities where slug = 'freetown'), 'Freetown X', 'city')$q$,
  '42501',
  'seller cannot update localities'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select public.admin_set_locality_active((select id from public.localities where slug = 'freetown'), false)$q$,
  '42501',
  'customer cannot deactivate localities'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select public.admin_create_category('Test Category', 'test-category', '', '', null, 0)$q$,
  '42501',
  'seller cannot create categories'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select public.admin_update_category((select id from public.categories where slug = 'electronics'), 'Electronics X', '', '', 0)$q$,
  '42501',
  'seller cannot update categories'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select public.admin_set_category_active((select id from public.categories where slug = 'electronics'), false)$q$,
  '42501',
  'seller cannot deactivate categories'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select public.admin_review_category_suggestion('33333333-3333-4333-8333-333333333301', 'approved', null, null)$q$,
  '42501',
  'seller cannot approve category suggestions'
);

select public._pgtest_err(
  'anon',
  null,
  $q$select public.admin_create_category('Anon Category', 'anon-category', '', '', null, 0)$q$,
  '42501',
  'anon cannot call founder category RPC'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.categories (slug, name) values ('direct-write', 'Direct Write')$q$,
  '42501',
  'authenticated cannot insert categories directly'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.localities (district_id, slug, name) values ((select id from public.districts where slug = 'western-urban'), 'direct-place', 'Direct Place')$q$,
  '42501',
  'authenticated cannot insert localities directly'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.categories set name = 'Hacked' where slug = 'electronics'$q$,
  '42501',
  'authenticated cannot update categories directly'
);

-- ---------------------------------------------------------------------------
-- 4. District/locality relationships and active-state enforcement (M2)
-- ---------------------------------------------------------------------------

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$update public.profiles
     set district_id = (select id from public.districts where slug = 'bo'),
         locality_id = (select id from public.localities where slug = 'freetown')
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '23514',
  'profile rejects locality from another district'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$update public.profiles
     set district_id = null,
         locality_id = (select id from public.localities where slug = 'freetown')
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '23514',
  'profile rejects locality without district'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$update public.profiles
     set district_id = (select id from public.districts where slug = 'western-urban'),
         locality_id = (select id from public.localities where slug = 'freetown')
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  'customer can save matching active district and locality'
);

select public._pgtest_assert(
  (select p.email = 'customer@test.local'
      and p.full_name = 'Customer Test'
      and p.district_id = d.id
      and p.locality_id = l.id
   from public.profiles p
   join public.districts d on d.slug = 'western-urban'
   join public.localities l on l.district_id = d.id and l.slug = 'freetown'
   where p.id = '11111111-1111-4111-8111-111111111105'),
  'profile update keeps legacy account fields and saves structured location'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.seller_profiles
     set district_id = (select id from public.districts where slug = 'bo'),
         locality_id = (select id from public.localities where slug = 'freetown')
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  '23514',
  'seller profile rejects mismatched district/locality'
);

-- Temporarily deactivate a district as database owner.
update public.districts set is_active = false where slug = 'kailahun';

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.localities l
     join public.districts d on d.id = l.district_id
     where d.slug = 'kailahun'$q$,
  'true',
  'anon cannot see localities of an inactive district'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select (count(*) = 0)::text from public.localities l
     join public.districts d on d.id = l.district_id
     where d.slug = 'kailahun'$q$,
  'true',
  'non-founder cannot see localities of an inactive district'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select (count(*) > 0)::text from public.localities l
     join public.districts d on d.id = l.district_id
     where d.slug = 'kailahun'$q$,
  'true',
  'founder can still see localities of an inactive district'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$update public.profiles
     set district_id = (select id from public._pgtest_ids where key = 'district_kailahun'),
         locality_id = (select id from public._pgtest_ids where key = 'locality_kailahun')
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '23514',
  'inactive district cannot be selected on profile'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_locality((select id from public.districts where slug = 'kailahun'), 'Inactive District Place', 'town')$q$,
  '22023',
  'founder RPC rejects creating a locality in an inactive district'
);

update public.districts set is_active = true where slug = 'kailahun';

-- Locality deactivation hides that locality publicly and blocks new selection.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public.localities where slug = 'freetown'), false)$q$,
  'founder can deactivate a locality'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.localities where slug = 'freetown'$q$,
  'true',
  'deactivated locality hidden from anon'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$update public.profiles
     set district_id = (select id from public._pgtest_ids where key = 'district_western_urban'),
         locality_id = (select id from public._pgtest_ids where key = 'locality_freetown')
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '23514',
  'inactive locality cannot be selected on profile'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public.localities where slug = 'freetown'), true)$q$,
  'founder can reactivate a locality'
);

-- ---------------------------------------------------------------------------
-- 5. Listings — visibility, H1, H2, H3, ownership and verification
-- ---------------------------------------------------------------------------

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'anon sees verified seller published listing'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'signed-in non-owner sees public listing'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222205'$q$,
  'true',
  'unpublished listing hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222205'$q$,
  'true',
  'unpublished listing hidden from another seller'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222205'$q$,
  'true',
  'owner sees own unpublished listing'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222205'$q$,
  'true',
  'founder sees unpublished listing'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222204'$q$,
  'true',
  'removed listing hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222204'$q$,
  'true',
  'owner can see own removed listing'
);

-- H1: removed listing cannot be republished or edited by its seller.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set status = 'published', title = 'Republished by seller'
     where id = '22222222-2222-4222-8222-222222222204'$q$,
  'removed listing update is filtered by RLS'
);

select public._pgtest_assert(
  (select status = 'removed' and title = 'Removed seller listing'
   from public.listings where id = '22222222-2222-4222-8222-222222222204'),
  'H1: removed listing remains removed after seller update attempt'
);

select public._pgtest_err(
  'postgres',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set status = 'published'
     where id = '22222222-2222-4222-8222-222222222204'$q$,
  '42501',
  'H1: trigger blocks seller update of removed listing even if RLS is bypassed'
);

-- H2: suspended seller's listings are hidden and cannot be edited while published.
select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222203'$q$,
  'true',
  'H2: suspended seller published listing hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222203'$q$,
  'true',
  'H2: suspended seller listing hidden from other sellers'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$update public.listings set title = 'Suspended seller edit'
     where id = '22222222-2222-4222-8222-222222222203'$q$,
  '42501',
  'H2: suspended seller cannot edit an already-published listing'
);

select public._pgtest_assert(
  (select title = 'Suspended seller listing' from public.listings
   where id = '22222222-2222-4222-8222-222222222203'),
  'H2: suspended seller edit leaves listing unchanged'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$update public.listings set status = 'unpublished'
     where id = '22222222-2222-4222-8222-222222222203'$q$,
  'H2: suspended seller may take own listing down'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$update public.listings set status = 'published'
     where id = '22222222-2222-4222-8222-222222222203'$q$,
  '42501',
  'H2: suspended seller cannot republish own listing'
);

update public.listings set status = 'published'
where id = '22222222-2222-4222-8222-222222222203';

-- Suspending a verified seller through the founder RPC also hides their live listing.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_seller((select id from public.seller_profiles where user_id = '11111111-1111-4111-8111-111111111102'), 'suspended')$q$,
  'founder can suspend a verified seller'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'H2: seller suspension immediately hides their published listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings set title = 'Suspended A edit'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'H2: suspended seller A cannot edit published listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_seller((select id from public.seller_profiles where user_id = '11111111-1111-4111-8111-111111111102'), 'verified')$q$,
  'founder can reinstate a seller'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'H2: reinstated seller listing becomes public again'
);

-- H3: subcategory deactivation hides listings; top-level category_id is enforced.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public.categories where slug = 'laptops-computers'), false)$q$,
  'founder can deactivate a subcategory'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'H3: listing in deactivated subcategory hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'H3: owner still sees listing in deactivated subcategory'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public.categories where slug = 'laptops-computers'), true)$q$,
  'founder can reactivate a subcategory'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public.categories where slug = 'electronics'), false)$q$,
  'founder can deactivate a top-level category'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'H3: listing in deactivated top-level category hidden from anon'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public.categories where slug = 'electronics'), true)$q$,
  'founder can reactivate a top-level category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'bad-category-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'laptops-computers'), null,
       'Subcategory used as category', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'H3: category_id must be an active top-level category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'wrong-subcategory-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       (select id from public.categories where slug = 'mens-clothing'),
       'Wrong subcategory listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'H3: subcategory must belong to selected top-level category'
);

-- Inactive locality hides listings publicly and cannot be used on new listings.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public.localities where slug = 'freetown'), false)$q$,
  'founder deactivates Freetown locality for listing visibility test'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'M2: listing in inactive locality hidden from anon'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'inactive-locality-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Inactive locality listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'M2: listing insert rejects inactive locality'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public.localities where slug = 'freetown'), true)$q$,
  'founder reactivates Freetown locality'
);

-- Listing creation rules.
select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'pending-seller-listing', '11111111-1111-4111-8111-111111111104',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Pending seller listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'unverified seller cannot create listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'other-seller-listing', '11111111-1111-4111-8111-111111111103',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Other seller listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'seller cannot create listing for another seller'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'unpublished-new-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Unpublished new listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'unpublished'
     )$q$,
  '42501',
  'new listings must start published'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status, seller_name
     ) values (
       'forged-seller-name', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Forged seller name', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published', 'Forged Name'
     )$q$,
  '42501',
  'seller cannot set snapshot seller_name column'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'verified-seller-new-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       (select id from public.categories where slug = 'laptops-computers'),
       'Verified seller new listing', 'A description long enough for listing validation.',
       250.00, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       'Central', array['Test detail'], 'published'
     )$q$,
  'verified seller can create own valid listing'
);

select public._pgtest_assert(
  (select seller_name = 'A Store' and seller_type = 'individual'
   from public.listings where slug = 'verified-seller-new-listing'),
  'listing snapshot seller_name/seller_type is set by trigger'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'too-many-features', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Too many features listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['1','2','3','4','5','6','7','8','9','10','11','12','13','14','15','16','17','18','19','20','21'],
       'published'
     )$q$,
  '22023',
  'listing rejects more than 20 features'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'long-feature', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Long feature listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array[repeat('x', 121)], 'published'
     )$q$,
  '22023',
  'listing rejects feature longer than 120 characters'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'blank-feature', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'Blank feature listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['   '], 'published'
     )$q$,
  '22023',
  'listing rejects blank feature'
);

select public._pgtest_err(
  'service_role',
  null,
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'nan-price-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null, 'NaN price listing', 'A description long enough for listing validation.',
       'NaN'::numeric, 'New',
       (select id from public.districts where slug = 'western-urban'),
       (select id from public.localities where slug = 'freetown'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'price rejects NaN at table constraint level'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set seller_name = 'Forged Name'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'seller cannot update snapshot seller_name column'
);

-- Seller B cannot modify seller A's listing.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$update public.listings set title = 'Hijacked title'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  'cross-seller update is filtered by RLS'
);

select public._pgtest_assert(
  (select title = 'Verified listing one' from public.listings
   where id = '22222222-2222-4222-8222-222222222201'),
  'another seller cannot modify a listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings set status = 'removed'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'seller cannot mark a listing removed'
);

-- Seller snapshot sync trigger still works for the owning seller.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.seller_profiles set store_name = 'A Store Updated'
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  'verified seller can update own store name (snapshot trigger nested path)'
);

select public._pgtest_assert(
  (select seller_name = 'A Store Updated' from public.listings
   where id = '22222222-2222-4222-8222-222222222201'),
  'store name change synchronises listing snapshot'
);

update public.seller_profiles set store_name = 'A Store'
where user_id = '11111111-1111-4111-8111-111111111102';

-- Inactive district hides listings publicly and blocks new listings.
update public.districts set is_active = false
where id = (select id from public._pgtest_ids where key = 'district_western_urban');

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'M2: listing in inactive district hidden from anon'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'inactive-district-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       null, 'Inactive district listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       null, array['Test'], 'published'
     )$q$,
  '23514',
  'M2: listing insert rejects inactive district'
);

update public.districts set is_active = true
where id = (select id from public._pgtest_ids where key = 'district_western_urban');

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 1)::text from public.listings where id = '22222222-2222-4222-8222-222222222201'$q$,
  'true',
  'M2: listing becomes public again when district is reactivated'
);

-- Inactive top-level category blocks new listings at trigger level too.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_fashion'), false)$q$,
  'founder deactivates fashion category for insert check'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'inactive-category-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public._pgtest_ids where key = 'category_fashion'),
       null, 'Inactive category listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'H3: listing insert rejects inactive top-level category'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_fashion'), true)$q$,
  'founder reactivates fashion category'
);

-- Listing slug uniqueness remains enforced by the database.
select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'test-listing-one', '11111111-1111-4111-8111-111111111102',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       null, 'Duplicate slug listing', 'A description long enough for listing validation.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '23505',
  'listing slug collision rejected by unique constraint'
);

-- ---------------------------------------------------------------------------
-- 6. Category suggestions (M1), hierarchy (M1b) and founder review flow
-- ---------------------------------------------------------------------------

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111105',
       'Customer Suggestion',
       'A suggestion from an account without a seller profile.',
       null
     )$q$,
  '42501',
  'M1: customer without seller profile cannot suggest a category'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111104',
       'Pending Seller Suggestion',
       'A category suggestion submitted by a seller awaiting approval.',
       null
     )$q$,
  'M1: seller with profile can submit a pending category suggestion'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111104',
       'Subcategory Parent Suggestion',
       'A suggestion trying to use a subcategory as its parent.',
       (select id from public.categories where slug = 'laptops-computers')
     )$q$,
  '42501',
  'M1: suggestion parent must be a top-level category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111104',
       'Pending Seller Suggestion',
       'A second pending suggestion with the same seller and name.',
       null
     )$q$,
  '23505',
  'M1: duplicate pending suggestion from same seller is rejected'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description, status)
     values (
       '11111111-1111-4111-8111-111111111104',
       'Self Approved Suggestion',
       'A seller attempting to self-approve a suggested category.',
       'approved'
     )$q$,
  '42501',
  'M1: seller cannot set suggestion status or review fields on insert'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description)
     values (
       '11111111-1111-4111-8111-111111111103',
       'Forged Owner Suggestion',
       'A seller attempting to submit a suggestion as another seller.'
     )$q$,
  '42501',
  'M1: seller cannot suggest on behalf of another seller'
);

-- Suggestion privacy: owner and founder only.
select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select (count(*) = 0)::text from public.category_suggestions$q$,
  'true',
  'M1: unrelated account cannot see category suggestions'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select (count(*) = 0)::text from public.category_suggestions
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  'true',
  'M1: another seller cannot see pending suggestions'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$select (count(*) >= 1)::text from public.category_suggestions
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  'true',
  'M1: seller sees own suggestion'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select (count(*) >= 1)::text from public.category_suggestions
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  'true',
  'M1: founder sees pending suggestions'
);

select public._pgtest_err(
  'anon',
  null,
  $q$select count(*) from public.category_suggestions$q$,
  '42501',
  'M1: anon cannot read category suggestions'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$update public.category_suggestions set status = 'approved'
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  '42501',
  'M1: seller cannot update suggestions directly'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$delete from public.category_suggestions
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  '42501',
  'M1: seller cannot delete suggestions directly'
);

-- M1b: single subcategory level enforced at table level for every role.
select public._pgtest_err(
  'service_role',
  null,
  $q$insert into public.categories (slug, name, parent_id)
     values (
       'nested-too-deep',
       'Nested Too Deep',
       (select id from public._pgtest_ids where key = 'category_laptops')
     )$q$,
  '23514',
  'M1b: database rejects subcategory placed under another subcategory'
);

select public._pgtest_err(
  'postgres',
  null,
  $q$update public.categories
     set parent_id = (select id from public._pgtest_ids where key = 'category_food_groceries')
     where id = (select id from public._pgtest_ids where key = 'category_electronics')$q$,
  '23514',
  'M1b: database rejects turning a parent category into a subcategory'
);

select public._pgtest_err(
  'postgres',
  null,
  $q$update public.categories
     set parent_id = (select id from public._pgtest_ids where key = 'category_mens_clothing')
     where id = (select id from public._pgtest_ids where key = 'category_laptops')$q$,
  '23514',
  'M1b: database rejects moving a subcategory under another subcategory'
);

-- Inactive parent suggestion insert and approval checks.
insert into public._pgtest_ids (key, id)
select 'category_approval_parent',
       public._pgtest_scalar(
         'authenticated',
         '11111111-1111-4111-8111-111111111101',
         $q$select public.admin_create_category('Test Approval Parent', 'test-approval-parent', 'Parent category for suggestion approval tests.', '', null, 90)$q$,
         'founder creates approval parent category'
       )::uuid;

select public._pgtest_assert(
  exists (select 1 from public._pgtest_ids where key = 'category_approval_parent'),
  'founder creates top-level category via RPC'
);

insert into public._pgtest_ids (key, id)
select 'category_dormant_parent',
       public._pgtest_scalar(
         'authenticated',
         '11111111-1111-4111-8111-111111111101',
         $q$select public.admin_create_category('Test Dormant Parent', 'test-dormant-parent', 'Parent category used to test inactive parent suggestions.', '', null, 91)$q$,
         'founder creates dormant parent category'
       )::uuid;

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_dormant_parent'), false)$q$,
  'founder deactivates dormant parent category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111104',
       'Inactive Parent Suggestion',
       'A suggestion under a category that has been deactivated.',
       (select id from public._pgtest_ids where key = 'category_dormant_parent')
     )$q$,
  '42501',
  'M1: suggestion rejected when parent category is inactive'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111103',
       'Approval Flow Suggestion',
       'A seller category suggestion used to test the founder approval flow.',
       (select id from public._pgtest_ids where key = 'category_approval_parent')
     )$q$,
  'M1: seller submits suggestion under active top-level parent'
);

insert into public._pgtest_ids (key, id)
select 'suggestion_approval', id
from public.category_suggestions
where name = 'Approval Flow Suggestion';

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_approval_parent'), false)$q$,
  'founder deactivates suggested parent before approval'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_approval'),
       'approved', 'approval-flow-child', null
     )$q$,
  '22023',
  'M1: approval rejected when suggested parent is no longer active'
);

select public._pgtest_assert(
  (select status = 'pending' from public.category_suggestions
   where id = (select id from public._pgtest_ids where key = 'suggestion_approval')),
  'M1: failed approval keeps suggestion pending'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_approval_parent'), true)$q$,
  'founder reactivates suggested parent'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_approval'),
       'approved', 'approval-flow-child', null
     )$q$,
  '42501',
  'M1: non-founder cannot approve a real pending suggestion'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_approval'),
       'approved', 'approval-flow-child', 'Approved by founder test'
     )$q$,
  'M1: founder approves suggestion and publishes category'
);

select public._pgtest_assert(
  (select c.slug = 'approval-flow-child'
      and c.name = 'Approval Flow Suggestion'
      and c.is_active
      and c.parent_id = (select id from public._pgtest_ids where key = 'category_approval_parent')
      and c.created_by = '11111111-1111-4111-8111-111111111101'
   from public.categories c
   join public.category_suggestions s on s.created_category_id = c.id
   where s.id = (select id from public._pgtest_ids where key = 'suggestion_approval')),
  'M1: approved suggestion creates active category linked to suggestion'
);

select public._pgtest_assert(
  (select status = 'approved'
      and reviewed_by = '11111111-1111-4111-8111-111111111101'
      and reviewed_at is not null
      and admin_note = 'Approved by founder test'
      and created_category_id is not null
   from public.category_suggestions
   where id = (select id from public._pgtest_ids where key = 'suggestion_approval')),
  'M1: approval records reviewer, timestamp, note and created category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_approval'),
       'approved', 'approval-flow-child', null
     )$q$,
  '22023',
  'M1: already-reviewed suggestion cannot be reviewed again'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111103',
       'Rejection Flow Suggestion',
       'A seller category suggestion used to test the founder rejection flow.',
       null
     )$q$,
  'M1: seller submits second suggestion for rejection flow'
);

insert into public._pgtest_ids (key, id)
select 'suggestion_rejection', id
from public.category_suggestions
where name = 'Rejection Flow Suggestion';

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_rejection'),
       'maybe', null, null
     )$q$,
  '22023',
  'M1: founder review rejects invalid decision value'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_rejection'),
       'rejected', null, 'Not a suitable category'
     )$q$,
  'M1: founder rejects suggestion'
);

select public._pgtest_assert(
  (select status = 'rejected'
      and admin_note = 'Not a suitable category'
      and reviewed_by = '11111111-1111-4111-8111-111111111101'
      and reviewed_at is not null
      and created_category_id is null
   from public.category_suggestions
   where id = (select id from public._pgtest_ids where key = 'suggestion_rejection')),
  'M1: rejection records status and reviewer without creating a category'
);

select public._pgtest_assert(
  not exists (select 1 from public.categories where name = 'Rejection Flow Suggestion'),
  'M1: rejected suggestion does not publish a category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion('33333333-3333-4333-8333-333333333399', 'approved', null, null)$q$,
  'P0002',
  'M1: reviewing missing suggestion reports not found'
);

-- ---------------------------------------------------------------------------
-- 7. Founder category and location management
-- ---------------------------------------------------------------------------

insert into public._pgtest_ids (key, id)
select 'category_managed',
       public._pgtest_scalar(
         'authenticated',
         '11111111-1111-4111-8111-111111111101',
         $q$select public.admin_create_category('Test Managed Category', 'test-managed-category', 'Initial managed category description.', 'Initial tagline', null, 50)$q$,
         'founder creates managed category'
       )::uuid;

select public._pgtest_assert(
  (select slug = 'test-managed-category'
      and name = 'Test Managed Category'
      and description = 'Initial managed category description.'
      and tagline = 'Initial tagline'
      and sort_order = 50
      and is_active
      and parent_id is null
      and created_by = '11111111-1111-4111-8111-111111111101'
   from public.categories
   where id = (select id from public._pgtest_ids where key = 'category_managed')),
  'founder-created category stores normalized fields and audit creator'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_update_category(
       (select id from public._pgtest_ids where key = 'category_managed'),
       'Test Managed Category Renamed',
       'Updated managed category description.',
       'Updated tagline',
       51
     )$q$,
  'founder can edit category name, description, tagline and sort order'
);

select public._pgtest_assert(
  (select slug = 'test-managed-category'
      and name = 'Test Managed Category Renamed'
      and description = 'Updated managed category description.'
      and tagline = 'Updated tagline'
      and sort_order = 51
      and created_by = '11111111-1111-4111-8111-111111111101'
   from public.categories
   where id = (select id from public._pgtest_ids where key = 'category_managed')),
  'category edit keeps slug stable and preserves creator'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_category('Electronics Duplicate', 'electronics', '', '', null, 1)$q$,
  '23505',
  'founder cannot create category with duplicate slug or name'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_category('Invalid Slug Category', 'Invalid Slug', '', '', null, 1)$q$,
  '22023',
  'founder category creation rejects invalid slug'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_category(
       'Nested RPC Subcategory', 'nested-rpc-subcategory', '', '',
       (select id from public._pgtest_ids where key = 'category_laptops'), 1
     )$q$,
  '22023',
  'M1b: founder RPC rejects subcategory under another subcategory'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_update_category(
       '33333333-3333-4333-8333-333333333398', 'Missing Category', '', '', 1
     )$q$,
  'P0002',
  'founder category update reports missing category'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active('33333333-3333-4333-8333-333333333398', false)$q$,
  'P0002',
  'founder category activation reports missing category'
);

insert into public._pgtest_ids (key, id)
select 'category_managed_child',
       public._pgtest_scalar(
         'authenticated',
         '11111111-1111-4111-8111-111111111101',
         $q$select public.admin_create_category('Test Managed Subcategory', 'test-managed-subcategory', '', '', (select id from public._pgtest_ids where key = 'category_managed'), 1)$q$,
         'founder creates subcategory under managed category'
       )::uuid;

select public._pgtest_assert(
  (select parent_id = (select id from public._pgtest_ids where key = 'category_managed')
   from public.categories
   where id = (select id from public._pgtest_ids where key = 'category_managed_child')),
  'founder can create a subcategory under a top-level category'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_managed'), false)$q$,
  'founder deactivates managed parent category'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.categories
     where id in (
       (select id from public._pgtest_ids where key = 'category_managed'),
       (select id from public._pgtest_ids where key = 'category_managed_child')
     )$q$,
  'true',
  'deactivated parent and its subcategory are hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select (count(*) = 2)::text from public.categories
     where id in (
       (select id from public._pgtest_ids where key = 'category_managed'),
       (select id from public._pgtest_ids where key = 'category_managed_child')
     )$q$,
  'true',
  'founder can still see deactivated categories and subcategories'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_managed'), true)$q$,
  'founder reactivates managed parent category'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 2)::text from public.categories
     where id in (
       (select id from public._pgtest_ids where key = 'category_managed'),
       (select id from public._pgtest_ids where key = 'category_managed_child')
     )$q$,
  'true',
  'reactivated parent and subcategory are public again'
);

insert into public._pgtest_ids (key, id)
select 'locality_managed',
       public._pgtest_scalar(
         'authenticated',
         '11111111-1111-4111-8111-111111111101',
         $q$select public.admin_create_locality((select id from public._pgtest_ids where key = 'district_western_urban'), 'Test Community', 'community')$q$,
         'founder creates managed locality'
       )::uuid;

select public._pgtest_assert(
  (select slug = 'test-community'
      and name = 'Test Community'
      and kind = 'community'
      and is_active
      and district_id = (select id from public._pgtest_ids where key = 'district_western_urban')
      and created_by = '11111111-1111-4111-8111-111111111101'
   from public.localities
   where id = (select id from public._pgtest_ids where key = 'locality_managed')),
  'founder-created locality stores normalized fields and audit creator'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_update_locality(
       (select id from public._pgtest_ids where key = 'locality_managed'),
       'Test Community Renamed', 'village'
     )$q$,
  'founder can rename and retype a locality'
);

select public._pgtest_assert(
  (select slug = 'test-community'
      and name = 'Test Community Renamed'
      and kind = 'village'
      and created_by = '11111111-1111-4111-8111-111111111101'
   from public.localities
   where id = (select id from public._pgtest_ids where key = 'locality_managed')),
  'locality edit keeps slug stable and preserves creator'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_locality(
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       'Test Community', 'town'
     )$q$,
  '23505',
  'founder cannot create duplicate locality in same district'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_create_locality(
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       'Invalid Kind Place', 'planet'
     )$q$,
  '22023',
  'founder locality creation rejects invalid kind'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_update_locality('33333333-3333-4333-8333-333333333397', 'Missing Place', 'town')$q$,
  'P0002',
  'founder locality update reports missing locality'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active('33333333-3333-4333-8333-333333333397', false)$q$,
  'P0002',
  'founder locality activation reports missing locality'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public._pgtest_ids where key = 'locality_managed'), false)$q$,
  'founder deactivates managed locality'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.localities
     where id = (select id from public._pgtest_ids where key = 'locality_managed')$q$,
  'true',
  'deactivated locality hidden from anon'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select (count(*) = 1)::text from public.localities
     where id = (select id from public._pgtest_ids where key = 'locality_managed')$q$,
  'true',
  'founder can still see deactivated locality'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_locality_active((select id from public._pgtest_ids where key = 'locality_managed'), true)$q$,
  'founder reactivates managed locality'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 1)::text from public.localities
     where id = (select id from public._pgtest_ids where key = 'locality_managed')$q$,
  'true',
  'reactivated locality is public again'
);

-- ---------------------------------------------------------------------------
-- 8. Additional pre-deployment security hardening checks
-- ---------------------------------------------------------------------------

-- 8a. Actual anonymous INSERT/UPDATE/DELETE attempts on marketplace tables.
select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'anon-insert-listing', '11111111-1111-4111-8111-111111111102',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       (select id from public._pgtest_ids where key = 'category_laptops'),
       'Anonymous listing insert', 'An anonymous visitor attempts to create a listing.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'anon cannot insert listings'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.listings
     set title = 'Anonymous hijack'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'anon cannot update listings'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.listings
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'anon cannot delete listings'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.profiles (id, full_name, email, account_type)
     values (
       '11111111-1111-4111-8111-111111111105',
       'Anonymous Profile', 'customer@test.local', 'customer'
     )$q$,
  '42501',
  'anon cannot insert profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.profiles
     set full_name = 'Anonymous Edit'
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '42501',
  'anon cannot update profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.profiles
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '42501',
  'anon cannot delete profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.seller_profiles (
       user_id, seller_type, store_name, contact_phone, city, description
     ) values (
       '11111111-1111-4111-8111-111111111105', 'individual', 'Anonymous Store',
       '076000099', 'Freetown', 'An anonymous seller profile insert attempt.'
     )$q$,
  '42501',
  'anon cannot insert seller profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.seller_profiles
     set store_name = 'Anonymous Store'
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  '42501',
  'anon cannot update seller profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.seller_profiles
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  '42501',
  'anon cannot delete seller profiles'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.districts (slug, name, province)
     values ('anon-district', 'Anon District', 'Western')$q$,
  '42501',
  'anon cannot insert districts'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.districts
     set name = 'Anonymous District'
     where id = (select id from public._pgtest_ids where key = 'district_western_urban')$q$,
  '42501',
  'anon cannot update districts'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.districts
     where id = (select id from public._pgtest_ids where key = 'district_western_urban')$q$,
  '42501',
  'anon cannot delete districts'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.localities (district_id, slug, name)
     values (
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       'anon-locality', 'Anon Locality'
     )$q$,
  '42501',
  'anon cannot insert localities'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.localities
     set name = 'Anonymous Locality'
     where id = (select id from public._pgtest_ids where key = 'locality_freetown')$q$,
  '42501',
  'anon cannot update localities'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.localities
     where id = (select id from public._pgtest_ids where key = 'locality_freetown')$q$,
  '42501',
  'anon cannot delete localities'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.categories (slug, name)
     values ('anon-category', 'Anon Category')$q$,
  '42501',
  'anon cannot insert categories'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.categories
     set name = 'Anonymous Category'
     where id = (select id from public._pgtest_ids where key = 'category_electronics')$q$,
  '42501',
  'anon cannot update categories'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.categories
     where id = (select id from public._pgtest_ids where key = 'category_electronics')$q$,
  '42501',
  'anon cannot delete categories'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.category_suggestions (suggested_by, name, description)
     values (
       '11111111-1111-4111-8111-111111111105',
       'Anonymous Suggestion', 'An anonymous suggestion insert attempt.'
     )$q$,
  '42501',
  'anon cannot insert category suggestions'
);

select public._pgtest_err(
  'anon',
  null,
  $q$update public.category_suggestions
     set status = 'approved'
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  '42501',
  'anon cannot update category suggestions'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.category_suggestions
     where suggested_by = '11111111-1111-4111-8111-111111111104'$q$,
  '42501',
  'anon cannot delete category suggestions'
);

select public._pgtest_assert(
  (select title = 'Verified listing one' from public.listings
   where id = '22222222-2222-4222-8222-222222222201')
  and (select full_name = 'Customer Test' and email = 'customer@test.local'
       from public.profiles where id = '11111111-1111-4111-8111-111111111105')
  and (select store_name = 'A Store' from public.seller_profiles
       where user_id = '11111111-1111-4111-8111-111111111102')
  and (select count(*) = 1 from public.categories where slug = 'electronics')
  and (select count(*) = 1 from public.localities
       where id = (select id from public._pgtest_ids where key = 'locality_freetown')),
  'anonymous write attempts leave marketplace data unchanged'
);

-- 8b. Cross-user profile and seller-profile isolation.
select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select (count(*) = 0)::text from public.profiles
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  'true',
  'cross-user: seller B cannot read customer profile'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$with changed as (
       update public.profiles
       set full_name = 'Cross-user profile edit'
       where id = '11111111-1111-4111-8111-111111111105'
       returning 1
     )
     select (count(*) = 0)::text from changed$q$,
  'true',
  'cross-user: seller B update of customer profile affects no rows'
);

select public._pgtest_assert(
  (select full_name = 'Customer Test' from public.profiles
   where id = '11111111-1111-4111-8111-111111111105'),
  'cross-user: customer profile remains unchanged after update attempt'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.profiles (id, full_name, email, account_type)
     values (
       '11111111-1111-4111-8111-111111111105',
       'Forged Customer Profile',
       'test-11111111-1111-4111-8111-111111111103@example.test',
       'customer'
     )$q$,
  '42501',
  'cross-user: seller B cannot insert a profile for another user'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$delete from public.profiles
     where id = '11111111-1111-4111-8111-111111111105'$q$,
  '42501',
  'cross-user: authenticated delete of profiles is denied'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select (count(*) = 0)::text from public.seller_profiles
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  'true',
  'cross-user: seller B cannot read seller A profile'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select (count(*) = 0)::text from public.seller_profiles
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  'true',
  'cross-user: customer cannot read seller A profile'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$with changed as (
       update public.seller_profiles
       set store_name = 'Hijacked Store'
       where user_id = '11111111-1111-4111-8111-111111111102'
       returning 1
     )
     select (count(*) = 0)::text from changed$q$,
  'true',
  'cross-user: seller B update of seller A profile affects no rows'
);

select public._pgtest_assert(
  (select store_name = 'A Store' from public.seller_profiles
   where user_id = '11111111-1111-4111-8111-111111111102')
  and (select store_name = 'B Store' from public.seller_profiles
       where user_id = '11111111-1111-4111-8111-111111111103'),
  'cross-user: seller profiles remain unchanged after update attempt'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.seller_profiles (
       user_id, seller_type, store_name, contact_phone, city, description
     ) values (
       '11111111-1111-4111-8111-111111111105', 'individual', 'Forged Store',
       '076000098', 'Freetown', 'A seller profile forged for another account.'
     )$q$,
  '42501',
  'cross-user: seller B cannot insert a seller profile for another user'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$delete from public.seller_profiles
     where user_id = '11111111-1111-4111-8111-111111111102'$q$,
  '42501',
  'cross-user: authenticated delete of seller profiles is denied'
);

-- 8c. Listing district/locality mismatch checks on insert and update.
select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'mismatched-locality-insert', '11111111-1111-4111-8111-111111111102',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       null, 'Mismatched locality insert',
       'A listing whose locality belongs to a different district.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_kailahun'),
       array['Test'], 'published'
     )$q$,
  '23514',
  'listing insert rejects locality from another district'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set district_id = (select id from public._pgtest_ids where key = 'district_kailahun')
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '23514',
  'listing update rejects district that does not match its locality'
);

select public._pgtest_assert(
  (select district_id = (select id from public._pgtest_ids where key = 'district_western_urban')
      and locality_id = (select id from public._pgtest_ids where key = 'locality_freetown')
   from public.listings
   where id = '22222222-2222-4222-8222-222222222201'),
  'mismatched listing updates leave listing location unchanged'
);

-- 8d. Inactive subcategory checks on listing updates.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_mens_clothing'), false)$q$,
  'founder deactivates mens clothing subcategory for update check'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$update public.listings
     set subcategory_id = (select id from public._pgtest_ids where key = 'category_mens_clothing')
     where id = '22222222-2222-4222-8222-222222222202'$q$,
  '23514',
  'listing update rejects assigning an inactive subcategory'
);

select public._pgtest_assert(
  (select subcategory_id is null from public.listings
   where id = '22222222-2222-4222-8222-222222222202'),
  'failed inactive subcategory assignment leaves listing unchanged'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_mens_clothing'), true)$q$,
  'founder reactivates mens clothing subcategory'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_laptops'), false)$q$,
  'founder deactivates laptops subcategory for update check'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set title = 'Inactive subcategory edit'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '23514',
  'listing update rejected while its subcategory is inactive'
);

select public._pgtest_assert(
  (select title = 'Verified listing one' from public.listings
   where id = '22222222-2222-4222-8222-222222222201'),
  'failed inactive subcategory edit leaves listing unchanged'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_set_category_active((select id from public._pgtest_ids where key = 'category_laptops'), true)$q$,
  'founder reactivates laptops subcategory'
);

-- 8e. Suspended seller cannot create new listings (RLS and trigger layers).
select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'suspended-seller-new-listing', '11111111-1111-4111-8111-111111111106',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       null, 'Suspended seller new listing',
       'A suspended seller attempts to create a brand new listing.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'suspended seller cannot create a new listing through RLS'
);

select public._pgtest_err(
  'postgres',
  '11111111-1111-4111-8111-111111111106',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, features, status
     ) values (
       'suspended-seller-trigger-listing', '11111111-1111-4111-8111-111111111106',
       (select id from public._pgtest_ids where key = 'category_electronics'),
       null, 'Suspended seller trigger listing',
       'A suspended seller attempts to create a listing with RLS bypassed.',
       10, 'New',
       (select id from public._pgtest_ids where key = 'district_western_urban'),
       (select id from public._pgtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'suspended seller listing creation rejected by trigger even if RLS is bypassed'
);

select public._pgtest_assert(
  not exists (
    select 1 from public.listings
    where slug in ('suspended-seller-new-listing', 'suspended-seller-trigger-listing')
  ),
  'suspended seller listing creation leaves no listing rows'
);

-- 8f. Suggestion approval rolls back cleanly after a uniqueness failure.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.category_suggestions (suggested_by, name, description, parent_id)
     values (
       '11111111-1111-4111-8111-111111111103',
       'Rollback Test Suggestion',
       'A suggestion used to test approval rollback after a slug collision.',
       null
     )$q$,
  'seller submits suggestion for approval rollback test'
);

insert into public._pgtest_ids (key, id)
select 'suggestion_rollback', id
from public.category_suggestions
where suggested_by = '11111111-1111-4111-8111-111111111103'
  and name = 'Rollback Test Suggestion'
  and status = 'pending';

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_rollback'),
       'approved', 'electronics', 'Duplicate slug must roll back'
     )$q$,
  '23505',
  'suggestion approval fails cleanly on duplicate category slug'
);

select public._pgtest_assert(
  (select status = 'pending'
      and admin_note is null
      and reviewed_by is null
      and reviewed_at is null
      and created_category_id is null
   from public.category_suggestions
   where id = (select id from public._pgtest_ids where key = 'suggestion_rollback')),
  'failed suggestion approval leaves suggestion pending and unreviewed'
);

select public._pgtest_assert(
  (select count(*) = 1 and bool_and(name = 'Electronics')
   from public.categories
   where slug = 'electronics')
  and not exists (
    select 1 from public.categories
    where lower(name) = 'rollback test suggestion'
  ),
  'failed suggestion approval creates no category and preserves existing category'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_review_category_suggestion(
       (select id from public._pgtest_ids where key = 'suggestion_rollback'),
       'approved', 'rollback-flow-child', 'Approved after rollback test'
     )$q$,
  'rolled-back suggestion can still be approved with a unique slug'
);

select public._pgtest_assert(
  (select s.status = 'approved'
      and s.created_category_id is not null
      and c.slug = 'rollback-flow-child'
      and c.parent_id is null
   from public.category_suggestions s
   join public.categories c on c.id = s.created_category_id
   where s.id = (select id from public._pgtest_ids where key = 'suggestion_rollback')),
  'suggestion approved after rollback creates linked active category'
);

-- ---------------------------------------------------------------------------
-- 9. Listing photographs, moderation and category counts
--    (20261215120000_listing_photos_and_moderation.sql)
-- ---------------------------------------------------------------------------

-- Additional fixtures: a listing owned by the pending seller, plus storage
-- rows inserted as the database owner (bypassing seller checks).
insert into public.listings (
  id, slug, seller_id, category_id, subcategory_id, title, description,
  price, condition, district_id, locality_id, area, features, status,
  seller_name, seller_type
)
select '22222222-2222-4222-8222-222222222206', 'test-listing-pending',
       '11111111-1111-4111-8111-111111111104',
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       null,
       'Pending seller listing',
       'A listing owned by a seller whose verification is still pending.',
       50.00, 'Used', d.id, l.id, 'East', array['Test detail'],
       'unpublished', 'Pending Store', 'individual'
from public.districts d
join public.localities l on l.district_id = d.id and l.slug = 'freetown'
where d.slug = 'western-urban';

-- 9a. Schema, bucket configuration, and least privilege.
select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select relrowsecurity::text from pg_catalog.pg_class where oid = 'public.listing_photos'::regclass$q$,
  'true',
  'listing_photos has row level security enabled'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select relrowsecurity::text from pg_catalog.pg_class where oid = 'storage.objects'::regclass$q$,
  'true',
  'storage.objects has row level security enabled'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (
       public
       and file_size_limit = 5242880
       and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']::text[]
       and allowed_mime_types <@ array['image/jpeg', 'image/png', 'image/webp']::text[]
     )::text
     from storage.buckets
     where id = 'listing-photos'$q$,
  'true',
  'listing-photos bucket is public with 5 MB and image mime limits'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/anon.jpg', 0
     )$q$,
  '42501',
  'anon cannot insert listing photo metadata'
);

select public._pgtest_err(
  'anon',
  null,
  $q$delete from public.listing_photos
     where listing_id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'anon cannot delete listing photo metadata'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set moderation_note = 'Seller-written note'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'seller cannot write moderation_note directly'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$update public.listings
     set moderation_note = 'Founder direct write'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'moderation columns cannot be written directly even by founder'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$update public.listings
     set moderated_by = '11111111-1111-4111-8111-111111111102'
     where id = '22222222-2222-4222-8222-222222222201'$q$,
  '42501',
  'seller cannot write moderated_by directly'
);

-- 9b. Photo metadata write guard and visibility.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-1.jpg', 0
     )$q$,
  'verified seller attaches photo metadata to own listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-1.jpg', 1
     )$q$,
  '23505',
  'duplicate photo storage path rejected'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-1.gif', 1
     )$q$,
  '23514',
  'photo metadata rejects non-image extensions'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/..%2fphoto.jpg', 1
     )$q$,
  '23514',
  'photo metadata rejects traversal-like storage paths'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111103/photo-x.jpg', 1
     )$q$,
  '42501',
  'seller cannot attach photo under another seller storage folder'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111103/photo-x.jpg', 1
     )$q$,
  '42501',
  'seller cannot attach photo to another seller listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222204',
       '11111111-1111-4111-8111-111111111102/removed-x.jpg', 0
     )$q$,
  '42501',
  'seller cannot attach photo to removed listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222206',
       '11111111-1111-4111-8111-111111111104/pending-x.jpg', 0
     )$q$,
  'incomplete seller can attach listing photos to own private listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$delete from public.listing_photos
     where storage_path = '11111111-1111-4111-8111-111111111104/pending-x.jpg'$q$,
  'incomplete seller can remove own private listing photo metadata'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222203',
       '11111111-1111-4111-8111-111111111106/suspended-x.jpg', 0
     )$q$,
  '42501',
  'suspended seller cannot attach listing photos'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111105/customer-x.jpg', 0
     )$q$,
  '42501',
  'non-seller customer cannot attach listing photos'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222205',
       '11111111-1111-4111-8111-111111111102/order-six.jpg', 6
     )$q$,
  '22023',
  'photo metadata rejects sort order above 5'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222205',
       '11111111-1111-4111-8111-111111111102/order-negative.jpg', -1
     )$q$,
  '22023',
  'photo metadata rejects negative sort order'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-2.jpg', 1
     )$q$,
  'seller attaches second photo to own listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-3.jpg', 2
     )$q$,
  'seller attaches third photo to own listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-4.jpg', 3
     )$q$,
  'seller attaches fourth photo to own listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-5.webp', 4
     )$q$,
  'seller attaches fifth photo to own listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-6.jpeg', 5
     )$q$,
  'seller attaches sixth photo to own listing'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111102/photo-7.jpg', 0
     )$q$,
  '22023',
  'seventh photo on a listing rejected'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       '22222222-2222-4222-8222-222222222205',
       '11111111-1111-4111-8111-111111111102/unpublished-1.jpg', 0
     )$q$,
  'verified seller attaches photo metadata to own unpublished listing'
);

-- Owner-inserted fixture photos (bypass seller trigger) for hidden listings.
insert into public.listing_photos (listing_id, storage_path, sort_order) values
  (
    '22222222-2222-4222-8222-222222222204',
    '11111111-1111-4111-8111-111111111102/removed-1.jpg', 0
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '11111111-1111-4111-8111-111111111106/suspended-1.jpg', 0
  );

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select count(*)::text from public.listing_photos$q$,
  '6',
  'anon sees photo metadata only for public listings'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select count(*)::text from public.listing_photos$q$,
  '6',
  'customer sees photo metadata only for public listings'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select count(*)::text from public.listing_photos$q$,
  '8',
  'seller sees public photo metadata plus own unpublished and removed listing photos'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$select count(*)::text from public.listing_photos$q$,
  '6',
  'other seller sees public photo metadata only'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$select count(*)::text from public.listing_photos$q$,
  '7',
  'suspended seller sees public photos plus own hidden listing photo'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select count(*)::text from public.listing_photos$q$,
  '9',
  'founder sees all listing photo metadata'
);

-- Photo metadata deletion rules.
select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$delete from public.listing_photos
     where storage_path = '11111111-1111-4111-8111-111111111102/photo-1.jpg'$q$,
  'other seller delete of photo metadata is filtered by RLS'
);

select public._pgtest_assert(
  exists (
    select 1 from public.listing_photos
    where storage_path = '11111111-1111-4111-8111-111111111102/photo-1.jpg'
  ),
  'other seller cannot delete another seller listing photo'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$delete from public.listing_photos
     where listing_id = '22222222-2222-4222-8222-222222222204'$q$,
  'owner delete of removed listing photo is filtered by RLS'
);

select public._pgtest_assert(
  exists (
    select 1 from public.listing_photos
    where listing_id = '22222222-2222-4222-8222-222222222204'
  ),
  'RLS blocks seller from removing photo from removed listing'
);

select public._pgtest_err(
  'postgres',
  '11111111-1111-4111-8111-111111111102',
  $q$delete from public.listing_photos
     where listing_id = '22222222-2222-4222-8222-222222222204'$q$,
  '42501',
  'photo delete trigger blocks removed listing even if RLS is bypassed'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$delete from public.listing_photos
     where listing_id = '22222222-2222-4222-8222-222222222205'$q$,
  'owner can remove photo metadata from own unpublished listing'
);

select public._pgtest_assert(
  not exists (
    select 1 from public.listing_photos
    where listing_id = '22222222-2222-4222-8222-222222222205'
  ),
  'owner photo delete removes the metadata row'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$delete from public.listing_photos
     where listing_id = '22222222-2222-4222-8222-222222222204'$q$,
  'founder can remove photo metadata from a removed listing'
);

select public._pgtest_assert(
  not exists (
    select 1 from public.listing_photos
    where listing_id = '22222222-2222-4222-8222-222222222204'
  ),
  'founder photo delete removes the metadata row'
);

-- 9c. Storage object policies for the listing-photos bucket.
insert into storage.buckets (id, name, public)
values ('other-bucket', 'other-bucket', true);

insert into storage.objects (bucket_id, name)
values ('other-bucket', 'leak/secret.jpg');

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/storage-photo.jpg'
     )$q$,
  'verified seller can upload into own listing-photos folder'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/nested/photo.jpg'
     )$q$,
  '42501',
  'nested storage path is rejected'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111103/stolen-photo.jpg'
     )$q$,
  '42501',
  'upload into another seller folder is rejected'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/photo.gif'
     )$q$,
  '42501',
  'upload with disallowed extension is rejected'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/photo.JPG'
     )$q$,
  '42501',
  'upload with uppercase extension is rejected'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111104/pending-photo.jpg'
     )$q$,
  'incomplete seller can upload listing photos for own private listing'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111104',
  $q$delete from storage.objects
     where bucket_id = 'listing-photos'
       and name = '11111111-1111-4111-8111-111111111104/pending-photo.jpg'$q$,
  'incomplete seller can delete own listing photo upload'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111106',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111106/suspended-photo.jpg'
     )$q$,
  '42501',
  'suspended seller cannot upload listing photos'
);

select public._pgtest_err(
  'anon',
  null,
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/anon-photo.jpg'
     )$q$,
  '42501',
  'anon cannot upload listing photos'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values ('other-bucket', '11111111-1111-4111-8111-111111111102/photo.jpg')$q$,
  '42501',
  'upload into a different bucket is rejected'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select count(*)::text from storage.objects$q$,
  '1',
  'anon sees only listing-photos objects, not other buckets'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select count(*)::text from storage.objects
     where bucket_id = 'listing-photos'
       and name = '11111111-1111-4111-8111-111111111102/storage-photo.jpg'$q$,
  '1',
  'anon can read public listing photo objects'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$delete from storage.objects
     where bucket_id = 'listing-photos'
       and name = '11111111-1111-4111-8111-111111111102/storage-photo.jpg'$q$,
  'other seller delete of storage object is filtered by RLS'
);

select public._pgtest_assert(
  exists (
    select 1 from storage.objects
    where bucket_id = 'listing-photos'
      and name = '11111111-1111-4111-8111-111111111102/storage-photo.jpg'
  ),
  'other seller cannot delete another seller storage object'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$delete from storage.objects
     where bucket_id = 'listing-photos'
       and name = '11111111-1111-4111-8111-111111111102/storage-photo.jpg'$q$,
  'owner can delete own listing photo object'
);

select public._pgtest_assert(
  not exists (
    select 1 from storage.objects
    where bucket_id = 'listing-photos'
      and name = '11111111-1111-4111-8111-111111111102/storage-photo.jpg'
  ),
  'owner storage delete removes the object row'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '11111111-1111-4111-8111-111111111102/founder-delete.jpg'
     )$q$,
  'seller uploads object for founder deletion test'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$delete from storage.objects
     where bucket_id = 'listing-photos'
       and name = '11111111-1111-4111-8111-111111111102/founder-delete.jpg'$q$,
  'founder can delete any listing photo object'
);

select public._pgtest_assert(
  not exists (
    select 1 from storage.objects
    where bucket_id = 'listing-photos'
      and name = '11111111-1111-4111-8111-111111111102/founder-delete.jpg'
  ),
  'founder storage delete removes the object row'
);

-- 9d. Founder moderation RPC.
select public._pgtest_err(
  'anon',
  null,
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'unpublished', null
     )$q$,
  '42501',
  'anon cannot execute listing moderation RPC'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222201', 'unpublished', null
     )$q$,
  '42501',
  'non-founder seller cannot moderate listings'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111105',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222201', 'unpublished', null
     )$q$,
  '42501',
  'non-founder customer cannot moderate listings'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'deleted', null
     )$q$,
  '22023',
  'moderation rejects invalid status'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'unpublished', repeat('a', 501)
     )$q$,
  '22023',
  'moderation rejects notes over 500 characters'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(null, 'unpublished', null)$q$,
  'P0002',
  'moderation rejects missing listing id'
);

select public._pgtest_err(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222299', 'unpublished', null
     )$q$,
  'P0002',
  'moderation rejects unknown listing id'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'unpublished', '  Checked photos  '
     )$q$,
  'founder can unpublish a listing with a moderation note'
);

select public._pgtest_assert(
  (select status = 'unpublished'
      and moderation_note = 'Checked photos'
      and moderated_by = '11111111-1111-4111-8111-111111111101'
      and moderated_at is not null
   from public.listings
   where id = '22222222-2222-4222-8222-222222222202'),
  'moderation unpublish records trimmed note, founder and timestamp'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 0)::text from public.listings
     where id = '22222222-2222-4222-8222-222222222202'$q$,
  'true',
  'founder-unpublished listing is hidden from anon'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'removed', null
     )$q$,
  'founder can remove a listing'
);

select public._pgtest_assert(
  (select status = 'removed'
      and moderation_note is null
      and moderated_by = '11111111-1111-4111-8111-111111111101'
      and moderated_at is not null
   from public.listings
   where id = '22222222-2222-4222-8222-222222222202'),
  'moderation remove clears empty note and records founder'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111103',
  $q$update public.listings set title = 'Seller edits removed listing'
     where id = '22222222-2222-4222-8222-222222222202'$q$,
  'seller update of founder-removed listing is filtered by RLS'
);

select public._pgtest_assert(
  (select status = 'removed' and title <> 'Seller edits removed listing'
   from public.listings
   where id = '22222222-2222-4222-8222-222222222202'),
  'seller cannot edit a listing removed by moderation'
);

select public._pgtest_err(
  'postgres',
  '11111111-1111-4111-8111-111111111103',
  $q$update public.listings set title = 'Seller edits removed listing'
     where id = '22222222-2222-4222-8222-222222222202'$q$,
  '42501',
  'moderation-removed listing trigger blocks seller edit even if RLS is bypassed'
);

select public._pgtest_ok(
  'authenticated',
  '11111111-1111-4111-8111-111111111101',
  $q$select public.admin_moderate_listing(
       '22222222-2222-4222-8222-222222222202', 'published', ''
     )$q$,
  'founder can restore a listing to published'
);

select public._pgtest_assert(
  (select status = 'published'
      and moderation_note is null
      and moderated_by = '11111111-1111-4111-8111-111111111101'
   from public.listings
   where id = '22222222-2222-4222-8222-222222222202'),
  'moderation republish clears empty note'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select (count(*) = 1)::text from public.listings
     where id = '22222222-2222-4222-8222-222222222202'$q$,
  'true',
  'founder-republished listing is public again'
);

select public._pgtest_assert(
  (select moderation_note is null
      and moderated_by is null
      and moderated_at is null
   from public.listings
   where id = '22222222-2222-4222-8222-222222222201'),
  'unmoderated listing keeps null moderation columns'
);

-- 9e. Public category counts RPC (RLS-aware for anon and signed-in users).
select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select coalesce(sum(listing_count), 0)::text
     from public.public_listing_category_counts()$q$,
  '3',
  'anon category counts include only publicly visible published listings'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select listing_count::text
     from public.public_listing_category_counts()
     where category_id = (select id from public._pgtest_ids where key = 'category_electronics')
       and subcategory_id = (select id from public._pgtest_ids where key = 'category_laptops')$q$,
  '2',
  'anon category counts exclude removed, unpublished and suspended-seller listings'
);

select public._pgtest_expect_scalar(
  'anon',
  null,
  $q$select listing_count::text
     from public.public_listing_category_counts()
     where category_id = (select id from public._pgtest_ids where key = 'category_fashion')
       and subcategory_id is null$q$,
  '1',
  'anon fashion category count matches public listing'
);

select public._pgtest_expect_scalar(
  'authenticated',
  '11111111-1111-4111-8111-111111111102',
  $q$select coalesce(sum(listing_count), 0)::text
     from public.public_listing_category_counts()$q$,
  '3',
  'seller category counts exclude hidden and non-published listings'
);

select count(*) as passed_checks from public._pgtest_results;

rollback;

