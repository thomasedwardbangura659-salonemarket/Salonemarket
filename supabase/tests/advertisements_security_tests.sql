-- CITYMarket — advertisements / flyers security, visibility and moderation tests
-- Self-contained PGlite/PostgreSQL suite for
-- 20261218120000_advertisements.sql plus the 20261227180000 follow-up migration.
-- Runs inside a transaction and rolls back
-- every fixture. Never run against production.

begin;

create table public._adtest_results (label text not null);

create or replace function public._adtest_claims(p_role text, p_uid uuid)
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

create or replace function public._adtest_exec_as(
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
  perform set_config('request.jwt.claims', public._adtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._adtest_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._adtest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._adtest_results (label) values (p_label);
end;
$$;

create or replace function public._adtest_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._adtest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._adtest_results (label) values (p_label);
end;
$$;

create or replace function public._adtest_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._adtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._adtest_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._adtest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._adtest_results (label) values (p_label);
end;
$$;

create or replace function public._adtest_assert(
  p_condition boolean, p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._adtest_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('44444444-4444-4444-8444-444444444401', 'founder@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Ads Founder"}'::jsonb),
  ('44444444-4444-4444-8444-444444444402', 'advertiser@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Mariama Conteh","account_type":"customer","phone":"+23276111222"}'::jsonb),
  ('44444444-4444-4444-8444-444444444403', 'other@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Samuel Koroma","account_type":"customer"}'::jsonb),
  ('44444444-4444-4444-8444-444444444404', 'seller@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Fatmata Sellah","account_type":"seller","phone":"+23277123456"}'::jsonb),
  ('44444444-4444-4444-8444-444444444405', 'suspended@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Suspended Advertiser","account_type":"customer"}'::jsonb),
  ('44444444-4444-4444-8444-444444444406', 'spamlive@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Live Limit Advertiser","account_type":"customer"}'::jsonb),
  ('44444444-4444-4444-8444-444444444407', 'spamdaily@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"Daily Limit Advertiser","account_type":"customer"}'::jsonb),
  ('44444444-4444-4444-8444-444444444408', 'noprofile@ads.test', 'authenticated', 'authenticated',
   '{"full_name":"No Profile Advertiser","account_type":"customer"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('44444444-4444-4444-8444-444444444401', 'founder');

-- Simulate an account without a profile row for storage policy tests.
delete from public.profiles where id = '44444444-4444-4444-8444-444444444408';

create table public._adtest_ids (key text primary key, id uuid not null);
grant select on table public._adtest_ids to anon, authenticated;

insert into public._adtest_ids (key, id) values
  ('cat_property', (select id from public.categories where slug = 'property' and parent_id is null)),
  ('cat_property_rentals', (select id from public.categories where slug = 'property-rentals')),
  ('cat_electronics', (select id from public.categories where slug = 'electronics' and parent_id is null)),
  ('cat_laptops', (select id from public.categories where slug = 'laptops-computers')),
  ('cat_fashion', (select id from public.categories where slug = 'fashion' and parent_id is null)),
  ('cat_mens_clothing', (select id from public.categories where slug = 'mens-clothing')),
  ('cat_jobs', (select id from public.categories where slug = 'jobs' and parent_id is null)),
  ('cat_services', (select id from public.categories where slug = 'services' and parent_id is null)),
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
  ));

-- ---------------------------------------------------------------------------
-- A. Schema, grants, helpers and storage bucket wiring
-- ---------------------------------------------------------------------------

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select relrowsecurity::text from pg_catalog.pg_class
     where oid = 'public.advertisements'::regclass$q$,
  'true',
  'A1: advertisements table has row level security enabled'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('anon', 'public.advertisements', 'INSERT')
       or has_table_privilege('anon', 'public.advertisements', 'UPDATE')
       or has_table_privilege('anon', 'public.advertisements', 'DELETE')
     )::text$q$,
  'false',
  'A2: anon cannot insert, update or delete advertisements'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_table_privilege('anon', 'public.advertisements', 'SELECT')
       and has_table_privilege('authenticated', 'public.advertisements', 'SELECT')
       and has_table_privilege('authenticated', 'public.advertisements', 'INSERT')
       and has_table_privilege('authenticated', 'public.advertisements', 'UPDATE')
       and has_table_privilege('authenticated', 'public.advertisements', 'DELETE')
     )::text$q$,
  'true',
  'A3: table grants allow public reads and signed-in management of own ads'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('authenticated', 'public.guard_advertisement_write()', 'EXECUTE')
       or has_function_privilege('anon', 'public.guard_advertisement_write()', 'EXECUTE')
     )::text$q$,
  'false',
  'A4: advertisement write guard trigger function is not callable by clients'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('anon', 'public.advertisement_renew(uuid,integer)', 'EXECUTE')
       or has_function_privilege('anon', 'public.admin_moderate_advertisement(uuid,text,text)', 'EXECUTE')
     )::text$q$,
  'false',
  'A5: anon cannot execute advertisement renewal or moderation RPCs'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select (
       has_function_privilege('authenticated', 'public.advertisement_renew(uuid,integer)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_moderate_advertisement(uuid,text,text)', 'EXECUTE')
       and has_function_privilege('anon', 'public.advertisement_is_public(uuid)', 'EXECUTE')
     )::text$q$,
  'true',
  'A6: signed-in users can call renewal, founders moderation and everyone the visibility helper'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select (public || ':' || coalesce(file_size_limit::text, 'null') || ':' || array_to_string(allowed_mime_types, ','))
     from storage.buckets where id = 'advertisement-images'$q$,
  'true:52428800:image/jpeg,image/png,image/webp,video/mp4,video/webm',
  'A7: advertisement flyer bucket is public with size and image type limits'
);

