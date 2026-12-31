-- CTMarket — seller onboarding, automatic approval and product visibility tests
-- Self-contained PGlite/PostgreSQL suite for
-- 20261217120000_seller_onboarding_visibility.sql. Runs inside a transaction
-- and rolls back every fixture. Never run against production.

begin;

create table public._onbtest_results (label text not null);

create or replace function public._onbtest_claims(p_role text, p_uid uuid)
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

create or replace function public._onbtest_exec_as(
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
  perform set_config('request.jwt.claims', public._onbtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._onbtest_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._onbtest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._onbtest_results (label) values (p_label);
end;
$$;

create or replace function public._onbtest_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._onbtest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._onbtest_results (label) values (p_label);
end;
$$;

create or replace function public._onbtest_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._onbtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._onbtest_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._onbtest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._onbtest_results (label) values (p_label);
end;
$$;

create or replace function public._onbtest_assert(
  p_condition boolean, p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._onbtest_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('33333333-3333-4333-8333-333333333301', 'founder@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Onboarding Founder"}'::jsonb),
  ('33333333-3333-4333-8333-333333333302', 'seller-one@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Aminata Kamara","account_type":"seller","phone":"+23276111222","area":"Freetown","district_slug":"western-urban"}'::jsonb),
  ('33333333-3333-4333-8333-333333333303', 'seller-two@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Musa Bangura","account_type":"seller","phone":"076123456","area":"Freetown","district_slug":"western-urban"}'::jsonb),
  ('33333333-3333-4333-8333-333333333304', 'buyer@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Buyer One","account_type":"customer"}'::jsonb),
  ('33333333-3333-4333-8333-333333333305', 'legacy-verified@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Legacy Verified Seller","account_type":"seller","phone":"+23277000111","area":"Freetown","district_slug":"western-urban"}'::jsonb),
  ('33333333-3333-4333-8333-333333333306', 'legacy-rejected@onb.test', 'authenticated', 'authenticated',
   '{"full_name":"Legacy Rejected Seller","account_type":"seller","phone":"+23277000222","area":"Freetown","district_slug":"western-urban"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('33333333-3333-4333-8333-333333333301', 'founder');

create table public._onbtest_ids (key text primary key, id uuid not null);
grant select on table public._onbtest_ids to anon, authenticated;

insert into public._onbtest_ids (key, id) values
  ('seller1_profile', (select id from public.seller_profiles where user_id = '33333333-3333-4333-8333-333333333302')),
  ('seller2_profile', (select id from public.seller_profiles where user_id = '33333333-3333-4333-8333-333333333303')),
  ('other_seller_profile', (select id from public.seller_profiles where user_id = '33333333-3333-4333-8333-333333333305')),
  ('rejected_profile', (select id from public.seller_profiles where user_id = '33333333-3333-4333-8333-333333333306')),
  ('district_western_urban', (select id from public.districts where slug = 'western-urban')),
  ('district_kailahun', (select id from public.districts where slug = 'kailahun')),
  ('locality_freetown', (
    select l.id from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'western-urban' and l.slug = 'freetown'
  )),
  ('locality_kailahun', (
    select l.id from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'kailahun' and l.slug = 'kailahun'
  )),
  ('category_electronics', (select id from public.categories where slug = 'electronics' and parent_id is null)),
  ('category_laptops', (select id from public.categories where slug = 'laptops-computers')),
  ('category_fashion', (select id from public.categories where slug = 'fashion' and parent_id is null));

-- Existing legacy verified seller (simulates pre-migration production data).
update public.seller_profiles
set seller_type = 'business',
    store_name = 'Legacy Verified Store',
    legal_name = 'Legacy Verified Seller',
    contact_phone = '+23277000111',
    city = 'Freetown',
    area = 'Central',
    description = 'A long-standing verified seller store used for compatibility tests.',
    business_address = '10 Legacy Road, Freetown',
    business_category = 'General goods',
    district_id = (select id from public._onbtest_ids where key = 'district_western_urban'),
    locality_id = (select id from public._onbtest_ids where key = 'locality_freetown'),
    verification_status = 'verified',
    verified_at = now()
where user_id = '33333333-3333-4333-8333-333333333305';

-- Existing legacy rejected seller (verification_status rejected, onboarding incomplete).
update public.seller_profiles
set verification_status = 'rejected',
    verified_at = null
where user_id = '33333333-3333-4333-8333-333333333306';

-- ---------------------------------------------------------------------------
-- A. Registration: immediate seller profile stub, no self-approval
-- ---------------------------------------------------------------------------

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$select (onboarding_status || ':' || verification_status || ':' || store_name
            || ':' || legal_name || ':' || coalesce(contact_phone, 'null')
            || ':' || coalesce(city, 'null') || ':' || coalesce(description, 'null')
            || ':' || coalesce(profile_photo_path, 'null')
            || ':' || profile_photo_consent::text)
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  'incomplete:pending:Aminata Kamara:Aminata Kamara:+23276111222:null:null:null:false',
  'A1: seller signup creates incomplete seller profile stub immediately'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$select account_type from public.profiles where id = '33333333-3333-4333-8333-333333333302'$q$,
  'seller',
  'A2: seller signup profile has account_type seller'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333303',
  $q$select count(*)::text from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333303'$q$,
  '1',
  'A3: second seller signup creates seller profile stub'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333304',
  $q$select count(*)::text from public.seller_profiles$q$,
  '0',
  'A4: customer signup does not create a seller profile'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333304',
  $q$select account_type from public.profiles where id = '33333333-3333-4333-8333-333333333304'$q$,
  'customer',
  'A5: customer signup profile remains customer'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333305',
  $q$select onboarding_status || ':' || verification_status
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333305'$q$,
  'approved:verified',
  'A6: legacy verified seller is synced to onboarding approved'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333306',
  $q$select onboarding_status || ':' || verification_status
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333306'$q$,
  'incomplete:rejected',
  'A7: legacy rejected seller starts onboarding incomplete'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333304',
  $q$insert into public.seller_profiles (user_id, seller_type, store_name, verification_status)
     values ('33333333-3333-4333-8333-333333333304', 'individual', 'Self Approved', 'verified')$q$,
  '42501',
  'A8: customer cannot insert a pre-verified seller profile'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set verification_status = 'verified'
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'A9: seller cannot directly update verification_status'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set onboarding_status = 'approved'
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'A10: seller cannot directly update onboarding_status column'
);

select public._onbtest_err(
  'postgres',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set onboarding_status = 'approved'
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'A11: verification trigger blocks self-approval even if RLS is bypassed'
);

select public._onbtest_err(
  'postgres',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set profile_photo_path = '33333333-3333-4333-8333-333333333302/self.jpg'
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'A12: verification trigger blocks self-written photo fields'
);

select public._onbtest_err(
  'postgres',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set profile_photo_consent = true, profile_photo_consent_at = now()
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'A13: verification trigger blocks self-written consent fields'
);

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles set store_name = 'Hijacked Store'
     where user_id = '33333333-3333-4333-8333-333333333305'$q$,
  'A14: seller update of another seller profile is filtered by RLS'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333305',
  $q$select store_name from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333305'$q$,
  'Legacy Verified Store',
  'A15: other seller profile remained unchanged'
);

-- ---------------------------------------------------------------------------
-- B. Private product creation while onboarding is incomplete
-- ---------------------------------------------------------------------------

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-eligible-laptop', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       (select id from public._onbtest_ids where key = 'category_laptops'),
       'Eligible private laptop listing',
       'A high quality laptop held privately while onboarding is completed.',
       250.50, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', array['Warranty', 'Pickup available'], 'pending_onboarding'
     )$q$,
  'B1: incomplete seller creates private pending_onboarding listing'
);

insert into public._onbtest_ids (key, id)
select 'listing_a', id from public.listings where slug = 'onbtest-eligible-laptop';

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-eligible-fashion', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_fashion'),
       null,
       'Eligible private fashion listing',
       'A fashion item with no subcategory or locality held privately for now.',
       20.00, 'Used',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       null,
       'West', array['Lightly used'], 'pending_onboarding'
     )$q$,
  'B2: incomplete seller creates second private listing without subcategory/locality'
);

insert into public._onbtest_ids (key, id)
select 'listing_b', id from public.listings where slug = 'onbtest-eligible-fashion';

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-moderated', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       null,
       'Moderated pending listing',
       'A private listing that staff will place under moderation hold for tests.',
       30.00, 'Used',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', array['Held'], 'pending_onboarding'
     )$q$,
  'B3: incomplete seller creates third private listing'
);

insert into public._onbtest_ids (key, id)
select 'listing_c', id from public.listings where slug = 'onbtest-moderated';

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-inactive-locality', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       null,
       'Inactive locality pending listing',
       'A private listing in a locality that will be deactivated before approval.',
       40.00, 'Used',
       (select id from public._onbtest_ids where key = 'district_kailahun'),
       (select id from public._onbtest_ids where key = 'locality_kailahun'),
       'Kailahun', array['Local'], 'pending_onboarding'
     )$q$,
  'B4: incomplete seller creates private listing in Kailahun'
);

insert into public._onbtest_ids (key, id)
select 'listing_d', id from public.listings where slug = 'onbtest-inactive-locality';

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-unpublished-held', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_fashion'),
       null,
       'Unpublished legacy held listing',
       'A private listing that will be unpublished before onboarding approval.',
       55.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'West', array['Private'], 'pending_onboarding'
     )$q$,
  'B5: incomplete seller creates fifth private listing'
);

insert into public._onbtest_ids (key, id)
select 'listing_e', id from public.listings where slug = 'onbtest-unpublished-held';

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333303',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-seller-two', '33333333-3333-4333-8333-333333333303',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       (select id from public._onbtest_ids where key = 'category_laptops'),
       'Seller two pending laptop listing',
       'A private laptop listing belonging to the second onboarding seller.',
       60.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'East', array['Boxed'], 'pending_onboarding'
     )$q$,
  'B6: second incomplete seller creates private listing'
);

insert into public._onbtest_ids (key, id)
select 'listing_f', id from public.listings where slug = 'onbtest-seller-two';

-- Legacy verified seller can still publish immediately.
select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333305',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-legacy-verified', '33333333-3333-4333-8333-333333333305',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       (select id from public._onbtest_ids where key = 'category_laptops'),
       'Legacy verified seller listing',
       'A listing published by a legacy verified seller after the migration.',
       15.00, 'Used',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', array['Tested'], 'published'
     )$q$,
  'B7: legacy verified seller publishes a listing directly'
);