select public._adtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from pg_catalog.pg_policies
     where schemaname = 'public' and tablename = 'advertisements'$q$,
  '6',
  'A8: advertisements table has six row level security policies'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public::text from storage.buckets where id = 'seller-verification-photos'$q$,
  'false',
  'A9: private seller verification bucket remains private'
);

-- ---------------------------------------------------------------------------
-- B. Ordinary user (no seller account) creates and publishes a flyer ad
-- ---------------------------------------------------------------------------

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.seller_profiles
     where user_id = '44444444-4444-4444-8444-444444444402'$q$,
  '0',
  'B1: ordinary advertiser has no seller profile'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, subcategory_id, title, description, contact_phone,
       contact_other, district_id, locality_id, area, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_property'),
       (select id from public._adtest_ids where key = 'cat_property_rentals'),
       'House for rent in Freetown',
       'Two bedroom house available for rent in central Freetown.',
       '+23276111222', 'WhatsApp +23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       'Central',
       '44444444-4444-4444-8444-444444444402/house-for-rent.jpg'
     )$q$,
  'B2: ordinary user without a seller account posts a flyer advertisement'
);

insert into public._adtest_ids (key, id)
select 'ad_a', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444402'
  and title = 'House for rent in Freetown';

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (status || ':' || (expires_at > now() + interval '23 hours'
            and expires_at <= now() + interval '25 hours')::text
            || ':' || (renewed_at is null)::text)
     from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'published:true:true',
  'B3: advertisement starts published with a 24 hour expiry'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_a')
     )::text$q$,
  'true',
  'B4: published advertisement is public immediately after checks pass'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '1',
  'B5: anon can read the public advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '1',
  'B6: other signed-in users can read the public advertisement'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, subcategory_id, title, description, contact_phone,
       contact_other, district_id, locality_id, area, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_jobs'),
       null,
       'Shop assistant job in Kailahun',
       'Busy shop looking for a friendly shop assistant to start now.',
       '076123456', null,
       (select id from public._adtest_ids where key = 'district_kailahun'),
       (select id from public._adtest_ids where key = 'locality_kailahun'),
       null,
       '44444444-4444-4444-8444-444444444402/job-vacancy.png'
     )$q$,
  'B7: ordinary user posts a second advertisement without subcategory, area or other contact'
);

insert into public._adtest_ids (key, id)
select 'ad_b', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444402'
  and title = 'Shop assistant job in Kailahun';

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select string_agg(key || '=' || (select status from public.advertisements where id = i.id), ',' order by key)
     from public._adtest_ids i
     where key in ('ad_a', 'ad_b')$q$,
  'ad_a=published,ad_b=published',
  'B8: both advertisements created by the ordinary user are published'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where user_id = '44444444-4444-4444-8444-444444444402'$q$,
  '2',
  'B9: anon sees both public advertisements from the ordinary user'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.seller_profiles
     where user_id = '44444444-4444-4444-8444-444444444402'$q$,
  '0',
  'B10: posting advertisements never creates a seller profile'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone,
       district_id, locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       null,
       'Short video advertisement without category or location',
       'This is a video advertisement with no category or location selected.',
       '+23276111222',
       null,
       null,
       '44444444-4444-4444-8444-444444444402/short-video.mp4'
     )$q$,
  'B10a: video advertisements can be posted without category or location'
);


select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.listings (
       slug, seller_id, category_id, title, description, price, condition,
       district_id, locality_id, features, status
     ) values (
       'adtest-non-seller-listing', '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_electronics'),
       'Non seller listing attempt',
       'A normal advertising account trying to create a seller product listing.',
       10.00, 'New',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       array['Test'], 'published'
     )$q$,
  '42501',
  'B11: ordinary advertiser cannot create seller product listings'
);