insert into public._onbtest_ids (key, id)
select 'listing_h', id from public.listings where slug = 'onbtest-legacy-verified';

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_h'))::text$q$,
  'true',
  'B8: legacy verified seller listing is publicly visible'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-illegal-published', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Illegal published listing',
       'An incomplete seller attempting to insert a published listing directly.',
       10.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'B9: incomplete seller cannot insert a published listing'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-illegal-unpublished', '33333333-3333-4333-8333-333333333302',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Illegal unpublished listing',
       'An incomplete seller attempting to insert an unpublished listing directly.',
       10.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'unpublished'
     )$q$,
  '42501',
  'B10: incomplete seller cannot insert an unpublished listing'
);

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.listings
     set title = 'Eligible private laptop listing updated'
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  'B11: incomplete seller edits own private listing content'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$update public.listings set status = 'published'
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '42501',
  'B12: incomplete seller cannot publish own private listing'
);

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$select public.seller_set_inventory((select id from public._onbtest_ids where key = 'listing_a'), 5)$q$,
  'B13: incomplete seller can manage inventory for own listing'
);

select public._onbtest_expect_scalar(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$select stock_quantity::text from public.listing_inventory
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '5',
  'B14: inventory stock stored for private listing'
);

select public._onbtest_err(
  'authenticated',
  '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_set_inventory((select id from public._onbtest_ids where key = 'listing_a'), 99)$q$,
  'P0002',
  'B15: other seller cannot change inventory of private listing'
);

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       (select id from public._onbtest_ids where key = 'listing_a'),
       '33333333-3333-4333-8333-333333333302/item-photo.jpg', 0
     )$q$,
  'B16: incomplete seller attaches product photo metadata to private listing'
);

select public._onbtest_ok(
  'authenticated',
  '33333333-3333-4333-8333-333333333302',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '33333333-3333-4333-8333-333333333302/item-photo.jpg'
     )$q$,
  'B17: incomplete seller uploads product photo for private listing'
);

-- Hidden while incomplete across every read surface.
select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_a'))::text$q$,
  'false',
  'B18: private listing is not public before onboarding approval'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '0',
  'B19: anon cannot fetch private listing by id'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '0',
  'B20: buyer cannot fetch private listing by id'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333305',
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '0',
  'B21: other seller cannot fetch private listing by id'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '1',
  'B22: owner sees own private listing in dashboard'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listing_photos
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '0',
  'B23: private listing photo metadata hidden from anon'
);

-- Defense in depth: even a forced published status stays hidden while
-- onboarding is incomplete (central visibility rule).
update public.listings
set status = 'published'
where slug = 'onbtest-eligible-laptop';

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_a'))::text$q$,
  'false',
  'B24: forced published listing stays hidden while seller onboarding incomplete'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '0',
  'B25: forced published listing is not selectable by anon'
);

update public.listings
set status = 'pending_onboarding'
where slug = 'onbtest-eligible-laptop';

-- ---------------------------------------------------------------------------
-- C. Onboarding details, private photograph storage and automatic approval
-- ---------------------------------------------------------------------------

-- Camera/photo storage rules for seller two.
select public._onbtest_expect_scalar(
  'anon', null,
  $q$select (public || ':' || coalesce(file_size_limit::text, 'null') || ':' || array_to_string(allowed_mime_types, ','))
     from storage.buckets where id = 'seller-verification-photos'$q$,
  'false:5242880:image/jpeg,image/png,image/webp',
  'C1: seller verification bucket is private with size and mime limits'
);

select public._onbtest_err(
  'anon', null,
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/live-photo.jpg'
     )$q$,
  '42501',
  'C2: anon cannot upload a seller verification photo'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333302/stolen-photo.jpg'
     )$q$,
  '42501',
  'C3: seller cannot upload into another seller verification folder'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/photo.gif'
     )$q$,
  '42501',
  'C4: verification upload rejects disallowed extension'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/nested/live-photo.jpg'
     )$q$,
  '42501',
  'C5: verification upload rejects nested storage paths'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/live-photo.jpg'
     )$q$,
  'C6: seller uploads live verification photo to own private folder'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/spare-photo.jpg'
     )$q$,
  'C7: seller uploads a second verification photo before approval'
);

-- Completion before details are saved is rejected.
select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/live-photo.jpg', true
     )$q$,
  '22023',
  'C8: completion rejected while mandatory seller information is missing'
);

select public._onbtest_err(
  'anon', null,
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/live-photo.jpg', true
     )$q$,
  '42501',
  'C9: anon cannot complete seller onboarding'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333304/live-photo.jpg', true
     )$q$,
  'P0002',
  'C10: customer without seller profile cannot complete onboarding'
);

-- Detail validation.
select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'company', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C11: onboarding details reject invalid seller type'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'M', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C12: onboarding details reject short store name'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'M', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C13: onboarding details reject short legal name'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '123',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C14: onboarding details reject invalid phone number'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_kailahun'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C15: onboarding details reject locality outside selected district'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', 'abc', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C16: onboarding details reject short physical business address'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'E',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '22023',
  'C17: onboarding details reject short business category'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'Too short'
     )$q$,
  '22023',
  'C18: onboarding details reject short description'
);

select public._onbtest_err(
  'anon', null,
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '42501',
  'C19: anon cannot save onboarding details'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  'C20: seller saves complete onboarding business details'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select (onboarding_status || ':' || verification_status || ':' || store_name
            || ':' || legal_name || ':' || business_category || ':' || business_address
            || ':' || (city is not null)::text)
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333303'$q$,
  'incomplete:pending:Musa Electronics:Musa Bangura:Electronics retail:12 Circular Road, Freetown:true',
  'C21: saved details persist without changing onboarding status'
);

-- Completion checks.
select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/live-photo.jpg', false
     )$q$,
  '22023',
  'C22: completion requires explicit photograph consent'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333302/live-photo.jpg', true
     )$q$,
  '22023',
  'C23: completion rejects a photograph path owned by another seller'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/missing-photo.jpg', true
     )$q$,
  '22023',
  'C24: completion rejects a photograph that was never uploaded'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/../escape.jpg', true
     )$q$,
  '22023',
  'C25: completion rejects path traversal photograph paths'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select (public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/live-photo.jpg', true
     ) ->> 'listings_published')$q$,
  '1',
  'C26: completing onboarding auto-approves and auto-publishes eligible listing'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select (onboarding_status = 'approved'
            and verification_status = 'verified'
            and profile_photo_path = '33333333-3333-4333-8333-333333333303/live-photo.jpg'
            and profile_photo_consent
            and profile_photo_consent_at is not null
            and profile_photo_submitted_at is not null
            and onboarding_submitted_at is not null
            and onboarding_approved_at is not null
            and verified_at is not null)::text
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333303'$q$,
  'true',
  'C27: automatic approval records status, photo, consent and timestamps'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select count(*)::text from public.seller_notifications
     where kind = 'onboarding_approved'$q$,
  '1',
  'C28: seller receives automatic onboarding approval notification'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select count(*)::text from public.admin_audit_log
     where action = 'seller.onboarding_approved'
       and target_id = (select id::text from public._onbtest_ids where key = 'seller2_profile')
       and details ->> 'automatic' = 'true'
       and details ->> 'listings_published' = '1'$q$,
  '1',
  'C29: automatic approval is recorded in the audit log'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select count(*)::text from public.admin_audit_log$q$,
  '0',
  'C30: sellers cannot read the admin audit log'
);

select public._onbtest_err(
  'anon', null,
  $q$select count(*) from public.admin_audit_log$q$,
  '42501',
  'C31: anon cannot read the admin audit log'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_f')$q$,
  '1',
  'C32: auto-published listing becomes visible to anon'
);

-- Approved seller can now publish new listings directly.
select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into public.listings (
       slug, seller_id, category_id, subcategory_id, title, description,
       price, condition, district_id, locality_id, area, features, status
     ) values (
       'onbtest-seller-two-published', '33333333-3333-4333-8333-333333333303',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       null,
       'Seller two published listing',
       'A new listing published directly after onboarding was approved.',
       12.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'East', array['New'], 'published'
     )$q$,
  'C33: approved seller publishes new listing directly'
);

insert into public._onbtest_ids (key, id)
select 'listing_g', id from public.listings where slug = 'onbtest-seller-two-published';

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-approved-pending', '33333333-3333-4333-8333-333333333303',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Approved seller pending listing',
       'Approved sellers cannot create listings that start private again.',
       12.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'pending_onboarding'
     )$q$,
  '42501',
  'C34: approved seller cannot create new pending_onboarding listings'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-approved-removed', '33333333-3333-4333-8333-333333333303',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Approved seller removed listing',
       'Sellers must never be able to insert listings in removed status.',
       12.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'removed'
     )$q$,
  '42501',
  'C35: approved seller cannot create a removed listing'
);

select public._onbtest_err(
  'postgres', '33333333-3333-4333-8333-333333333303',
  $q$update public.seller_profiles set onboarding_status = 'suspended'
     where user_id = '33333333-3333-4333-8333-333333333303'$q$,
  '42501',
  'C36: approved seller cannot self-suspend or self-modify onboarding status'
);

-- ---------------------------------------------------------------------------
-- D. Automatic publication of eligible products for seller one
-- ---------------------------------------------------------------------------

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333302/live-photo.jpg'
     )$q$,
  'D1: seller one uploads live verification photo'
);

-- Prepare ineligible listings before approval.
update public.listings
set moderation_note = 'Held for review by staff',
    moderated_by = '33333333-3333-4333-8333-333333333301',
    moderated_at = now()
where slug = 'onbtest-moderated';

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_set_locality_active(
       (select id from public._onbtest_ids where key = 'locality_kailahun'), false
     )$q$,
  'D2: founder deactivates Kailahun locality'
);