select public._adtest_err(
  'anon', null,
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Anon advertisement',
       'An anonymous visitor trying to post an advertisement directly.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/anon-ad.jpg'
     )$q$,
  '42501',
  'B12: anon cannot post advertisements'
);

-- ---------------------------------------------------------------------------
-- C. Content, category, location, expiry and status validation
-- ---------------------------------------------------------------------------

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'ab',
       'A description that is long enough to pass the validation rules.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/title-short.jpg'
     )$q$,
  '23514',
  'C1: advertisement title shorter than 3 characters is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Short description advert',
       'short',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/desc-short.jpg'
     )$q$,
  '23514',
  'C2: advertisement description shorter than 10 characters is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Bad phone advert',
       'An advertisement with an invalid contact telephone number.',
       '123',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/bad-phone.jpg'
     )$q$,
  '23514',
  'C3: invalid contact phone number is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, contact_other,
       district_id, locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Long other contact advert',
       'An advertisement with an overlong other contact method field.',
       '+23276111222', repeat('x', 121),
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/long-contact.jpg'
     )$q$,
  '23514',
  'C4: other contact method longer than 120 characters is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Offer <script>alert(1)</script> now',
       'An advertisement title containing script tags must be rejected.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/html-title.jpg'
     )$q$,
  '22023',
  'C5: HTML script tags in the title are rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Iframe description advert',
       'Great deal <iframe src="x"></iframe> for everyone in town.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/html-desc.jpg'
     )$q$,
  '22023',
  'C6: HTML iframe tags in the description are rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, contact_other,
       district_id, locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Object contact advert',
       'An advertisement with embedded object markup in the contact field.',
       '+23276111222', '<object data="x"></object>',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/html-contact.jpg'
     )$q$,
  '22023',
  'C7: HTML object tags in the other contact field are rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Stolen folder advert',
       'An advertisement pointing at a flyer in another user folder.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444403/stolen-flyer.jpg'
     )$q$,
  '42501',
  'C8: advertisement picture must live in the owner folder'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Bad file type advert',
       'An advertisement using an unsupported flyer image file extension.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/flyer.gif'
     )$q$,
  '42501',
  'C9: unsupported flyer image extension is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path, status
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Removed start advert',
       'A user trying to create an advertisement already in removed status.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/removed-start.jpg', 'removed'
     )$q$,
  '42501',
  'C10: users cannot create advertisements in removed status'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path, status
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Expired start advert',
       'A user trying to create an advertisement already in expired status.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/expired-start.jpg', 'expired'
     )$q$,
  '42501',
  'C11: users cannot create advertisements in expired status'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_laptops'),
       'Subcategory as category advert',
       'An advertisement using a subcategory where a top category is required.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/cat-not-top.jpg'
     )$q$,
  '23514',
  'C12: subcategory cannot be used as the top level category'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, subcategory_id, title, description, contact_phone,
       district_id, locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_property'),
       (select id from public._adtest_ids where key = 'cat_mens_clothing'),
       'Mismatched subcategory advert',
       'An advertisement whose subcategory belongs to a different category.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/sub-mismatch.jpg'
     )$q$,
  '23514',
  'C13: subcategory must belong to the selected category'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Locality district mismatch advert',
       'An advertisement placed in a town outside the selected district.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_kailahun'),
       '44444444-4444-4444-8444-444444444402/loc-mismatch.jpg'
     )$q$,
  '23514',
  'C14: locality must belong to the selected district'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path, expires_at
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Expiry too soon advert',
       'An advertisement that expires in thirty minutes, which is too soon.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/exp-soon.jpg',
       now() + interval '30 minutes'
     )$q$,
  '22023',
  'C15: expiry shorter than 24 hours is rejected on creation'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path, expires_at
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Expiry too far advert',
       'An advertisement that expires in seventy days, beyond the 24-hour cap.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/exp-far.jpg',
       now() + interval '70 days'
     )$q$,
  '22023',
  'C16: expiry longer than 24 hours is rejected on creation'
);

-- Paused advertisement created directly in paused status is allowed.
select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path, status
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Paused community notice',
       'A community notice advertisement saved in the paused status.',
       '+23276999000',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/paused-notice.webp', 'paused'
     )$q$,
  'C17: user can save an advertisement directly in paused status'
);

insert into public._adtest_ids (key, id)
select 'ad_paused', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444402'
  and title = 'Paused community notice';

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_paused')
     )::text$q$,
  'false',
  'C18: paused advertisement is not public'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_paused')$q$,
  '0',
  'C19: anon cannot read a paused advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_paused')$q$,
  '1',
  'C20: owner can read own paused advertisement'
);

-- Category deactivation hides existing ads and blocks new ones.
select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, subcategory_id, title, description, contact_phone,
       district_id, locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_fashion'),
       (select id from public._adtest_ids where key = 'cat_mens_clothing'),
       'Tailor made suits for sale',
       'Handmade suits sewn in Freetown and ready for pickup today.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/suits-sale.jpg'
     )$q$,
  'C21: user posts an advertisement in an active category'
);