update public.listings
set status = 'unpublished'
where slug = 'onbtest-unpublished-held';

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333302/live-photo.jpg', true
     )$q$,
  '22023',
  'D3: completion rejected before business details are saved'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.seller_save_onboarding_details(
       'individual', 'Aminata Fabrics and Gadgets', 'Aminata Kamara', '+23276111222',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '45 Siaka Stevens Street, Freetown', 'Fashion and Electronics',
       'Quality fashion items, laptops and accessories sold from central Freetown.'
     )$q$,
  'D4: seller one saves onboarding business details'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select (onboarding_status || ':' || verification_status)
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  'incomplete:pending',
  'D5: saving details never self-approves onboarding'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select seller_name from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  'Aminata Fabrics and Gadgets',
  'D6: listing seller snapshot refreshes from saved store name'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select (public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333302/live-photo.jpg', true
     ) ->> 'listings_published')$q$,
  '2',
  'D7: automatic approval publishes only the two eligible listings'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select string_agg(key || '=' || status, ',' order by key)
     from (
       select i.key,
              (select status from public.listings l where l.id = i.id) as status
       from public._onbtest_ids i
       where i.key in ('listing_a', 'listing_b', 'listing_c', 'listing_d', 'listing_e')
     ) s$q$,
  'listing_a=published,listing_b=published,listing_c=pending_onboarding,listing_d=pending_onboarding,listing_e=unpublished',
  'D8: eligible listings auto-published while moderated, inactive-locality and unpublished stay hidden'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select (title = 'Eligible private laptop listing updated'
            and price = 250.50
            and condition = 'New'
            and features = array['Warranty', 'Pickup available']
            and subcategory_id = (select id from public._onbtest_ids where key = 'category_laptops')
            and locality_id = (select id from public._onbtest_ids where key = 'locality_freetown'))::text
     from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  'true',
  'D9: auto-publication preserves listing information'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select count(*)::text from public.listing_photos
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '1',
  'D10: auto-publication preserves product photo metadata'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select stock_quantity::text from public.listing_inventory
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '5',
  'D11: auto-publication preserves inventory stock'
);

-- Buyer read surfaces.
select public._onbtest_expect_scalar(
  'anon', null,
  $q$select string_agg(key || '=' || public.listing_is_public(i.id)::text, ',' order by key)
     from public._onbtest_ids i
     where i.key in ('listing_a', 'listing_b', 'listing_c', 'listing_d', 'listing_e', 'listing_h')$q$,
  'listing_a=true,listing_b=true,listing_c=false,listing_d=false,listing_e=false,listing_h=true',
  'D12: central visibility rule exposes only eligible published listings'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where slug in ('onbtest-eligible-laptop', 'onbtest-eligible-fashion',
                    'onbtest-moderated', 'onbtest-inactive-locality',
                    'onbtest-unpublished-held', 'onbtest-seller-two',
                    'onbtest-seller-two-published', 'onbtest-legacy-verified')$q$,
  '5',
  'D13: anon sees only public listings by direct slug query'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where title ilike '%eligible private%'$q$,
  '2',
  'D14: anon search matches only eligible public listings'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where category_id = (select id from public._onbtest_ids where key = 'category_electronics')
       and subcategory_id = (select id from public._onbtest_ids where key = 'category_laptops')$q$,
  '3',
  'D15: anon category browse includes only public eligible listings'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where seller_id = '33333333-3333-4333-8333-333333333302'$q$,
  '2',
  'D16: public seller storefront shows only public listings'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listing_photos
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '1',
  'D17: public photos visible for auto-published listing'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listing_photos
     where listing_id in (
       (select id from public._onbtest_ids where key = 'listing_c'),
       (select id from public._onbtest_ids where key = 'listing_e')
     )$q$,
  '0',
  'D18: photos for hidden listings remain hidden'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select coalesce(sum(listing_count), 0)::text from public.public_listing_category_counts()$q$,
  '5',
  'D19: public category counts include only visible listings'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select stock_quantity::text from public.listing_inventory
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '5',
  'D20: public inventory visible for auto-published listing'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listing_inventory
     where listing_id in (
       (select id from public._onbtest_ids where key = 'listing_c'),
       (select id from public._onbtest_ids where key = 'listing_d'),
       (select id from public._onbtest_ids where key = 'listing_e')
     )$q$,
  '0',
  'D21: inventory of hidden listings is not public'
);

-- Checkout: eligible listing can be ordered; hidden listings cannot.
select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_a'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555501'
     )$q$,
  'D22: buyer can check out an auto-published listing'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select stock_quantity::text from public.listing_inventory
     where listing_id = (select id from public._onbtest_ids where key = 'listing_a')$q$,
  '4',
  'D23: checkout decremented inventory of auto-published listing'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select count(*)::text from public.orders$q$,
  '1',
  'D24: buyer order recorded for auto-published listing'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_c'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555502'
     )$q$,
  'P0002',
  'D25: moderated listing cannot be purchased'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_d'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555503'
     )$q$,
  'P0002',
  'D26: listing in inactive locality cannot be purchased'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_e'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555504'
     )$q$,
  'P0002',
  'D27: unpublished legacy listing cannot be purchased'
);

-- ---------------------------------------------------------------------------
-- E. Founder administration: suspend, reinstate, revoke
-- ---------------------------------------------------------------------------

select public._onbtest_err(
  'anon', null,
  $q$select public.admin_suspend_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Suspicious listings reported'
     )$q$,
  '42501',
  'E1: anon cannot suspend sellers'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.admin_suspend_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Suspicious listings reported'
     )$q$,
  '42501',
  'E2: non-founder seller cannot suspend another seller'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_suspend_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'), 'ab'
     )$q$,
  '22023',
  'E3: suspension requires a reason between 3 and 500 characters'
);

select public._onbtest_err(
  'anon', null,
  $q$select public.admin_reinstate_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'), 'x'
     )$q$,
  '42501',
  'E4: anon cannot reinstate sellers'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.admin_reinstate_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'), 'x'
     )$q$,
  '42501',
  'E5: non-founder seller cannot reinstate sellers'
);

select public._onbtest_err(
  'anon', null,
  $q$select public.admin_revoke_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Policy violation confirmed'
     )$q$,
  '42501',
  'E6: anon cannot revoke sellers'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.admin_revoke_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Policy violation confirmed'
     )$q$,
  '42501',
  'E7: non-founder seller cannot revoke sellers'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_suspend_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Suspicious listings reported by buyers'
     )$q$,
  'E8: founder suspends seller'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select (onboarding_status || ':' || verification_status)
     from public.seller_profiles
     where id = (select id from public._onbtest_ids where key = 'seller2_profile')$q$,
  'suspended:suspended',
  'E9: suspension updates onboarding and legacy verification status'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_f'))::text
     || ':' || public.listing_is_public((select id from public._onbtest_ids where key = 'listing_g'))::text$q$,
  'false:false',
  'E10: suspended seller listings are hidden by central visibility rule'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where seller_id = '33333333-3333-4333-8333-333333333303'$q$,
  '0',
  'E11: anon cannot fetch suspended seller listings by storefront or id'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select coalesce(sum(listing_count), 0)::text from public.public_listing_category_counts()$q$,
  '3',
  'E12: public category counts exclude suspended seller listings'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select count(*)::text from public.listings
     where seller_id = '33333333-3333-4333-8333-333333333303'$q$,
  '2',
  'E13: suspended seller retains dashboard access to own listings'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-suspended-new', '33333333-3333-4333-8333-333333333303',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Suspended seller new listing',
       'A suspended seller must not be able to create any new listing.',
       12.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'E14: suspended seller cannot create listings'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$update public.listings
     set title = 'Suspended seller edited title'
     where id = (select id from public._onbtest_ids where key = 'listing_f')$q$,
  '42501',
  'E15: suspended seller cannot edit listing content'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$update public.listings set status = 'unpublished'
     where id = (select id from public._onbtest_ids where key = 'listing_g')$q$,
  'E16: suspended seller may take down own listing'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_set_inventory(
       (select id from public._onbtest_ids where key = 'listing_f'), 3
     )$q$,
  '42501',
  'E17: suspended seller cannot manage inventory'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '42501',
  'E18: suspended seller cannot update onboarding details'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333303/live-photo.jpg', true
     )$q$,
  '42501',
  'E19: suspended seller cannot complete onboarding'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333303/suspended-photo.jpg'
     )$q$,
  '42501',
  'E20: suspended seller cannot upload verification photos'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '33333333-3333-4333-8333-333333333303/suspended-item.jpg'
     )$q$,
  '42501',
  'E21: suspended seller cannot upload listing photos'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_f'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555505'
     )$q$,
  'P0002',
  'E22: suspended seller listing cannot be purchased'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_reinstate_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Investigation cleared seller'
     )$q$,
  'E23: founder reinstates suspended seller'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select (onboarding_status || ':' || verification_status)
     from public.seller_profiles
     where id = (select id from public._onbtest_ids where key = 'seller2_profile')$q$,
  'approved:verified',
  'E24: reinstatement restores approved onboarding status'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_f'))::text
     || ':' || public.listing_is_public((select id from public._onbtest_ids where key = 'listing_g'))::text$q$,
  'true:false',
  'E25: reinstatement restores visibility of published listing only'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$update public.listings set status = 'published'
     where id = (select id from public._onbtest_ids where key = 'listing_g')$q$,
  'E26: reinstated seller can republish previously unpublished listing'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_set_inventory(
       (select id from public._onbtest_ids where key = 'listing_f'), 2
     )$q$,
  'E27: reinstated seller can manage inventory again'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333304',
  $q$select public.place_order(
       jsonb_build_array(jsonb_build_object(
         'listing_id', (select id from public._onbtest_ids where key = 'listing_f'),
         'quantity', 1
       )),
       'Buyer One', '+23276999888',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       '22 Test Avenue, Freetown', null,
       '55555555-5555-4555-8555-555555555506'
     )$q$,
  'E28: buyer can purchase reinstated seller listing'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select string_agg(kind, ',' order by kind)
     from public.seller_notifications
     where kind in ('onboarding_approved', 'seller_reinstated')$q$,
  'onboarding_approved,seller_reinstated',
  'E29: reinstatement notification stored for seller'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select count(*)::text from public.admin_audit_log
     where action = 'seller.reinstate'
       and target_id = (select id::text from public._onbtest_ids where key = 'seller2_profile')$q$,
  '1',
  'E30: reinstatement recorded in audit log'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_reinstate_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'), 'Already approved'
     )$q$,
  '22023',
  'E31: cannot reinstate a seller who is not suspended or revoked'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_revoke_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Policy violation confirmed by review'
     )$q$,
  'E32: founder revokes seller privileges'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select (onboarding_status || ':' || verification_status || ':' || (verified_at is null)::text)
     from public.seller_profiles
     where id = (select id from public._onbtest_ids where key = 'seller2_profile')$q$,
  'revoked:rejected:true',
  'E33: revocation sets revoked onboarding and clears verification timestamp'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_f'))::text
     || ':' || public.listing_is_public((select id from public._onbtest_ids where key = 'listing_g'))::text$q$,
  'false:false',
  'E34: revoked seller listings are hidden immediately'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select public.seller_save_onboarding_details(
       'business', 'Musa Electronics', 'Musa Bangura', '+23276123456',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'Central', '12 Circular Road, Freetown', 'Electronics retail',
       'A trusted Freetown shop selling quality electronics and accessories.'
     )$q$,
  '42501',
  'E35: revoked seller cannot update onboarding details'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select presence from (
     select case when exists (
       select 1 from public.seller_notifications where kind = 'seller_revoked'
     ) then 'yes' else 'no' end as presence
   ) s$q$,
  'yes',
  'E36: revocation notification stored for seller'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_reinstate_seller(
       (select id from public._onbtest_ids where key = 'seller2_profile'),
       'Revocation appeal accepted'
     )$q$,
  'E37: founder can reinstate a revoked seller'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where seller_id = '33333333-3333-4333-8333-333333333303'$q$,
  '2',
  'E38: reinstated revoked seller listings become visible again'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select string_agg(action, ',' order by action)
     from (
       select distinct action
       from public.admin_audit_log
       where target_id = (select id::text from public._onbtest_ids where key = 'seller2_profile')
     ) a$q$,
  'seller.onboarding_approved,seller.reinstate,seller.revoke,seller.suspend',
  'E39: seller administration actions are audited'
);