insert into public._adtest_ids (key, id)
select 'ad_fashion', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444402'
  and title = 'Tailor made suits for sale';

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_category_active(
       (select id from public._adtest_ids where key = 'cat_fashion'), false
     )$q$,
  'C22: founder deactivates the fashion category'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_fashion')
     )::text$q$,
  'false',
  'C23: advertisement in an inactive category is not public'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_fashion')$q$,
  '0',
  'C24: anon cannot fetch an advertisement in an inactive category'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_fashion'),
       'Inactive category advert',
       'An advertisement attempting to use a category staff deactivated.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/inactive-cat.jpg'
     )$q$,
  '23514',
  'C25: new advertisements cannot use an inactive category'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_category_active(
       (select id from public._adtest_ids where key = 'cat_fashion'), true
     )$q$,
  'C26: founder reactivates the fashion category'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_fashion')
     )::text$q$,
  'true',
  'C27: advertisement becomes public again when its category is reactivated'
);

-- Locality deactivation hides ads in that town only and blocks new ones.
select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_locality_active(
       (select id from public._adtest_ids where key = 'locality_freetown'), false
     )$q$,
  'C28: founder deactivates the Freetown locality'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_a')
     )::text || ':' || public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_b')
     )::text$q$,
  'false:true',
  'C29: only advertisements in the deactivated locality are hidden'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Inactive locality advert',
       'An advertisement attempting to use a town staff deactivated.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/inactive-loc.jpg'
     )$q$,
  '23514',
  'C30: new advertisements cannot use an inactive locality'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_locality_active(
       (select id from public._adtest_ids where key = 'locality_freetown'), true
     )$q$,
  'C31: founder reactivates the Freetown locality'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_a')
     )::text$q$,
  'true',
  'C32: advertisement becomes public again when its locality is reactivated'
);

-- ---------------------------------------------------------------------------
-- D. Ownership: users can only manage their own advertisements
-- ---------------------------------------------------------------------------

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_paused')$q$,
  '0',
  'D1: another user cannot read a paused advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_paused')$q$,
  '1',
  'D2: founder can read any advertisement including paused ones'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$with changed as (
       update public.advertisements set title = 'Hijacked advert title'
       where id = (select id from public._adtest_ids where key = 'ad_a')
       returning 1
     )
     select count(*)::text from changed$q$,
  '0',
  'D3: another user update of an advertisement is filtered by RLS'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select title from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'House for rent in Freetown',
  'D4: other user could not change the advertisement title'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$with removed as (
       delete from public.advertisements
       where id = (select id from public._adtest_ids where key = 'ad_a')
       returning 1
     )
     select count(*)::text from removed$q$,
  '0',
  'D5: another user delete of an advertisement is filtered by RLS'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '1',
  'D6: advertisement still exists after another user delete attempt'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Forged ownership advert',
       'Another user trying to create an advertisement for someone else.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444403/forged.jpg'
     )$q$,
  '42501',
  'D7: users cannot create advertisements for another account'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements
     set title = 'House for rent in Freetown (updated)',
         description = 'Three bedroom house available for rent in central Freetown.'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'D8: owner can edit own advertisement content'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select title from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'House for rent in Freetown (updated)',
  'D9: edited advertisement title is publicly visible'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements
     set image_path = '44444444-4444-4444-8444-444444444402/house-for-rent-v2.jpg'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'D10: owner can replace the advertisement picture with another own upload'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements
     set user_id = '44444444-4444-4444-8444-444444444403'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '42501',
  'D11: an advertisement cannot be transferred to another account'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set status = 'removed'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '42501',
  'D12: users cannot mark their own advertisement removed'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set status = 'expired'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '42501',
  'D13: users cannot manually expire their advertisement'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set expires_at = now() + interval '40 days'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '42501',
  'D14: expiry cannot be changed directly, only through renewal'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set status = 'paused'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'D15: owner can pause own advertisement'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_a')
     )::text$q$,
  'false',
  'D16: paused advertisement is hidden from the public'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '0',
  'D17: anon cannot read a paused advertisement by id'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set status = 'published'
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  'D18: owner can resume own paused advertisement'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_a')$q$,
  '1',
  'D19: resumed advertisement is public again'
);

-- ---------------------------------------------------------------------------
-- E. Expiry and renewal rules
-- ---------------------------------------------------------------------------

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444402',
       (select id from public._adtest_ids where key = 'cat_jobs'),
       'Event notice for Bo market',
       'Community event notice with music, food and family activities.',
       '+23276111222',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444402/event-notice.jpg'
     )$q$,
  'E1: user posts an advertisement that will later expire'
);