-- Account-level suspension also hides listings through the central rule.
select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_set_account_suspension(
       '33333333-3333-4333-8333-333333333305', true, 'Routine account compliance check'
     )$q$,
  'E40: founder applies account-level suspension to legacy seller'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_h'))::text$q$,
  'false',
  'E41: account-suspended seller listings are hidden'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select public.admin_set_account_suspension(
       '33333333-3333-4333-8333-333333333305', false, null
     )$q$,
  'E42: founder lifts account-level suspension'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_h'))::text$q$,
  'true',
  'E43: listing visibility restored after account suspension lifted'
);

-- ---------------------------------------------------------------------------
-- F. Security: helper grants, private photographs, notifications, ownership
-- ---------------------------------------------------------------------------

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('authenticated', 'public.publish_eligible_pending_listings(uuid)', 'EXECUTE')
       or has_function_privilege('anon', 'public.publish_eligible_pending_listings(uuid)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.verification_photo_path_valid(text, uuid)', 'EXECUTE')
       or has_function_privilege('anon', 'public.verification_photo_path_valid(text, uuid)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.sync_seller_onboarding_status()', 'EXECUTE')
     )::text$q$,
  'false',
  'F1: internal onboarding helper functions are not executable by clients'
);

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('anon', 'public.seller_save_onboarding_details(text,text,text,text,uuid,uuid,text,text,text,text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.seller_complete_onboarding(text,boolean)', 'EXECUTE')
       or has_function_privilege('anon', 'public.admin_suspend_seller(uuid,text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.admin_reinstate_seller(uuid,text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.admin_revoke_seller(uuid,text)', 'EXECUTE')
     )::text$q$,
  'false',
  'F2: anon cannot execute onboarding or administration RPCs'
);

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('authenticated', 'public.seller_save_onboarding_details(text,text,text,text,uuid,uuid,text,text,text,text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.seller_complete_onboarding(text,boolean)', 'EXECUTE')
     )::text$q$,
  'true',
  'F3: authenticated sellers can execute onboarding RPCs'
);

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_column_privilege('authenticated', 'public.seller_profiles', 'onboarding_status', 'UPDATE')
       or has_column_privilege('authenticated', 'public.seller_profiles', 'profile_photo_path', 'UPDATE')
       or has_column_privilege('authenticated', 'public.seller_profiles', 'profile_photo_consent', 'UPDATE')
       or has_column_privilege('authenticated', 'public.seller_profiles', 'legal_name', 'UPDATE')
       or has_column_privilege('authenticated', 'public.seller_profiles', 'business_category', 'UPDATE')
     )::text$q$,
  'false',
  'F4: onboarding columns are not directly writable by authenticated clients'
);

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select has_column_privilege('authenticated', 'public.seller_profiles', 'onboarding_status', 'SELECT')::text$q$,
  'true',
  'F5: sellers can read onboarding status through RLS-controlled select'
);

select public._onbtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('authenticated', 'public.seller_notifications', 'INSERT')
       or has_table_privilege('anon', 'public.seller_notifications', 'SELECT')
     )::text$q$,
  'false',
  'F6: notifications are read-only for authenticated clients and hidden from anon'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select relrowsecurity::text from pg_catalog.pg_class
     where oid = 'public.seller_notifications'::regclass$q$,
  'true',
  'F7: seller_notifications has row level security enabled'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$insert into public.seller_notifications (user_id, kind, title, body)
     values ('33333333-3333-4333-8333-333333333302', 'onboarding_approved', 'Fake', 'Fake notice')$q$,
  '42501',
  'F8: sellers cannot forge notifications'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '0',
  'F9: anon cannot list private verification photos'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '1',
  'F10: seller sees only own verification photo'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '2',
  'F11: second seller sees only own verification photos'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333305',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '0',
  'F12: other seller cannot see any verification photos'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333301',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '3',
  'F13: founder can access all verification photos'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select count(*)::text from public.seller_notifications
     where user_id = '33333333-3333-4333-8333-333333333303'$q$,
  '0',
  'F14: sellers cannot read another seller notifications'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select count(*)::text from public.seller_notifications
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '1',
  'F15: seller reads own onboarding notification'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$delete from storage.objects
     where bucket_id = 'seller-verification-photos'
       and name = '33333333-3333-4333-8333-333333333303/spare-photo.jpg'$q$,
  'F16: approved seller delete of verification photo is filtered by RLS'
);