insert into public._adtest_ids (key, id)
select 'ad_exp', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444402'
  and title = 'Event notice for Bo market';

-- Simulate time passing: advertisement expired ten days ago.
update public.advertisements
set created_at = now() - interval '40 days',
    expires_at = now() - interval '10 days',
    status = 'expired'
where id = (select id from public._adtest_ids where key = 'ad_exp');

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_exp')
     )::text$q$,
  'false',
  'E2: expired advertisement is not public'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  '0',
  'E3: anon cannot read an expired advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  '1',
  'E4: owner can still read own expired advertisement'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.advertisements set status = 'published'
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  '42501',
  'E5: expired advertisement cannot be republished without renewal'
);

select public._adtest_err(
  'anon', null,
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_exp'), 1
     )$q$,
  '42501',
  'E6: anon cannot renew advertisements'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_exp'), 1
     )$q$,
  '42501',
  'E7: another user cannot renew someone else advertisement'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_exp'), 10
     )$q$,
  '22023',
  'E8: renewal rejects durations other than 24 hours'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_exp'), null::integer
     )$q$,
  '22023',
  'E9: renewal with no number of days is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.advertisement_renew('44444444-4444-4444-8444-444444449999', 1)$q$,
  'P0002',
  'E10: renewing a missing advertisement is rejected'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_paused'), 1
     ) ->> 'status')$q$,
  'paused',
  'E11: renewing a paused live advertisement keeps it paused'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (expires_at > now() + interval '47 hours'
            and expires_at <= now() + interval '49 hours'
            and renewed_at is not null)::text
     from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_paused')$q$,
  'true',
  'E12: paused renewal extends from the existing expiry date'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_paused')
     )::text$q$,
  'false',
  'E13: renewed paused advertisement is still not public'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_exp'), 1
     ) ->> 'status')$q$,
  'published',
  'E14: renewing an expired advertisement republishes it'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (expires_at > now() + interval '23 hours'
            and expires_at <= now() + interval '25 hours'
            and renewed_at is not null)::text
     from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  'true',
  'E15: expired renewal extends from now and records the renewal time'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_exp')
     )::text$q$,
  'true',
  'E16: renewed expired advertisement is public again'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  '1',
  'E17: anon can read the renewed advertisement'
);

-- A paused advertisement whose expiry date passed is revived by renewal.
update public.advertisements
set created_at = now() - interval '2 days',
    expires_at = now() - interval '1 hour',
    status = 'paused'
where id = (select id from public._adtest_ids where key = 'ad_paused');

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select (public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_paused'), 1
     ) ->> 'status')$q$,
  'published',
  'E18: renewing a paused advertisement past its expiry republishes it'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_paused')
     )::text$q$,
  'true',
  'E19: revived paused advertisement becomes public'
);

-- ---------------------------------------------------------------------------
-- F. Founder moderation and audit log
-- ---------------------------------------------------------------------------

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_a'), 'paused', 'Self pause'
     )$q$,
  '42501',
  'F1: non-founder cannot moderate advertisements'
);

select public._adtest_err(
  'anon', null,
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_a'), 'paused', 'Anon pause'
     )$q$,
  '42501',
  'F2: anon cannot moderate advertisements'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_a'), 'expired', null
     )$q$,
  '22023',
  'F3: moderation only accepts published, paused or removed'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_a'), 'paused', repeat('n', 501)
     )$q$,
  '22023',
  'F4: moderation note longer than 500 characters is rejected'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       '44444444-4444-4444-8444-444444449999', 'published', null
     )$q$,
  'P0002',
  'F5: moderating a missing advertisement is rejected'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_b'), 'paused',
       'Reported by a visitor - checking the details'
     )$q$,
  'F6: founder pauses a reported advertisement with a note'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select (status || ':' || coalesce(moderation_note, 'none')
            || ':' || (moderated_by = '44444444-4444-4444-8444-444444444401')::text
            || ':' || (moderated_at is not null)::text)
     from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_b')$q$,
  'paused:Reported by a visitor - checking the details:true:true',
  'F7: moderation records status, note, moderator and time'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_b')
     )::text$q$,
  'false',
  'F8: paused advertisement is hidden from the public'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select count(*)::text from public.admin_audit_log
     where action = 'advertisement.paused'
       and target_type = 'advertisement'
       and target_id = (select id::text from public._adtest_ids where key = 'ad_b')
       and details ->> 'note' = 'Reported by a visitor - checking the details'$q$,
  '1',
  'F9: moderation action is written to the audit log'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.admin_audit_log$q$,
  '0',
  'F10: advertisers cannot read the admin audit log'
);

select public._adtest_err(
  'anon', null,
  $q$select count(*) from public.admin_audit_log$q$,
  '42501',
  'F11: anon cannot read the admin audit log'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_b'), 'removed',
       'Misleading content removed after review'
     )$q$,
  'F12: founder removes an advertisement with a note'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select count(*)::text from public.admin_audit_log
     where action = 'advertisement.removed'
       and target_id = (select id::text from public._adtest_ids where key = 'ad_b')$q$,
  '1',
  'F13: removal is recorded in the audit log'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$with changed as (
       update public.advertisements set title = 'Owner edits removed advert'
       where id = (select id from public._adtest_ids where key = 'ad_b')
       returning 1
     )
     select count(*)::text from changed$q$,
  '0',
  'F14: owner cannot edit an advertisement removed by staff'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select title from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_b')$q$,
  'Shop assistant job in Kailahun',
  'F15: removed advertisement content is unchanged'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_b'), 1
     )$q$,
  '42501',
  'F16: removed advertisement cannot be renewed'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$with removed as (
       delete from public.advertisements
       where id = (select id from public._adtest_ids where key = 'ad_b')
       returning 1
     )
     select count(*)::text from removed$q$,
  '1',
  'F17: owner can delete own removed advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_b')$q$,
  '0',
  'F18: deleted removed advertisement is gone'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_fashion'), 'paused',
       'Paused while we check this advertisement'
     )$q$,
  'F19: founder pauses a live advertisement'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_fashion')
     )::text$q$,
  'false',
  'F20: moderated advertisement is hidden while paused'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_fashion'), 'published',
       'Checked and approved'
     )$q$,
  'F21: founder publishes the checked advertisement'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_fashion')
     )::text$q$,
  'true',
  'F22: moderated advertisement is public after approval'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select string_agg(action, ',' order by action)
     from (
       select distinct action from public.admin_audit_log
       where target_id = (select id::text from public._adtest_ids where key = 'ad_fashion')
     ) a$q$,
  'advertisement.paused,advertisement.published',
  'F23: pause and publish moderation actions are both audited'
);

-- Publishing an expired advertisement extends its expiry by 24 hours.
update public.advertisements
set created_at = now() - interval '40 days',
    expires_at = now() - interval '2 days',
    status = 'expired'
where id = (select id from public._adtest_ids where key = 'ad_exp');

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_moderate_advertisement(
       (select id from public._adtest_ids where key = 'ad_exp'), 'published', null
     )$q$,
  'F24: founder publishes an expired advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select (status = 'published'
            and expires_at > now() + interval '23 hours'
            and expires_at <= now() + interval '25 hours')::text
     from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_exp')$q$,
  'true',
  'F25: publishing an expired advertisement gives it 30 more days'
);

-- ---------------------------------------------------------------------------
-- G. Spam protection: live cap and daily creation cap
-- ---------------------------------------------------------------------------

insert into public.advertisements (
  user_id, category_id, title, description, contact_phone, district_id,
  locality_id, image_path
)
select
  '44444444-4444-4444-8444-444444444406', c.id,
  'Spam fixture advert ' || gs,
  'Fixture advertisement used for live limit tests.',
  '+23276000001', d.id, l.id,
  '44444444-4444-4444-8444-444444444406/fixture-' || gs || '.jpg'
from generate_series(1, 10) gs
join public.categories c on c.slug = 'services' and c.parent_id is null
join public.districts d on d.slug = 'western-urban'
join public.localities l on l.district_id = d.id and l.slug = 'freetown';

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444406',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444406',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Eleventh live advert',
       'An eleventh live advertisement which must hit the live cap.',
       '+23276000001',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444406/eleventh.jpg'
     )$q$,
  '54000',
  'G1: eleventh live advertisement is blocked by the live cap'
);

update public.advertisements
set status = 'paused'
where user_id = '44444444-4444-4444-8444-444444444406'
  and title = 'Spam fixture advert 1';

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444406',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444406',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Paused counted advert',
       'Paused live advertisements must still count towards the live cap.',
       '+23276000001',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444406/paused-count.jpg'
     )$q$,
  '54000',
  'G2: paused live advertisements still count towards the live cap'
);

update public.advertisements
set created_at = now() - interval '40 days',
    expires_at = now() - interval '10 days',
    status = 'expired'
where user_id = '44444444-4444-4444-8444-444444444406'
  and title = 'Spam fixture advert 2';

insert into public._adtest_ids (key, id)
select 'ad_spam_expired', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444406'
  and title = 'Spam fixture advert 2';

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444406',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444406',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Replacement live advert',
       'A new live advertisement after one old advertisement expired.',
       '+23276000001',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444406/replacement.jpg'
     )$q$,
  'G3: expired advertisements do not count towards the live cap'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where user_id = '44444444-4444-4444-8444-444444444406'
       and title = 'Replacement live advert'$q$,
  '1',
  'G4: replacement live advertisement is public'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444406',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_spam_expired'), 1
     )$q$,
  '54000',
  'G5: reviving an expired advertisement is blocked while the live cap is full'
);