select public._onbtest_assert(
  exists (
    select 1 from storage.objects
    where bucket_id = 'seller-verification-photos'
      and name = '33333333-3333-4333-8333-333333333303/spare-photo.jpg'
  ),
  'F17: approved seller cannot delete submitted verification photo'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$delete from storage.objects
     where bucket_id = 'seller-verification-photos'
       and name = '33333333-3333-4333-8333-333333333302/live-photo.jpg'$q$,
  'F18: other seller delete of verification photo is filtered by RLS'
);

select public._onbtest_assert(
  exists (
    select 1 from storage.objects
    where bucket_id = 'seller-verification-photos'
      and name = '33333333-3333-4333-8333-333333333302/live-photo.jpg'
  ),
  'F19: other seller cannot delete another seller verification photo'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$update public.listings set title = 'Hacked listing title'
     where id = (select id from public._onbtest_ids where key = 'listing_f')$q$,
  'F20: seller update of another seller listing is filtered by RLS'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333303',
  $q$select title from public.listings
     where id = (select id from public._onbtest_ids where key = 'listing_f')$q$,
  'Seller two pending laptop listing',
  'F21: other seller listing title remained unchanged'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.seller_set_inventory(
       (select id from public._onbtest_ids where key = 'listing_f'), 3
     )$q$,
  'P0002',
  'F22: seller cannot update inventory for another seller listing'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$insert into public.listing_photos (listing_id, storage_path, sort_order)
     values (
       (select id from public._onbtest_ids where key = 'listing_f'),
       '33333333-3333-4333-8333-333333333302/other-product.jpg', 0
     )$q$,
  '42501',
  'F23: seller cannot attach photo metadata to another seller listing'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'listing-photos',
       '33333333-3333-4333-8333-333333333303/other-product.jpg'
     )$q$,
  '42501',
  'F24: seller cannot upload listing photo into another seller folder'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.publish_eligible_pending_listings('33333333-3333-4333-8333-333333333302')$q$,
  '42501',
  'F25: sellers cannot call the internal auto-publication helper'
);

select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333302',
  $q$select public.verification_photo_path_valid(
       '33333333-3333-4333-8333-333333333302/live-photo.jpg',
       '33333333-3333-4333-8333-333333333302'
     )$q$,
  '42501',
  'F26: sellers cannot call the internal photo path helper'
);

select public._onbtest_err(
  'postgres', '33333333-3333-4333-8333-333333333302',
  $q$update public.seller_profiles
     set onboarding_status = 'suspended', verification_status = 'suspended'
     where user_id = '33333333-3333-4333-8333-333333333302'$q$,
  '42501',
  'F27: verification trigger blocks combined status overwrite even with RLS bypassed'
);

-- ---------------------------------------------------------------------------
-- G. Compatibility: legacy verified and rejected sellers
-- ---------------------------------------------------------------------------

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333305',
  $q$update public.listings set status = 'unpublished'
     where id = (select id from public._onbtest_ids where key = 'listing_h')$q$,
  'G1: legacy verified seller can unpublish own listing'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select public.listing_is_public((select id from public._onbtest_ids where key = 'listing_h'))::text$q$,
  'false',
  'G2: unpublished legacy listing is hidden'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333305',
  $q$update public.listings set status = 'published'
     where id = (select id from public._onbtest_ids where key = 'listing_h')$q$,
  'G3: legacy verified seller can republish own listing'
);

-- Legacy rejected seller re-completes onboarding through the same flow.
select public._onbtest_err(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-rejected-illegal', '33333333-3333-4333-8333-333333333306',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Rejected seller listing',
       'A rejected seller with incomplete onboarding cannot publish directly.',
       20.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'G4: legacy rejected seller cannot publish before completing onboarding'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'seller-verification-photos',
       '33333333-3333-4333-8333-333333333306/live-photo.jpg'
     )$q$,
  'G5: legacy rejected seller can upload a new live photo'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$select public.seller_save_onboarding_details(
       'individual', 'Recovered Seller Store', 'Legacy Rejected Seller', '+23277000222',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       'East', '88 Recovery Street, Freetown', 'Second-hand goods',
       'A previously rejected seller now submitting complete onboarding details.'
     )$q$,
  'G6: legacy rejected seller saves onboarding details'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$select (onboarding_status || ':' || verification_status)
     from public.seller_profiles
     where user_id = '33333333-3333-4333-8333-333333333306'$q$,
  'incomplete:pending',
  'G7: editing details re-queues a rejected seller to pending without self-approval'
);

select public._onbtest_expect_scalar(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$select (public.seller_complete_onboarding(
       '33333333-3333-4333-8333-333333333306/live-photo.jpg', true
     ) ->> 'onboarding_status')$q$,
  'approved',
  'G8: legacy rejected seller is automatically approved after completing onboarding'
);

select public._onbtest_ok(
  'authenticated', '33333333-3333-4333-8333-333333333306',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'onbtest-recovered-seller', '33333333-3333-4333-8333-333333333306',
       (select id from public._onbtest_ids where key = 'category_electronics'),
       'Recovered seller listing',
       'A listing published after onboarding was automatically approved.',
       20.00, 'New',
       (select id from public._onbtest_ids where key = 'district_western_urban'),
       (select id from public._onbtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  'G9: approved legacy rejected seller can publish a listing'
);

select public._onbtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listings
     where slug = 'onbtest-recovered-seller'$q$,
  '1',
  'G10: recovered seller listing is publicly visible'
);

select count(*) as passed_checks from public._onbtest_results;

rollback;