insert into public.advertisements (
  user_id, category_id, title, description, contact_phone, district_id,
  locality_id, image_path, created_at, expires_at
)
select
  '44444444-4444-4444-8444-444444444407', c.id,
  'Daily fixture advert ' || gs,
  'Fixture advertisement used for daily creation limit tests.',
  '+23276000002', d.id, l.id,
  '44444444-4444-4444-8444-444444444407/daily-' || gs || '.jpg',
  now() - interval '2 hours',
  now() - interval '1 hour'
from generate_series(1, 20) gs
join public.categories c on c.slug = 'services' and c.parent_id is null
join public.districts d on d.slug = 'western-urban'
join public.localities l on l.district_id = d.id and l.slug = 'freetown';

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444407',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444407',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Over daily limit advert',
       'A twenty first advertisement today which must hit the daily cap.',
       '+23276000002',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444407/over-daily.jpg'
     )$q$,
  '54000',
  'G6: twenty first advertisement in 24 hours is blocked by the daily cap'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where user_id = '44444444-4444-4444-8444-444444444407'$q$,
  '0',
  'G7: expired fixtures are not public'
);

delete from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444407'
  and title = 'Daily fixture advert 1';

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444407',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444407',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Within daily limit advert',
       'A new advertisement after one earlier one was deleted today.',
       '+23276000002',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444407/within-daily.jpg'
     )$q$,
  'G8: posting is allowed again after freeing a daily slot'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where user_id = '44444444-4444-4444-8444-444444444407'$q$,
  '1',
  'G9: new advertisement within the daily limit is public'
);

-- ---------------------------------------------------------------------------
-- H. Flyer storage bucket policies
-- ---------------------------------------------------------------------------

select public._adtest_err(
  'anon', null,
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/anon-flyer.jpg'
     )$q$,
  '42501',
  'H1: anon cannot upload a flyer image'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/other-flyer.jpg'
     )$q$,
  '42501',
  'H2: user cannot upload a flyer into another user folder'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/flyer.gif'
     )$q$,
  '42501',
  'H3: flyer upload rejects disallowed image extensions'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/nested/flyer.jpg'
     )$q$,
  '42501',
  'H4: flyer upload rejects nested storage paths'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/Upper-Case.jpg'
     )$q$,
  '42501',
  'H5: flyer upload rejects uppercase file names'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444408',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444408/noprofile-flyer.jpg'
     )$q$,
  '42501',
  'H6: account without a profile cannot upload a flyer'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444402/flyer-main.jpg'
     )$q$,
  'H7: ordinary user uploads a flyer into own folder'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444403/my-flyer.png'
     )$q$,
  'H8: second user uploads a flyer into own folder'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from storage.objects
     where bucket_id = 'advertisement-images'
       and name = '44444444-4444-4444-8444-444444444402/flyer-main.jpg'$q$,
  '1',
  'H9: anon can read public flyer images'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'advertisement-images'$q$,
  '2',
  'H10: signed-in users can read all public flyer images'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$with removed as (
       delete from storage.objects
       where bucket_id = 'advertisement-images'
         and name = '44444444-4444-4444-8444-444444444402/flyer-main.jpg'
       returning 1
     )
     select count(*)::text from removed$q$,
  '0',
  'H11: another user delete of a flyer is filtered by RLS'
);

select public._adtest_assert(
  exists (
    select 1 from storage.objects
    where bucket_id = 'advertisement-images'
      and name = '44444444-4444-4444-8444-444444444402/flyer-main.jpg'
  ),
  'H12: other user could not delete the flyer image'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$with removed as (
       delete from storage.objects
       where bucket_id = 'advertisement-images'
         and name = '44444444-4444-4444-8444-444444444402/flyer-main.jpg'
       returning 1
     )
     select count(*)::text from removed$q$,
  '1',
  'H13: owner can delete own flyer image'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$with removed as (
       delete from storage.objects
       where bucket_id = 'advertisement-images'
         and name = '44444444-4444-4444-8444-444444444403/my-flyer.png'
       returning 1
     )
     select count(*)::text from removed$q$,
  '1',
  'H14: founder can delete any flyer image'
);

-- Private seller verification photos stay private and separate.
insert into storage.objects (bucket_id, name)
values (
  'seller-verification-photos',
  '44444444-4444-4444-8444-444444444404/private-live-photo.jpg'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '0',
  'H15: public flyer read policy does not expose private seller photos to anon'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from storage.objects
     where bucket_id = 'seller-verification-photos'$q$,
  '0',
  'H16: buyers and advertisers cannot read private seller verification photos'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from storage.objects
     where bucket_id = 'advertisement-images'$q$,
  '0',
  'H17: deleted flyers are no longer listed'
);

-- ---------------------------------------------------------------------------
-- I. Advertisements stay separate from seller onboarding
-- ---------------------------------------------------------------------------

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select onboarding_status from public.seller_profiles
     where user_id = '44444444-4444-4444-8444-444444444404'$q$,
  'incomplete',
  'I1: new seller starts with incomplete onboarding'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444404',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Free delivery for weekend orders',
       'Weekend delivery offer posted by a seller as an ordinary advertisement.',
       '+23277123456',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444404/seller-ad.jpg'
     )$q$,
  'I2: seller with incomplete onboarding can post an ordinary advertisement'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where user_id = '44444444-4444-4444-8444-444444444404'$q$,
  '1',
  'I3: seller advertisement is public without completing seller onboarding'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select onboarding_status from public.seller_profiles
     where user_id = '44444444-4444-4444-8444-444444444404'$q$,
  'incomplete',
  'I4: posting an advertisement does not change seller onboarding status'
);

-- ---------------------------------------------------------------------------
-- J. Suspended accounts cannot manage advertisements
-- ---------------------------------------------------------------------------

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444405',
       (select id from public._adtest_ids where key = 'cat_property'),
       'Room to share in Freetown',
       'A clean room to share with easy transport links to town.',
       '+23276555444',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444405/room-share.jpg'
     )$q$,
  'J1: advertiser posts an advertisement before suspension'
);

insert into public._adtest_ids (key, id)
select 'ad_d', id from public.advertisements
where user_id = '44444444-4444-4444-8444-444444444405'
  and title = 'Room to share in Freetown';

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension(
       '44444444-4444-4444-8444-444444444405', true,
       'Repeated spam reports from buyers'
     )$q$,
  'J2: founder suspends the advertiser account'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$insert into public.advertisements (
       user_id, category_id, title, description, contact_phone, district_id,
       locality_id, image_path
     ) values (
       '44444444-4444-4444-8444-444444444405',
       (select id from public._adtest_ids where key = 'cat_services'),
       'Suspended account advert',
       'A suspended account must not be able to post new advertisements.',
       '+23276555444',
       (select id from public._adtest_ids where key = 'district_western_urban'),
       (select id from public._adtest_ids where key = 'locality_freetown'),
       '44444444-4444-4444-8444-444444444405/suspended-new.jpg'
     )$q$,
  '42501',
  'J3: suspended account cannot post advertisements'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$with changed as (
       update public.advertisements set title = 'Suspended edit attempt'
       where id = (select id from public._adtest_ids where key = 'ad_d')
       returning 1
     )
     select count(*)::text from changed$q$,
  '0',
  'J4: suspended account cannot edit own advertisement'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select title from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_d')$q$,
  'Room to share in Freetown',
  'J5: suspended account advertisement stays unchanged'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$with removed as (
       delete from public.advertisements
       where id = (select id from public._adtest_ids where key = 'ad_d')
       returning 1
     )
     select count(*)::text from removed$q$,
  '0',
  'J6: suspended account cannot delete own advertisement'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select public.advertisement_renew(
       (select id from public._adtest_ids where key = 'ad_d'), 1
     )$q$,
  '42501',
  'J7: suspended account cannot renew own advertisement'
);

select public._adtest_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$insert into storage.objects (bucket_id, name)
     values (
       'advertisement-images',
       '44444444-4444-4444-8444-444444444405/suspended-flyer.jpg'
     )$q$,
  '42501',
  'J8: suspended account cannot upload flyer images'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_d')
     )::text$q$,
  'false',
  'J8a: suspended advertiser advertisement is not public'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.advertisements
     where id = (select id from public._adtest_ids where key = 'ad_d')$q$,
  '0',
  'J8b: anonymous users cannot select a suspended advertiser advertisement'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension(
       '44444444-4444-4444-8444-444444444405', false, null
     )$q$,
  'J9: founder lifts the advertiser suspension'
);

select public._adtest_expect_scalar(
  'anon', null,
  $q$select public.advertisement_is_public(
       (select id from public._adtest_ids where key = 'ad_d')
     )::text$q$,
  'true',
  'J9a: advertisement is public again after the suspension is lifted'
);

select public._adtest_ok(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$update public.advertisements set title = 'Room to share in Freetown (back)'
     where id = (select id from public._adtest_ids where key = 'ad_d')$q$,
  'J10: advertiser can edit again after suspension is lifted'
);

select public._adtest_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$with removed as (
       delete from public.advertisements
       where id = (select id from public._adtest_ids where key = 'ad_d')
       returning 1
     )
     select count(*)::text from removed$q$,
  '1',
  'J11: advertiser can delete own advertisement after suspension is lifted'
);

select count(*) as passed_checks from public._adtest_results;

rollback;
