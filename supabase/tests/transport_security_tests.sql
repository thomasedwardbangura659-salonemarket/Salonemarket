-- CITYMarket — transport (driver registration, OTP, live GPS, trips, admin) tests
-- Self-contained PGlite/PostgreSQL suite for 20261219120000_transport.sql.
-- Runs inside a transaction and rolls back every fixture. Never run against
-- production. The runner loads PostGIS so the spatial branch is exercised too.

begin;

create table public._trtest_results (label text not null);
create table public._trtest_ids (key text primary key, id uuid not null);
grant select on table public._trtest_ids to anon, authenticated;

create or replace function public._trtest_claims(p_role text, p_uid uuid)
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

create or replace function public._trtest_exec_as(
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
  perform set_config('request.jwt.claims', public._trtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._trtest_ok(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._trtest_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._trtest_results (label) values (p_label);
end;
$$;

create or replace function public._trtest_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._trtest_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._trtest_results (label) values (p_label);
end;
$$;

create or replace function public._trtest_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._trtest_claims(p_role, p_uid)::text, true);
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

create or replace function public._trtest_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._trtest_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._trtest_results (label) values (p_label);
end;
$$;

create or replace function public._trtest_assert(
  p_condition boolean, p_label text
)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._trtest_results (label) values (p_label);
end;
$$;

-- Test fixtures helpers ------------------------------------------------------

create or replace function public._trtest_route(
  p_legs integer,
  p_distance double precision default 3200.5,
  p_duration double precision default 420
)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'provider', 'test-osrm',
    'distance_m', p_distance,
    'duration_s', p_duration,
    'geometry', jsonb_build_object(
      'type', 'LineString',
      'coordinates', jsonb_build_array(
        jsonb_build_array(-13.2299, 8.4840),
        jsonb_build_array(-13.2400, 8.4900),
        jsonb_build_array(-13.2500, 8.4950)
      )
    ),
    'legs', (
      select coalesce(jsonb_agg(jsonb_build_object('distance_m', 1600.25, 'duration_s', 210)), '[]'::jsonb)
      from generate_series(1, p_legs)
    )
  );
$$;

create or replace function public._trtest_stops3()
returns jsonb
language sql
immutable
as $$
  select jsonb_build_array(
    jsonb_build_object('name', 'Clock Tower Roundabout, Freetown', 'description', 'Pickup at the roundabout', 'latitude', 8.4840, 'longitude', -13.2299),
    jsonb_build_object('name', 'Youyi Building', 'description', 'Stop at the main gate', 'latitude', 8.4900, 'longitude', -13.2400),
    jsonb_build_object('name', 'Lumley Beach', 'latitude', 8.4950, 'longitude', -13.2500)
  );
$$;

create or replace function public._trtest_stops2()
returns jsonb
language sql
immutable
as $$
  select jsonb_build_array(
    jsonb_build_object('name', 'Clock Tower Roundabout, Freetown', 'latitude', 8.4840, 'longitude', -13.2299),
    jsonb_build_object('name', 'Lumley Beach', 'latitude', 8.4950, 'longitude', -13.2500)
  );
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (inserted as the database owner so setup bypasses RLS)
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('55555555-5555-4555-8555-555555555501', 'founder@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Transport Founder"}'::jsonb),
  ('55555555-5555-4555-8555-555555555502', 'driver1@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Abu Bakarr Kamara","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555503', 'driver2@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Mariama Jalloh","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555504', 'driver3@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Sorie Conteh","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555505', 'passenger1@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Fatmata Bangura","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555506', 'passenger2@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Ibrahim Sesay","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555507', 'suspended@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Suspended Account","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555508', 'reg1@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Alhaji Turay","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555509', 'driver4@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"Kadiatu Koroma","account_type":"customer"}'::jsonb),
  ('55555555-5555-4555-8555-555555555510', 'noprofile@transport.test', 'authenticated', 'authenticated',
   '{"full_name":"No Profile User","account_type":"customer"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('55555555-5555-4555-8555-555555555501', 'founder');

delete from public.profiles where id = '55555555-5555-4555-8555-555555555510';

insert into public.account_suspensions (user_id, reason, suspended_by)
values ('55555555-5555-4555-8555-555555555507', 'Test suspension for transport suite', '55555555-5555-4555-8555-555555555501');

insert into public._trtest_ids (key, id) values
  ('district_western_urban', (select id from public.districts where slug = 'western-urban')),
  ('district_bo', (select id from public.districts where slug = 'bo')),
  ('cat_bikes', (select id from public.transport_vehicle_categories where slug = 'bikes')),
  ('cat_kekeh', (select id from public.transport_vehicle_categories where slug = 'kekeh')),
  ('cat_taxis', (select id from public.transport_vehicle_categories where slug = 'taxis')),
  ('cat_lorries', (select id from public.transport_vehicle_categories where slug = 'lorries'));

-- Verified driver 1 (bikes, Freetown), verified driver 2 (kekeh, Bo),
-- pending driver 3 (taxis, Freetown), verified driver 4 (bikes, Freetown).
insert into public.transport_driver_profiles (user_id, full_name, whatsapp_phone, residential_address, district_id, status, verified_at, verified_by) values
  ('55555555-5555-4555-8555-555555555502', 'Abu Bakarr Kamara', '+23276100001', '12 Circular Road, Freetown',
   (select id from public._trtest_ids where key = 'district_western_urban'), 'verified', now(), '55555555-5555-4555-8555-555555555501'),
  ('55555555-5555-4555-8555-555555555503', 'Mariama Jalloh', '+23276100002', '5 Bo Highway, Bo',
   (select id from public._trtest_ids where key = 'district_bo'), 'verified', now(), '55555555-5555-4555-8555-555555555501'),
  ('55555555-5555-4555-8555-555555555504', 'Sorie Conteh', '+23276100003', '7 Kissy Road, Freetown',
   (select id from public._trtest_ids where key = 'district_western_urban'), 'pending', null, null),
  ('55555555-5555-4555-8555-555555555509', 'Kadiatu Koroma', '+23276100004', '22 Wilkinson Road, Freetown',
   (select id from public._trtest_ids where key = 'district_western_urban'), 'verified', now(), '55555555-5555-4555-8555-555555555501');

insert into public._trtest_ids (key, id)
select 'driver' || case d.full_name
  when 'Abu Bakarr Kamara' then '1'
  when 'Mariama Jalloh' then '2'
  when 'Sorie Conteh' then '3'
  else '4' end, d.id
from public.transport_driver_profiles d;

insert into public.transport_vehicles (driver_id, category_id, registration_number, description, photo_path) values
  ((select id from public._trtest_ids where key = 'driver1'), (select id from public._trtest_ids where key = 'cat_bikes'), 'SL 1001', 'Honda CG 125', '55555555-5555-4555-8555-555555555502/vehicle-test1.jpg'),
  ((select id from public._trtest_ids where key = 'driver2'), (select id from public._trtest_ids where key = 'cat_kekeh'), 'SL 2002', 'TVS King', '55555555-5555-4555-8555-555555555503/vehicle-test2.jpg'),
  ((select id from public._trtest_ids where key = 'driver3'), (select id from public._trtest_ids where key = 'cat_taxis'), 'SL 3003', 'Toyota Corolla', '55555555-5555-4555-8555-555555555504/vehicle-test3.jpg'),
  ((select id from public._trtest_ids where key = 'driver4'), (select id from public._trtest_ids where key = 'cat_bikes'), 'SL 4004', 'Bajaj Boxer', '55555555-5555-4555-8555-555555555509/vehicle-test4.jpg');

insert into public.transport_driver_verifications (driver_id, face_photo_path, status, reviewed_at, reviewed_by) values
  ((select id from public._trtest_ids where key = 'driver1'), '55555555-5555-4555-8555-555555555502/face-test1.jpg', 'approved', now(), '55555555-5555-4555-8555-555555555501'),
  ((select id from public._trtest_ids where key = 'driver2'), '55555555-5555-4555-8555-555555555503/face-test2.jpg', 'approved', now(), '55555555-5555-4555-8555-555555555501'),
  ((select id from public._trtest_ids where key = 'driver3'), '55555555-5555-4555-8555-555555555504/face-test3.jpg', 'pending', null, null),
  ((select id from public._trtest_ids where key = 'driver4'), '55555555-5555-4555-8555-555555555509/face-test4.jpg', 'approved', now(), '55555555-5555-4555-8555-555555555501');

-- ---------------------------------------------------------------------------
-- A. Schema, categories, settings, spatial setup and function privileges
-- ---------------------------------------------------------------------------

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from pg_catalog.pg_class c
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname like 'transport_%' and c.relkind = 'r'
       and c.relrowsecurity$q$,
  '17',
  'A1: row level security is enabled on all 17 transport tables'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select string_agg(slug, ',' order by sort_order) from public.transport_vehicle_categories$q$,
  'bikes,kekeh,minibus,taxis,delivery-vans,lorries,trucks',
  'A2: seven vehicle categories are seeded in the configured order'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_get_settings() ->> 'stale_after_seconds'$q$,
  '90',
  'A3: settings are readable anonymously through the safe wrapper'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_vehicle_categories where is_active$q$,
  '7',
  'A4: anon can read the vehicle category list'
);

select public._trtest_err(
  'anon', null,
  $q$select count(*) from public.transport_driver_profiles$q$,
  '42501',
  'A5: anon cannot read driver profiles'
);

select public._trtest_err(
  'anon', null,
  $q$select count(*) from public.transport_driver_locations$q$,
  '42501',
  'A6: anon cannot read live driver locations'
);

select public._trtest_err(
  'anon', null,
  $q$select count(*) from public.transport_trips$q$,
  '42501',
  'A7: anon cannot read trips'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_resolve_driver(null)$q$,
  '42501',
  'A8: internal driver resolver is not callable by clients'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_upsert_driver_location(
       (select id from public._trtest_ids where key = 'driver1'),
       8.48, -13.23, 10, null, null, now(), true, null
     )$q$,
  '42501',
  'A9: internal driver location writer is not callable by clients'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_force_driver_offline((select id from public._trtest_ids where key = 'driver1'))$q$,
  '42501',
  'A10: internal force-offline helper is not callable by clients'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_trip_payload((select id from public._trtest_ids where key = 'cat_bikes'), 'admin')$q$,
  '42501',
  'A11: internal trip payload builder is not callable by clients'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select udt_name from information_schema.columns
     where table_schema = 'public' and table_name = 'transport_driver_locations' and column_name = 'location'$q$,
  'geography',
  'A12: PostGIS geography(Point,4326) column exists on live driver locations'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from pg_indexes
     where schemaname = 'public'
       and indexname in ('transport_driver_locations_location_gix', 'transport_driver_location_history_location_gix')$q$,
  '2',
  'A13: GiST spatial indexes exist for live and historical driver locations'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (prosrc ilike '%st_dwithin%')::text from pg_proc
     where proname = 'transport_find_nearby_drivers' and pronamespace = 'public'::regnamespace$q$,
  'true',
  'A14: nearby driver search uses the PostGIS ST_DWithin implementation when PostGIS is present'
);

-- ---------------------------------------------------------------------------
-- B. Driver registration (one profile per authenticated user)
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '42501',
  'B1: anonymous visitors cannot register as drivers'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555507',
  $q$select public.transport_register_driver(
       'Suspended Account', '+23276999001', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9001', null,
       '55555555-5555-4555-8555-555555555507/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555507/face-a.jpg'
     )$q$,
  '42501',
  'B2: suspended accounts cannot register as drivers'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '076 999 000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '22023',
  'B3: registration rejects a phone number that is not in international format'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       gen_random_uuid(),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '22023',
  'B4: registration rejects an unknown district'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       gen_random_uuid(),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '22023',
  'B5: registration rejects an unknown vehicle category'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       '!!', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '22023',
  'B6: registration rejects an invalid vehicle registration number'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555502/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     )$q$,
  '22023',
  'B7: registration rejects a vehicle photo that belongs to another account folder'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', null,
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/selfie-a.jpg'
     )$q$,
  '22023',
  'B8: registration rejects a face photo path that is not a face document'
);

insert into public._trtest_ids (key, id)
select 'reg1_driver', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999000', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9000', 'Blue Haojue motorcycle',
       '55555555-5555-4555-8555-555555555508/vehicle-a.jpg',
       '55555555-5555-4555-8555-555555555508/face-a.jpg'
     ) ->> 'driver_id'$q$,
  'B9: a signed-in user registers once as a driver'
))::uuid;

select public._trtest_assert(
  (select count(*) from public.transport_driver_profiles where id = (select id from public._trtest_ids where key = 'reg1_driver') and status = 'pending') = 1
  and (select count(*) from public.transport_vehicles where driver_id = (select id from public._trtest_ids where key = 'reg1_driver') and registration_number = 'SL9000') = 1
  and (select count(*) from public.transport_driver_verifications where driver_id = (select id from public._trtest_ids where key = 'reg1_driver') and status = 'pending') = 1,
  'B10: registration creates a pending profile, vehicle and face verification together'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select public.transport_register_driver(
       'Alhaji Turay', '+23276999001', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9001', null,
       '55555555-5555-4555-8555-555555555508/vehicle-b.jpg',
       '55555555-5555-4555-8555-555555555508/face-b.jpg'
     )$q$,
  '23505',
  'B11: a user cannot create a second driver profile'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_register_driver(
       'Ibrahim Sesay', '+23276100001', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'SL 9002', null,
       '55555555-5555-4555-8555-555555555506/vehicle-b.jpg',
       '55555555-5555-4555-8555-555555555506/face-b.jpg'
     )$q$,
  '23505',
  'B12: registration rejects a WhatsApp number already registered to another driver'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_register_driver(
       'Ibrahim Sesay', '+23276999002', '15 Fourah Bay Road, Freetown',
       (select id from public._trtest_ids where key = 'district_western_urban'),
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'sl 1001', null,
       '55555555-5555-4555-8555-555555555506/vehicle-b.jpg',
       '55555555-5555-4555-8555-555555555506/face-b.jpg'
     )$q$,
  '23505',
  'B13: registration rejects a vehicle registration number already registered'
);

-- ---------------------------------------------------------------------------
-- C. Administrator face verification and approval
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_list_drivers(null, null, null, null)$q$,
  '42501',
  'C1: ordinary signed-in users cannot list driver verification records'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'approve', null)$q$,
  '42501',
  'C2: ordinary signed-in users cannot approve drivers'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_admin_overview()$q$,
  '42501',
  'C3: anonymous visitors cannot call transport admin RPCs'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_list_drivers('pending', null, null, null) -> 'drivers')::text$q$,
  '2',
  'C4: founder sees both pending driver submissions'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (public.transport_admin_list_drivers(null, null, null, 'Alhaji') -> 'drivers' -> 0 ->> 'full_name')$q$,
  'Alhaji Turay',
  'C5: founder can search drivers by name'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'reject', '   ')$q$,
  '22023',
  'C6: rejecting a driver requires a reason'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'reject', 'Face photo is blurry') ->> 'status'$q$,
  'rejected',
  'C7: founder rejects a pending driver with a reason'
);

select public._trtest_assert(
  (select status = 'rejected' and review_note = 'Face photo is blurry'
   from public.transport_driver_verifications where driver_id = (select id from public._trtest_ids where key = 'reg1_driver')),
  'C8: verification record is marked rejected with the review note'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'approve', 'New photo verified') ->> 'status'$q$,
  'verified',
  'C9: founder approves a rejected driver after re-submission'
);

select public._trtest_assert(
  (select p.status = 'verified' and p.verified_at is not null and p.verified_by = '55555555-5555-4555-8555-555555555501'
     and v.status = 'approved' and v.reviewed_by = '55555555-5555-4555-8555-555555555501'
   from public.transport_driver_profiles p
   join public.transport_driver_verifications v on v.driver_id = p.id
   where p.id = (select id from public._trtest_ids where key = 'reg1_driver')),
  'C10: approval marks the driver verified and the face verification approved'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'approve', null)$q$,
  '55000',
  'C11: an already verified driver cannot be approved again'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'suspend', '')$q$,
  '22023',
  'C12: suspending a driver requires a reason'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'suspend', 'Documents need recheck') ->> 'status'$q$,
  'suspended',
  'C13: founder suspends a verified driver'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Alhaji Turay', '+23276999000', '123456', '0123456789abcdef0123456789abcdef')$q$,
  '42501',
  'C14: a suspended driver cannot request a login code'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'approve', null)$q$,
  '55000',
  'C15: a suspended driver cannot be approved back to verified'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver((select id from public._trtest_ids where key = 'reg1_driver'), 'reinstate', 'Documents checked') ->> 'status'$q$,
  'verified',
  'C16: founder reinstates a suspended driver'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_review_driver(gen_random_uuid(), 'approve', null)$q$,
  'P0002',
  'C17: reviewing an unknown driver returns not found'
);

select public._trtest_assert(
  (select count(*) >= 4 from public.transport_admin_audit_logs
   where action like 'transport.driver.%'
     and target_id = (select id::text from public._trtest_ids where key = 'reg1_driver')),
  'C18: every driver review decision is recorded in the admin audit log'
);

-- ---------------------------------------------------------------------------
-- D. OTP login and remembered driver sessions
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Abu Bakarr Kamara', '+23276100001', '12345', '0123456789abcdef0123456789abcdef')$q$,
  '22023',
  'D1: OTP request rejects a code that is not six digits'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Abu Bakarr Kamara', '+23276100001', '123456', 'not-a-salt')$q$,
  '22023',
  'D2: OTP request rejects an invalid salt'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Wrong Name', '+23276100001', '123456', '0123456789abcdef0123456789abcdef')$q$,
  'P0002',
  'D3: a name and phone that do not match a driver account are rejected'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Abu Bakarr Kamara', '+23276999888', '123456', '0123456789abcdef0123456789abcdef')$q$,
  'P0002',
  'D4: an unregistered WhatsApp number cannot request a code'
);

-- Rate limiting: lower the hourly cap temporarily.
select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"otp_max_per_hour": 2}'::jsonb)$q$,
  'D5: founder can lower the hourly OTP cap for the test'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Mariama Jalloh', '+23276100002', '111111', '11111111111111111111111111111111') ->> 'ok'$q$,
  'D6: first OTP request for a driver succeeds'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('mariama jalloh', '+23276100002', '222222', '22222222222222222222222222222222') ->> 'ok'$q$,
  'D7: driver name matching is case-insensitive and a new code replaces the old one'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_request('Mariama Jalloh', '+23276100002', '333333', '33333333333333333333333333333333')$q$,
  '54000',
  'D8: OTP requests are rate limited per driver and hour'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"otp_max_per_hour": 20, "otp_max_attempts": 3}'::jsonb)$q$,
  'D9: founder can adjust OTP settings within allowed ranges'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Mariama Jalloh', '+23276100002', '222222', '22222222222222222222222222222222') ->> 'ok'$q$,
  'true',
  'D9b: a fresh challenge picks up the updated OTP attempt limit'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100002', '222222', 'zz')$q$,
  '22023',
  'D10: OTP verification rejects an invalid session token format'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100002', '123', repeat('a2', 32))$q$,
  '22023',
  'D11: OTP verification rejects a code that is not six digits'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select concat_ws('|', v ->> 'ok', v ->> 'error', v ->> 'attempts_remaining')
     from (select public.transport_otp_verify('+23276100002', '999999', repeat('a2', 32)) as v) s$q$,
  'false|invalid_code|2',
  'D12: an incorrect verification code is rejected and counted (attempt 1 of 3)'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select concat_ws('|', v ->> 'ok', v ->> 'error', v ->> 'attempts_remaining')
     from (select public.transport_otp_verify('+23276100002', '999998', repeat('a2', 32)) as v) s$q$,
  'false|invalid_code|1',
  'D13: an incorrect verification code is rejected and counted (attempt 2 of 3)'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select concat_ws('|', v ->> 'ok', v ->> 'error', v ->> 'attempts_remaining')
     from (select public.transport_otp_verify('+23276100002', '999997', repeat('a2', 32)) as v) s$q$,
  'false|invalid_code|0',
  'D14: an incorrect verification code is rejected and counted (attempt 3 of 3)'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select concat_ws('|', c.attempts::text, (c.consumed_at is not null)::text)
     from public.transport_otp_codes c
     join public.transport_driver_profiles d on d.id = c.driver_id
     where d.whatsapp_phone = '+23276100002' and c.attempts > 0
     order by c.created_at desc limit 1$q$,
  '3|true',
  'D14b: failed attempts are persisted and the challenge is consumed at the limit'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100002', '222222', repeat('a2', 32))$q$,
  '22023',
  'D15: after the maximum attempts the correct code no longer works'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"otp_max_attempts": 5}'::jsonb)$q$,
  'D16: founder restores the OTP attempt limit'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Mariama Jalloh', '+23276100002', '222222', '22222222222222222222222222222222') ->> 'challenge_id'$q$,
  'D17: a fresh OTP challenge is issued for the driver'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100002', '222222', repeat('a2', 32)) ->> 'status'$q$,
  'verified',
  'D18: the correct OTP creates a driver session'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100002', '222222', repeat('a2', 32))$q$,
  '22023',
  'D19: a used OTP code cannot be replayed'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Abu Bakarr Kamara', '+23276100001', '654321', '0123456789abcdef0123456789abcdef') ->> 'ok'$q$,
  'D20: Abu Bakarr Kamara can request a daily login code'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select v ->> 'error' from (select public.transport_otp_verify('+23276100001', '000000', repeat('a1', 32)) as v) s$q$,
  'invalid_code',
  'D21: wrong code for Abu Bakarr Kamara is rejected'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select (public.transport_otp_verify('+23276100001', '654321', repeat('a1', 32)) ->> 'full_name')$q$,
  'Abu Bakarr Kamara',
  'D22: correct code signs Abu Bakarr Kamara in'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a1', 32)) ->> 'authenticated'$q$,
  'true',
  'D23: remembered session token loads the driver dashboard'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(null) ->> 'authenticated'$q$,
  'false',
  'D24: dashboard without a session is not authenticated'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('ff', 32)) ->> 'authenticated'$q$,
  'false',
  'D25: an unknown session token is not authenticated'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Kadiatu Koroma', '+23276100004', '333333', '33333333333333333333333333333333') ->> 'ok'$q$,
  'D26: Kadiatu Koroma requests a login code'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100004', '333333', repeat('a4', 32))$q$,
  'D27: Kadiatu Koroma verifies the code and signs in'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a4', 32)) ->> 'authenticated'$q$,
  'true',
  'D28: Kadiatu Koroma session is active before logout'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_session_logout(repeat('a4', 32))$q$,
  'D29: driver can sign out of the remembered session'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a4', 32)) ->> 'authenticated'$q$,
  'false',
  'D30: revoked session token no longer loads the dashboard'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Kadiatu Koroma', '+23276100004', '444444', '44444444444444444444444444444444') ->> 'ok'$q$,
  'D31: Kadiatu Koroma requests a new login code'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100004', '444444', repeat('a5', 32))$q$,
  'D32: Kadiatu Koroma signs back in with a new session'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_otp_request('Sorie Conteh', '+23276100003', '555555', '55555555555555555555555555555555') ->> 'ok'$q$,
  'D33: a pending driver can request a login code to track verification'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_otp_verify('+23276100003', '555555', repeat('a3', 32)) ->> 'status'$q$,
  'pending',
  'D34: pending driver login reports pending verification status'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a3', 32)) -> 'driver' ->> 'status'$q$,
  'pending',
  'D35: pending driver dashboard shows pending status'
);

-- ---------------------------------------------------------------------------
-- E. Daily online/offline controls and GPS location publishing
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('ff', 32), 8.4840, -13.2299, 10, null, null, now())$q$,
  '42501',
  'E1: going online requires an authenticated driver session'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a3', 32), 8.4840, -13.2299, 10, null, null, now())$q$,
  '42501',
  'E2: a pending (unverified) driver cannot go online'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555504',
  $q$select public.transport_driver_go_online(null, 8.4840, -13.2299, 10, null, null, now())$q$,
  '42501',
  'E3: Supabase auth session also resolves the pending driver and blocks going online'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 999, -13.2299, 10, null, null, now())$q$,
  '22023',
  'E4: go-online rejects impossible latitude coordinates'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, null, null, now() + interval '10 minutes')$q$,
  '22023',
  'E5: go-online rejects a future GPS timestamp'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, null, null, now() - interval '10 minutes')$q$,
  '22023',
  'E6: go-online rejects an old GPS reading'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, -5, null, null, now())$q$,
  '22023',
  'E7: go-online rejects a negative GPS accuracy'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, 400, null, now())$q$,
  '22023',
  'E8: go-online rejects an out-of-range heading'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, null, -1, now())$q$,
  '22023',
  'E9: go-online rejects a negative speed'
);

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 12, 45, 0, now()) ->> 'is_online'$q$,
  'E10: verified driver Abu Bakarr Kamara goes online with a fresh GPS fix'
);

select public._trtest_assert(
  (select a.is_online
     and l.sharing
     and l.latitude = 8.4840
     and l.longitude = -13.2299
     and c.granted
   from public.transport_driver_availability a
   join public.transport_driver_locations l on l.driver_id = a.driver_id
   join public.transport_location_consents c on c.driver_id = a.driver_id and c.scope = 'driver_availability_sharing'
   where a.driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E11: going online publishes the location, records availability and the driver sharing consent'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '1',
  'E12: the online driver is discoverable near Freetown'
);

select public._trtest_assert(
  (select display_name = 'Abu Bakarr Kamara'
     and category_slug = 'bikes'
     and registration_number = 'SL 1001'
     and verification_status = 'approved'
     and distance_m < 20
     and is_live
     and location_age_seconds < 30
   from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)
   where driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E13: discovery returns verified driver details with accurate distance, freshness and no phone numbers'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.5110, -13.2299, 1000, null, null, 50)$q$,
  '0',
  'E14: a small search radius excludes a driver about 3 km away'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.5110, -13.2299, 5000, null, null, 50)$q$,
  '1',
  'E15: expanding the radius includes the driver about 3 km away with PostGIS distance'
);

select public._trtest_assert(
  (select distance_m between 2800 and 3200
     from public.transport_find_nearby_drivers(8.5110, -13.2299, 5000, null, null, 50)
     where driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E16: reported distance is the real geodesic distance (about 3 km)'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a5', 32), 8.4900, -13.2350, 10, null, null, now())$q$,
  '42501',
  'E17: an offline driver cannot publish a location'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4850, -13.2300, 8, 90, 4.5, now())$q$,
  '54000',
  'E18: location updates arriving within two seconds are throttled'
);

update public.transport_driver_locations
   set updated_at = now() - interval '10 seconds'
 where driver_id = (select id from public._trtest_ids where key = 'driver1');

select public._trtest_scalar(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4850, -13.2300, 8, 90, 4.5, now()) ->> 'sharing'$q$,
  'E19: after the throttle window the driver publishes an updated GPS position'
);

select public._trtest_assert(
  (select l.latitude = 8.4850 and l.longitude = -13.2300 and l.heading = 90 and l.speed_mps = 4.5 and l.sharing
     and l.location is not null
     and (select count(*) from public.transport_driver_location_history h where h.driver_id = l.driver_id) = 2
   from public.transport_driver_locations l
   where l.driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E20: live location and PostGIS geography update and an append-only history point is recorded'
);

update public.transport_driver_locations
   set updated_at = now() - interval '10 seconds'
 where driver_id = (select id from public._trtest_ids where key = 'driver1');

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4850, -13.2300, 8, null, null, now() - interval '10 minutes')$q$,
  '22023',
  'E21: a stale GPS reading is rejected'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4850, -13.2300, 8, null, null, now() + interval '10 minutes')$q$,
  '22023',
  'E22: a future GPS reading is rejected'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 95, -13.2300, 8, null, null, now())$q$,
  '22023',
  'E23: an impossible coordinate is rejected when publishing'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4850, -13.2300, 500000, null, null, now())$q$,
  '22023',
  'E24: an impossible GPS accuracy is rejected when publishing'
);

-- Stale availability auto-expiry.
update public.transport_driver_availability
   set last_heartbeat_at = now() - interval '10 minutes'
 where driver_id = (select id from public._trtest_ids where key = 'driver1');

select public._trtest_assert(
  not has_function_privilege('anon', 'public.transport_expire_stale_availability()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.transport_expire_stale_availability()', 'EXECUTE'),
  'E25a: stale-availability maintenance cannot be called directly by public roles'
);

select public._trtest_assert(
  public.transport_expire_stale_availability() >= 1,
  'E25: stale driver availability is auto-expired when run by a trusted database caller'
);

select public._trtest_assert(
  (select not a.is_online and not l.sharing and not c.granted
   from public.transport_driver_availability a
   join public.transport_driver_locations l on l.driver_id = a.driver_id
   join public.transport_location_consents c on c.driver_id = a.driver_id and c.scope = 'driver_availability_sharing'
   where a.driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E26: expiry stops location sharing and revokes the driver sharing consent'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 50000, null, null, 50)$q$,
  '0',
  'E27: a driver whose availability expired is removed from passenger searches'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, null, null, now())$q$,
  'E28: driver goes back online after the stale session expired'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_go_offline(repeat('a1', 32)) ->> 'is_online'$q$,
  'false',
  'E29: driver goes offline'
);

select public._trtest_assert(
  (select not a.is_online and not l.sharing and not c.granted
   from public.transport_driver_availability a
   join public.transport_driver_locations l on l.driver_id = a.driver_id
   join public.transport_location_consents c on c.driver_id = a.driver_id and c.scope = 'driver_availability_sharing'
   where a.driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'E30: going offline stops sharing and revokes the driver consent'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 50000, null, null, 50)$q$,
  '0',
  'E31: an offline driver is not discoverable'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a1', 32), 8.4840, -13.2299, 10, 0, 0, now())$q$,
  'E32: driver Abu Bakarr Kamara comes back online for the discovery tests'
);

-- ---------------------------------------------------------------------------
-- F. Passenger search: district, category, radius and hidden unsafe drivers
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select * from public.transport_find_nearby_drivers(null, null, null, null, null, 50)$q$,
  '22023',
  'F1: discovery requires a location or a district'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a2', 32), 7.9647, -11.7383, 15, null, null, now())$q$,
  'F2: driver Mariama Jalloh in Bo goes online'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '1',
  'F3: searching near Freetown only returns the Freetown driver'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(7.9647, -11.7383, 5000, null, null, 50)$q$,
  '1',
  'F4: searching near Bo only returns the Bo driver'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select (array_agg(category_slug))[1] from public.transport_find_nearby_drivers(7.9647, -11.7383, 5000, null, null, 50)$q$,
  'kekeh',
  'F5: Bo driver is returned with the kekeh category'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(null, null, null, null, (select id from public._trtest_ids where key = 'district_bo'), 50)$q$,
  '1',
  'F6: district search returns drivers in Bo without coordinates'
);

select public._trtest_assert(
  (select distance_m is null from public.transport_find_nearby_drivers(null, null, null, null, (select id from public._trtest_ids where key = 'district_bo'), 50)),
  'F7: district-only search reports no invented distance'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, array['kekeh','taxis'], null, 50)$q$,
  '0',
  'F8: category filter excludes drivers of other vehicle categories'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, array['bikes','kekeh'], null, 50)$q$,
  '1',
  'F9: multi-category filter includes matching drivers'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(null, null, null, array['kekeh'], (select id from public._trtest_ids where key = 'district_western_urban'), 50)$q$,
  '0',
  'F10: combining district and category filters is enforced'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(7.9647, -11.7383, 5000, array['kekeh','taxis'], null, 50)$q$,
  '1',
  'F11: multi-category filter near Bo returns the kekeh driver'
);

-- A pending driver with a manually forced online row must never be discoverable.
insert into public.transport_driver_availability (driver_id, is_online, online_since, last_heartbeat_at, last_location_at)
values ((select id from public._trtest_ids where key = 'driver3'), true, now(), now(), now());
insert into public.transport_driver_locations (driver_id, latitude, longitude, accuracy_m, sharing, recorded_at)
values ((select id from public._trtest_ids where key = 'driver3'), 8.4840, -13.2299, 10, true, now());

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '1',
  'F12: a pending driver is never shown as an available verified driver'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)
     where driver_id = (select id from public._trtest_ids where key = 'driver3')$q$,
  '0',
  'F13: the pending driver is excluded by verification state even with fresh shared coordinates'
);

delete from public.transport_driver_availability where driver_id = (select id from public._trtest_ids where key = 'driver3');
delete from public.transport_driver_locations where driver_id = (select id from public._trtest_ids where key = 'driver3');

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from information_schema.parameters
     where specific_name like 'transport_find_nearby_drivers%'
       and parameter_name ilike '%phone%'$q$,
  '0',
  'F14: the public discovery function exposes no phone number columns'
);

-- ---------------------------------------------------------------------------
-- G. Contact details are only released to signed-in users
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver1'))$q$,
  '42501',
  'G1: logged-out visitors cannot call the driver contact RPC'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver1')) ->> 'whatsapp_phone'$q$,
  '+23276100001',
  'G2: signed-in passenger receives the verified driver WhatsApp number'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver3'))$q$,
  'P0002',
  'G3: contact details of a pending driver are not released'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555507',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver1'))$q$,
  '42501',
  'G4: suspended accounts cannot fetch driver contact details'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver2')) ->> 'full_name'$q$,
  'Mariama Jalloh',
  'G5: any verified signed-in account receives the verified driver contact'
);

-- ---------------------------------------------------------------------------
-- H. Trip request, route validation, accepting and stop-by-stop management
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(), public._trtest_route(2), null
     )$q$,
  '42501',
  'H1: anonymous visitors cannot request a trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(), null, null
     )$q$,
  '22023',
  'H2: a trip cannot be requested without a calculated road route'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(), public._trtest_route(2) - 'provider', null
     )$q$,
  '22023',
  'H3: the road route must name its routing provider'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(), public._trtest_route(2) || '{"distance_m": -5}'::jsonb, null
     )$q$,
  '22023',
  'H4: a negative route distance is rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(),
       public._trtest_route(2) || '{"geometry":{"type":"LineString","coordinates":[[-13.2299,8.484]]}}'::jsonb,
       null
     )$q$,
  '22023',
  'H5: a route geometry with fewer than two coordinates is rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops3(), public._trtest_route(1), null
     )$q$,
  '22023',
  'H6: the route legs must match the number of stops'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       (select jsonb_agg(jsonb_build_object('name', 'Stop ' || g, 'latitude', 8.48 + g * 0.001, 'longitude', -13.23))
        from generate_series(1, 11) g),
       null, null
     )$q$,
  '22023',
  'H7: more intermediate stops than the configured maximum are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       jsonb_build_array(jsonb_build_object('name', 'Only pickup', 'latitude', 8.484, 'longitude', -13.2299)),
       null, null
     )$q$,
  '22023',
  'H8: a trip needs at least a pickup and a destination'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       jsonb_build_array(
         jsonb_build_object('name', 'Pickup', 'latitude', 8.484, 'longitude', -13.2299),
         jsonb_build_object('name', '  ', 'latitude', 8.495, 'longitude', -13.25)
       ),
       public._trtest_route(1), null
     )$q$,
  '22023',
  'H9: every stop needs a name'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       jsonb_build_array(
         jsonb_build_object('name', 'Pickup', 'latitude', 188.4, 'longitude', -13.2299),
         jsonb_build_object('name', 'Lumley Beach', 'latitude', 8.495, 'longitude', -13.25)
       ),
       public._trtest_route(1), null
     )$q$,
  '22023',
  'H10: every stop needs valid coordinates'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '076555111', null,
       public._trtest_stops2(), public._trtest_route(1), null
     )$q$,
  '22023',
  'H11: the passenger phone must be in international format'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       gen_random_uuid(),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops2(), public._trtest_route(1), null
     )$q$,
  '22023',
  'H12: an unknown vehicle category is rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops2(), public._trtest_route(1),
       (select id from public._trtest_ids where key = 'driver3')
     )$q$,
  '22023',
  'H13: a pending driver cannot be selected as the preferred driver'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops2(), public._trtest_route(1),
       (select id from public._trtest_ids where key = 'driver2')
     )$q$,
  '22023',
  'H14: a preferred driver of a different vehicle category is rejected'
);

insert into public._trtest_ids (key, id)
select 'trip1', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', 'Call when you arrive',
       public._trtest_stops3(), public._trtest_route(2), null
     ) ->> 'trip_id'$q$,
  'H15: passenger creates a three-stop trip with a calculated road route'
))::uuid;

select public._trtest_assert(
  (select t.status = 'REQUESTED' and t.route_provider = 'test-osrm' and t.total_distance_m = 3200.5 and t.total_duration_s = 420
     from public.transport_trips t where t.id = (select id from public._trtest_ids where key = 'trip1')),
  'H16: the trip is stored as REQUESTED with the calculated distance, duration and provider'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select string_agg(sequence || ':' || stop_type, ',' order by sequence)
     from public.transport_trip_stops
     where trip_id = (select id from public._trtest_ids where key = 'trip1')$q$,
  '0:pickup,1:intermediate,2:destination',
  'H17: stops are sequenced pickup, intermediate, destination'
);

insert into public._trtest_ids (key, id)
select 'trip1_stop2', s.id
from public.transport_trip_stops s
where s.trip_id = (select id from public._trtest_ids where key = 'trip1')
  and s.sequence = 2;

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select string_agg(event_type, ',' order by created_at)
     from public.transport_trip_events
     where trip_id = (select id from public._trtest_ids where key = 'trip1')$q$,
  'TRIP_REQUESTED',
  'H18: trip creation records TRIP_REQUESTED'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select jsonb_array_length(public.transport_passenger_trips())::text$q$,
  '1',
  'H19: the passenger trip listing includes the new trip'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select jsonb_array_length(public.transport_passenger_trips())::text$q$,
  '0',
  'H20: another passenger does not see the trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a2', 32), (select id from public._trtest_ids where key = 'trip1'))$q$,
  '42501',
  'H21: a driver of a different vehicle category cannot accept the trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a5', 32), (select id from public._trtest_ids where key = 'trip1'))$q$,
  '42501',
  'H22: an offline driver cannot accept the trip'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1')) ->> 'status'$q$,
  'ACCEPTED',
  'H23: online verified driver accepts the trip'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (select d.status from public.transport_trip_events e join public.transport_trips t on t.id = e.trip_id
     join public.transport_driver_profiles d on d.id = t.driver_id
     where e.trip_id = (select id from public._trtest_ids where key = 'trip1') and e.event_type = 'TRIP_ACCEPTED' limit 1)$q$,
  'verified',
  'H25: TRIP_ACCEPTED event is recorded for the accepting driver'
);

select public._trtest_assert(
  (select active_trip_id = (select id from public._trtest_ids where key = 'trip1')
     from public.transport_driver_locations
     where driver_id = (select id from public._trtest_ids where key = 'driver1')),
  'H26: the driver live location links to the active trip'
);

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_go_online(repeat('a5', 32), 8.4900, -13.2350, 10, null, null, now())$q$,
  'H27: second verified bike driver goes online in Freetown'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a5', 32), (select id from public._trtest_ids where key = 'trip1'))$q$,
  '55000',
  'H28: an already accepted trip cannot be accepted by another driver'
);

select public._trtest_assert(
  public._trtest_scalar(
    'anon', null,
    $q$select (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) -> 'driver' ->> 'whatsapp_phone')$q$,
    'H29: driver view of the trip payload hides the driver phone field'
  ) is null,
  'H29: driver view of the trip payload hides the driver phone field'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) -> 'passenger' ->> 'phone'$q$,
  '+23276555111',
  'H30: driver view of the trip payload includes the passenger contact phone'
);

select public._trtest_assert(
  public._trtest_scalar(
    'authenticated', '55555555-5555-4555-8555-555555555505',
    $q$select public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null) -> 'passenger' ->> 'phone'$q$,
    'H31: passenger view of the trip payload hides the passenger phone field'
  ) is null,
  'H31: passenger view of the trip payload hides the passenger phone field'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null) -> 'driver' ->> 'whatsapp_phone'$q$,
  '+23276100001',
  'H32: passenger view of the trip payload includes the driver contact phone'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null)$q$,
  '42501',
  'H33: unrelated signed-in users cannot read a trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null)$q$,
  '42501',
  'H34: logged-out visitors cannot read a trip'
);

-- Create a second open request (2 stops) and check driver request feeds.
insert into public._trtest_ids (key, id)
select 'trip_open', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Ibrahim Sesay', '+23276555222', null,
       public._trtest_stops2(), public._trtest_route(1), null
     ) ->> 'trip_id'$q$,
  'H35: second passenger requests a two-stop bike trip'
))::uuid;

select public._trtest_assert(
  (select jsonb_array_length(public.transport_driver_dashboard(repeat('a1', 32)) -> 'open_requests') = 1
     and public.transport_driver_dashboard(repeat('a1', 32)) -> 'open_requests' -> 0 ->> 'id' = (select id::text from public._trtest_ids where key = 'trip_open')
     and (public.transport_driver_dashboard(repeat('a1', 32)) -> 'open_requests' -> 0 ->> 'passenger_name') = 'Ibrahim Sesay'
     and not (public.transport_driver_dashboard(repeat('a1', 32)) -> 'open_requests' -> 0 ? 'passenger_phone')),
  'H36: online verified bike driver sees open requests for his category without passenger phone numbers'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select jsonb_array_length(public.transport_driver_dashboard(repeat('a2', 32)) -> 'open_requests')::text$q$,
  '0',
  'H37: driver of another category does not see bike requests'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a1', 32)) -> 'active_trip' ->> 'id'$q$,
  (select id::text from public._trtest_ids where key = 'trip1'),
  'H38: driver dashboard shows the active trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip_open'))$q$,
  '55000',
  'H39: a driver with an active trip cannot accept another trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrive_stop', null)$q$,
  '55000',
  'H40: stop arrival is rejected while the status is ACCEPTED'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'start_trip', null)$q$,
  '55000',
  'H41: starting the trip is rejected before arrival at pickup'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'complete_trip', null)$q$,
  '55000',
  'H42: completing the trip is rejected before the final stop is reached'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'teleport', null)$q$,
  '22023',
  'H43: unknown trip actions are rejected'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a2', 32), (select id from public._trtest_ids where key = 'trip1'), 'en_route', null)$q$,
  '42501',
  'H44: a different driver cannot manage the trip'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), gen_random_uuid(), 'en_route', null)$q$,
  'P0002',
  'H45: actions on an unknown trip report not found'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_go_offline(repeat('a1', 32))$q$,
  '55000',
  'H46: a driver with an active trip cannot go offline'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'en_route', null) ->> 'status'$q$,
  'DRIVER_EN_ROUTE',
  'H47: ACCEPTED to DRIVER_EN_ROUTE is allowed'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrived_pickup', null) ->> 'status'$q$,
  'ARRIVED_AT_PICKUP',
  'H48: DRIVER_EN_ROUTE to ARRIVED_AT_PICKUP is allowed'
);

select public._trtest_assert(
  (select s.arrival_status = 'arrived' and s.arrival_at is not null
     from public.transport_trip_stops s
     where s.trip_id = (select id from public._trtest_ids where key = 'trip1') and s.sequence = 0),
  'H49: pickup stop is marked arrived with a timestamp'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrived_pickup', null)$q$,
  '55000',
  'H50: arriving at pickup twice is rejected'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'start_trip', null) ->> 'status'$q$,
  'TRIP_STARTED',
  'H51: ARRIVED_AT_PICKUP to TRIP_STARTED is allowed'
);

select public._trtest_assert(
  (select s.arrival_status = 'completed' and s.completed_at is not null
     from public.transport_trip_stops s
     where s.trip_id = (select id from public._trtest_ids where key = 'trip1') and s.sequence = 0),
  'H52: pickup stop is completed with a timestamp when the trip starts'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip1'), null, null)$q$,
  '55000',
  'H53: a trip in progress can no longer be cancelled'
);

-- Driver-category in-trip stop completion and passenger location sharing.
select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_set_passenger_location_consent((select id from public._trtest_ids where key = 'trip_open'), true)$q$,
  '55000',
  'H54: passenger location sharing cannot be enabled while a trip is only REQUESTED'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_set_passenger_location_consent((select id from public._trtest_ids where key = 'trip_open'), true)$q$,
  'P0002',
  'H54b: a passenger cannot control location sharing for another passenger trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_set_passenger_location_consent((select id from public._trtest_ids where key = 'trip1'), null)$q$,
  '22023',
  'H55: passenger consent requires an explicit boolean choice'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_set_passenger_location_consent((select id from public._trtest_ids where key = 'trip1'), true)$q$,
  'P0002',
  'H56: another passenger cannot control sharing for this trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 8.4841, -13.2301, 15, now())$q$,
  '42501',
  'H57: passenger location cannot be shared before explicit consent'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_set_passenger_location_consent((select id from public._trtest_ids where key = 'trip1'), true) ->> 'granted'$q$,
  'true',
  'H58: passenger grants explicit location sharing for the active trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 8.4841, -13.2301, 15, now() - interval '10 minutes')$q$,
  '22023',
  'H59: stale passenger GPS readings are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 8.4841, -13.2301, 15, now() + interval '10 minutes')$q$,
  '22023',
  'H60: future passenger GPS readings are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 98, -13.2301, 15, now())$q$,
  '22023',
  'H61: impossible passenger coordinates are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 8.4841, -13.2301, -3, now())$q$,
  '22023',
  'H62: invalid passenger GPS accuracy is rejected'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_passenger_share_location((select id from public._trtest_ids where key = 'trip1'), 8.4841, -13.2301, 15, now())$q$,
  'H63: consented passenger shares a fresh live GPS location during the active trip'
);

select public._trtest_assert(
  (select (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) -> 'passenger_location' ->> 'latitude') = '8.4841'
     and (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) ->> 'passenger_sharing_granted') = 'true'),
  'H64: the assigned driver sees the consented passenger location and sharing status'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555502',
  $q$select count(*)::text from public.transport_passenger_locations$q$,
  '1',
  'H65: only the assigned driver can read the passenger location row while sharing is active'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select count(*)::text from public.transport_passenger_locations$q$,
  '0',
  'H66: other signed-in users cannot read the passenger location row'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(
       repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrive_stop',
       (select id from public._trtest_ids where key = 'trip1_stop2')
     )$q$,
  '22023',
  'H67: arriving at a stop that is not the next stop in sequence is rejected'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrive_stop', null) ->> 'status'$q$,
  'STOP_REACHED',
  'H68: driver manually confirms arrival at the intermediate stop'
);

select public._trtest_assert(
  (select s.arrival_status = 'arrived' and s.arrival_at is not null and s.completed_at is null
     from public.transport_trip_stops s
     where s.trip_id = (select id from public._trtest_ids where key = 'trip1') and s.sequence = 1),
  'H69: intermediate stop is arrived but not yet completed'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(
       repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'complete_stop',
       (select id from public._trtest_ids where key = 'trip1_stop2')
     )$q$,
  '22023',
  'H70: completing a stop other than the current stop is rejected'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'complete_stop', null) ->> 'status'$q$,
  'TRIP_STARTED',
  'H71: completing the intermediate stop resumes the trip'
);

select public._trtest_assert(
  (select s.arrival_status = 'completed' and s.completed_at is not null
     from public.transport_trip_stops s
     where s.trip_id = (select id from public._trtest_ids where key = 'trip1') and s.sequence = 1)
  and (select current_stop_sequence = 2 from public.transport_trips where id = (select id from public._trtest_ids where key = 'trip1')),
  'H72: intermediate stop completion is timestamped and advances to the destination'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'arrive_stop', null) ->> 'status'$q$,
  'STOP_REACHED',
  'H73: driver manually confirms arrival at the final destination'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'complete_stop', null)$q$,
  '55000',
  'H74: final destination cannot be completed with Complete stop'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_trip_action(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip1'), 'complete_trip', null) ->> 'status'$q$,
  'TRIP_COMPLETED',
  'H75: STOP_REACHED at the destination completes the trip'
);

select public._trtest_assert(
  (select s.arrival_status = 'completed' and s.completed_at is not null
     from public.transport_trip_stops s
     where s.trip_id = (select id from public._trtest_ids where key = 'trip1') and s.sequence = 2)
  and (select completed_at is not null from public.transport_trips where id = (select id from public._trtest_ids where key = 'trip1'))
  and (select count(*) = 9 from public.transport_trip_events where trip_id = (select id from public._trtest_ids where key = 'trip1'))
  and (select string_agg(event_type, ',' order by created_at) =
       'TRIP_REQUESTED,TRIP_ACCEPTED,DRIVER_EN_ROUTE,ARRIVED_AT_PICKUP,TRIP_STARTED,STOP_REACHED,STOP_COMPLETED,STOP_REACHED,TRIP_COMPLETED'
       from public.transport_trip_events where trip_id = (select id from public._trtest_ids where key = 'trip1')),
  'H76: completed trip has timestamps on every stop and a complete ordered event trail'
);

select public._trtest_assert(
  (select active_trip_id is null from public.transport_driver_locations where driver_id = (select id from public._trtest_ids where key = 'driver1'))
  and (select not sharing from public.transport_passenger_locations where trip_id = (select id from public._trtest_ids where key = 'trip1'))
  and (select not granted from public.transport_location_consents
       where trip_id = (select id from public._trtest_ids where key = 'trip1') and scope = 'passenger_trip_sharing'),
  'H77: completing a trip releases the driver active trip and stops passenger location sharing'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555502',
  $q$select count(*)::text from public.transport_passenger_locations$q$,
  '0',
  'H78: passenger location row is no longer visible to the driver after completion'
);

select public._trtest_assert(
  (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) ->> 'passenger_location') is null
  and (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), repeat('a1', 32)) ->> 'passenger_sharing_granted') = 'false',
  'H79: completed trip payload no longer exposes passenger location or sharing'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null) -> 'passenger' ->> 'phone')$q$,
  '+23276555111',
  'H80: founder (admin) trip view includes the passenger phone'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (public.transport_trip_detail((select id from public._trtest_ids where key = 'trip1'), null) -> 'driver' ->> 'whatsapp_phone')$q$,
  '+23276100001',
  'H81: founder (admin) trip view includes the driver phone'
);

-- Cancel flows.
select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip_open')) ->> 'status'$q$,
  'ACCEPTED',
  'H82: driver accepts the second trip after completing the first'
);

update public.transport_driver_locations
   set updated_at = now() - interval '10 seconds'
 where driver_id = (select id from public._trtest_ids where key = 'driver1');

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_publish_location(repeat('a1', 32), 8.4860, -13.2310, 9, 120, 6.0, now()) ->> 'active_trip_id'$q$,
  (select id::text from public._trtest_ids where key = 'trip_open'),
  'H82b: a location update during an accepted trip is tagged with the active trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip_open'), null, null)$q$,
  '42501',
  'H83: another passenger cannot cancel the trip'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip_open'), 'Plans changed', null) ->> 'status'$q$,
  'CANCELLED',
  'H84: passenger cancels a trip before pickup'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip_open'), null, null)$q$,
  '55000',
  'H85: a cancelled trip cannot be cancelled again'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a5', 32), (select id from public._trtest_ids where key = 'trip_open'))$q$,
  '55000',
  'H86: a cancelled trip cannot be accepted'
);

select public._trtest_assert(
  (select active_trip_id is null from public.transport_driver_locations where driver_id = (select id from public._trtest_ids where key = 'driver1'))
  and (select count(*) = 1 from public.transport_driver_location_history
       where driver_id = (select id from public._trtest_ids where key = 'driver1') and trip_id = (select id from public._trtest_ids where key = 'trip_open')),
  'H87: cancellation releases the active trip while preserving recorded trip location history'
);

-- Driver-initiated cancellation.
insert into public._trtest_ids (key, id)
select 'trip3', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', null,
       public._trtest_stops2(), public._trtest_route(1), null
     ) ->> 'trip_id'$q$,
  'H88: passenger requests a third trip'
))::uuid;

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip3'))$q$,
  'H89: driver accepts the third trip'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip3'), 'Vehicle problem', repeat('a1', 32)) ->> 'status'$q$,
  'CANCELLED',
  'H90: driver can cancel an accepted trip before pickup'
);

select public._trtest_assert(
  (select actor_role = 'driver' from public.transport_trip_events
   where trip_id = (select id from public._trtest_ids where key = 'trip3') and event_type = 'TRIP_CANCELLED')
  and (select cancelled_by = '55555555-5555-4555-8555-555555555502'
       from public.transport_trips where id = (select id from public._trtest_ids where key = 'trip3')),
  'H91: driver cancellation records the driver as actor and canceller'
);

-- Passenger cancels a REQUESTED trip.
insert into public._trtest_ids (key, id)
select 'trip4', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Ibrahim Sesay', '+23276555222', null,
       public._trtest_stops2(), public._trtest_route(1), null
     ) ->> 'trip_id'$q$,
  'H92: passenger requests a fourth trip'
))::uuid;

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip4'), 'No longer needed', null) ->> 'status'$q$,
  'CANCELLED',
  'H93: passenger can cancel a trip that no driver has accepted yet'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_cancel_trip((select id from public._trtest_ids where key = 'trip4'), null, null)$q$,
  '42501',
  'H94: logged-out visitors cannot cancel trips'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select public.transport_driver_dashboard(repeat('a1', 32)) -> 'today' ->> 'completed_trips'$q$,
  '1',
  'H95: driver dashboard reports today completed trips'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select jsonb_array_length(public.transport_driver_dashboard(repeat('a1', 32)) -> 'recent_trips')::text$q$,
  '3',
  'H96: driver dashboard lists recent completed and cancelled trips'
);

-- ---------------------------------------------------------------------------
-- I. Incident reports and founder resolution
-- ---------------------------------------------------------------------------

select public._trtest_err(
  'anon', null,
  $q$select public.transport_create_report('safety', 'Something happened on the way', null, (select id from public._trtest_ids where key = 'driver1'))$q$,
  '42501',
  'I1: anonymous visitors cannot submit incident reports'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555507',
  $q$select public.transport_create_report('safety', 'Something happened on the way', null, (select id from public._trtest_ids where key = 'driver1'))$q$,
  '42501',
  'I2: suspended accounts cannot submit incident reports'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_report('rude', 'Something happened on the way', null, (select id from public._trtest_ids where key = 'driver1'))$q$,
  '22023',
  'I3: report category must be one of the configured categories'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_report('safety', 'oops', null, (select id from public._trtest_ids where key = 'driver1'))$q$,
  '22023',
  'I4: report description must be meaningful'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_report('safety', 'Something happened on the way', null, null)$q$,
  '22023',
  'I5: a report needs a trip or a driver'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_create_report('safety', 'Something happened on the way', (select id from public._trtest_ids where key = 'trip1'), null)$q$,
  'P0002',
  'I6: a user cannot report against someone else''s trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_report('vehicle', 'The helmet was damaged', null, gen_random_uuid())$q$,
  'P0002',
  'I7: reporting an unknown driver is rejected'
);

insert into public._trtest_ids (key, id)
select 'report1', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_report(
       'safety', 'Driver took an unsafe shortcut near Lumley.', (select id from public._trtest_ids where key = 'trip1'), null
     ) ->> 'report_id'$q$,
  'I8: passenger reports an incident linked to a completed trip'
))::uuid;

select public._trtest_assert(
  (select r.trip_id = (select id from public._trtest_ids where key = 'trip1')
     and r.driver_id = (select id from public._trtest_ids where key = 'driver1')
     and r.status = 'open'
   from public.transport_reports r where r.id = (select id from public._trtest_ids where key = 'report1')),
  'I9: the report is stored open and linked to the trip driver'
);

insert into public._trtest_ids (key, id)
select 'report2', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select public.transport_create_report(
       'driver_behaviour', 'Driver was rude on the phone.', null, (select id from public._trtest_ids where key = 'driver1')
     ) ->> 'report_id'$q$,
  'I10: signed-in user reports a driver directly'
))::uuid;

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*)::text from public.transport_reports$q$,
  '1',
  'I11: RLS limits reporters to their own reports'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select count(*)::text from public.transport_reports$q$,
  '2',
  'I12: founder can read all reports'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_list_reports(null)$q$,
  '42501',
  'I13: non-founders cannot list all reports'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_list_reports('open') -> 'reports')::text$q$,
  '2',
  'I14: founder lists open reports'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_resolve_report((select id from public._trtest_ids where key = 'report1'), 'lost', null)$q$,
  '22023',
  'I15: report resolution requires a valid status'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_resolve_report((select id from public._trtest_ids where key = 'report1'), 'resolved', 'Done')$q$,
  '42501',
  'I16: non-founders cannot resolve reports'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_resolve_report(gen_random_uuid(), 'resolved', null)$q$,
  'P0002',
  'I17: resolving an unknown report returns not found'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_resolve_report((select id from public._trtest_ids where key = 'report1'), 'reviewing', null) ->> 'status'$q$,
  'reviewing',
  'I18: founder moves a report into reviewing'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_resolve_report((select id from public._trtest_ids where key = 'report1'), 'resolved', 'Spoke with the driver and issued a warning.') ->> 'status'$q$,
  'resolved',
  'I19: founder resolves the report with a note'
);

select public._trtest_assert(
  (select status = 'resolved' and resolved_by = '55555555-5555-4555-8555-555555555501' and resolved_at is not null
   from public.transport_reports where id = (select id from public._trtest_ids where key = 'report1')),
  'I20: resolved report stores resolver and timestamp'
);

-- ---------------------------------------------------------------------------
-- J. Administrative transport dashboard, auditing and retention
-- ---------------------------------------------------------------------------

-- Active trip for the live fleet map.
insert into public._trtest_ids (key, id)
select 'trip_live', (public._trtest_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_create_trip(
       (select id from public._trtest_ids where key = 'cat_bikes'),
       'Fatmata Bangura', '+23276555111', 'Airport run',
       public._trtest_stops2(), public._trtest_route(1), null
     ) ->> 'trip_id'$q$,
  'J1: passenger requests a live trip for fleet monitoring'
))::uuid;

select public._trtest_ok(
  'anon', null,
  $q$select public.transport_driver_accept_trip(repeat('a1', 32), (select id from public._trtest_ids where key = 'trip_live'))$q$,
  'J2: driver accepts the live trip'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_overview()$q$,
  '42501',
  'J3: non-founders cannot load the transport admin overview'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select concat_ws('|',
       o -> 'drivers' ->> 'total',
       o -> 'drivers' ->> 'pending',
       o -> 'drivers' ->> 'verified',
       o -> 'drivers' ->> 'suspended',
       o ->> 'online_drivers',
       o ->> 'live_locations',
       o -> 'trips' ->> 'active',
       o -> 'trips' ->> 'completed_today',
       o -> 'trips' ->> 'cancelled_today',
       o -> 'trips' ->> 'total',
       o -> 'reports' ->> 'open',
       o -> 'reports' ->> 'resolved'
     )
     from (select public.transport_admin_overview() as o) s$q$,
  '5|1|4|0|3|3|1|1|3|5|1|1',
  'J4: admin overview reports accurate driver, online, trip and report counts'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_live_map(null, null, null) -> 'drivers')::text$q$,
  '3',
  'J5: live fleet map lists the three online verified drivers'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select ((m -> 'trips' -> 0 ->> 'id') = (select id::text from public._trtest_ids where key = 'trip_live')
       and (m -> 'trips' -> 0 ->> 'status') = 'ACCEPTED'
       and (m -> 'trips' -> 0 ->> 'passenger_phone') = '+23276555111'
       and (m -> 'trips' -> 0 ->> 'driver_phone') = '+23276100001'
       and jsonb_array_length(m -> 'trips' -> 0 -> 'stops') = 2)::text
     from (select public.transport_admin_live_map(null, null, null) as m) s$q$,
  'true',
  'J6: live fleet map exposes the active trip with stops and authorised contact numbers'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_live_map((select id from public._trtest_ids where key = 'cat_kekeh'), null, null) -> 'drivers')::text$q$,
  '1',
  'J7: live fleet map can be filtered by vehicle category'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_live_map(null, (select id from public._trtest_ids where key = 'district_western_urban'), null) -> 'drivers')::text$q$,
  '2',
  'J8: live fleet map can be filtered by district'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_live_map(null, null, 'Kadiatu') -> 'drivers' -> 0 ->> 'full_name'$q$,
  'Kadiatu Koroma',
  'J9: live fleet map supports a text search'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_live_map(null, null, null)$q$,
  '42501',
  'J10: non-founders cannot view the live fleet map'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_admin_audit_logs where action = 'transport.fleet.viewed'$q$,
  '1',
  'J11: live fleet access is audited once per minute per founder'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (jsonb_array_length(h -> 'points') >= 2
       and h ->> 'driver_name' = 'Abu Bakarr Kamara'
       and (h -> 'points' -> 0) ? 'latitude'
       and (h -> 'points' -> 0) ? 'longitude'
       and (h -> 'points' -> 0) ? 'recorded_at'
       and (h -> 'points' -> 0) ? 'sharing')::text
     from (select public.transport_admin_location_history((select id from public._trtest_ids where key = 'driver1'), 200) as h) s$q$,
  'true',
  'J12: founder can review a driver location history with full point metadata'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_location_history((select id from public._trtest_ids where key = 'driver1'), 200)$q$,
  '42501',
  'J13: non-founders cannot read driver location history'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_location_history(gen_random_uuid(), 200)$q$,
  'P0002',
  'J14: location history for an unknown driver returns not found'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_admin_audit_logs where action = 'transport.location_history.viewed'$q$,
  '1',
  'J15: sensitive location history access is recorded in the audit log'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_trip_history(null, null, null, null, null, 100) -> 'trips')::text$q$,
  '5',
  'J16: founder trip history lists every trip'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select ((t -> 'trips' -> 0 ->> 'id') = (select id::text from public._trtest_ids where key = 'trip1')
       and (t -> 'trips' -> 0 ->> 'status') = 'TRIP_COMPLETED'
       and (t -> 'trips' -> 0 ->> 'stop_count') = '3'
       and (t -> 'trips' -> 0 ->> 'pickup_name') = 'Clock Tower Roundabout, Freetown'
       and (t -> 'trips' -> 0 ->> 'destination_name') = 'Lumley Beach')::text
     from (select public.transport_admin_trip_history(null, null, 'TRIP_COMPLETED', null, null, 100) as t) s$q$,
  'true',
  'J17: trip history can be filtered by status and includes stop context'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_trip_history(null, null, null, null, null, 100)$q$,
  '42501',
  'J18: non-founders cannot read transport trip history'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (count(*) >= 2)::text from public.transport_admin_audit_logs where action = 'transport.trip_history.viewed'$q$,
  'true',
  'J19: trip history access is recorded in the audit log'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (jsonb_array_length(public.transport_admin_audit_logs(300) -> 'logs') >= 1)::text$q$,
  'true',
  'J20: founder can read the transport audit log'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_audit_logs(100)$q$,
  '42501',
  'J21: non-founders cannot read the transport audit log'
);

select public._trtest_err(
  'anon', null,
  $q$select public.transport_admin_audit_logs(100)$q$,
  '42501',
  'J22: anonymous visitors cannot read the transport audit log'
);

-- Category enable / disable controls.
select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_set_category_active((select id from public._trtest_ids where key = 'cat_bikes'), false)$q$,
  '42501',
  'J23: non-founders cannot enable or disable vehicle categories'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_set_category_active((select id from public._trtest_ids where key = 'cat_bikes'), null)$q$,
  '22023',
  'J24: toggling a category requires an explicit active flag'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_set_category_active(gen_random_uuid(), false)$q$,
  'P0002',
  'J25: toggling an unknown category returns not found'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_set_category_active((select id from public._trtest_ids where key = 'cat_bikes'), false) ->> 'is_active'$q$,
  'false',
  'J26: founder disables the bikes category'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '0',
  'J27: drivers of a disabled category are removed from passenger search'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_set_category_active((select id from public._trtest_ids where key = 'cat_bikes'), true) ->> 'is_active'$q$,
  'true',
  'J28: founder re-enables the bikes category'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '2',
  'J29: re-enabled category drivers are discoverable again'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (count(*) >= 2)::text from public.transport_admin_audit_logs where action = 'transport.category.updated'$q$,
  'true',
  'J30: category toggles are recorded in the audit log'
);

-- Configurable transport settings.
select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_update_settings('{"default_radius_m": 3000}'::jsonb)$q$,
  '42501',
  'J31: non-founders cannot change transport settings'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"time_travel": true}'::jsonb)$q$,
  '22023',
  'J32: unknown transport settings are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"stale_after_seconds": 5}'::jsonb)$q$,
  '22023',
  'J33: out-of-range transport settings are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.transport_admin_update_settings('{"max_radius_m": 4000}'::jsonb)$q$,
  '22023',
  'J34: maximum radius cannot be set below the default radius'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select concat_ws('|',
       r -> 'settings' ->> 'default_radius_m',
       r -> 'settings' ->> 'max_radius_m',
       r -> 'settings' ->> 'online_update_interval_seconds',
       r ->> 'ok')
     from (select public.transport_admin_update_settings(
       '{"default_radius_m": 4000, "max_radius_m": 40000, "location_retention_days": 30, "online_update_interval_seconds": 15}'::jsonb
     ) as r) s$q$,
  '4000|40000|15|true',
  'J35: founder updates valid transport settings'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select concat_ws('|',
       r -> 'settings' ->> 'default_radius_m',
       r -> 'settings' ->> 'max_radius_m')
     from (select public.transport_admin_update_settings(
       '{"default_radius_m": 5000, "max_radius_m": 50000}'::jsonb
     ) as r) s$q$,
  '5000|50000',
  'J36: founder restores the default discovery radii'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (count(*) >= 2)::text from public.transport_admin_audit_logs where action = 'transport.settings.updated'$q$,
  'true',
  'J37: settings changes are recorded in the audit log'
);

-- Account suspension removes a driver from discovery, contact and the fleet map.
select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.admin_set_account_suspension('55555555-5555-4555-8555-555555555509', true, 'Reported incident under review')$q$,
  'J38: founder suspends a driver account through account moderation'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '1',
  'J39: a suspended driver disappears from passenger search'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver4'))$q$,
  'P0002',
  'J40: contact details of a suspended driver are not released'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select jsonb_array_length(public.transport_admin_live_map(null, null, null) -> 'drivers')::text$q$,
  '2',
  'J41: a suspended driver is hidden from the live fleet map'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select public.admin_set_account_suspension('55555555-5555-4555-8555-555555555509', false, null)$q$,
  'J42: founder lifts the account suspension'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.transport_find_nearby_drivers(8.4840, -13.2299, 5000, null, null, 50)$q$,
  '2',
  'J43: the restored driver is discoverable again'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_driver_contact((select id from public._trtest_ids where key = 'driver4')) ->> 'full_name'$q$,
  'Kadiatu Koroma',
  'J44: the restored driver contact details are available again'
);

-- Location-data retention purge.
insert into public.transport_driver_location_history (driver_id, latitude, longitude, recorded_at)
values ((select id from public._trtest_ids where key = 'driver1'), 8.48, -13.23, now() - interval '60 days');
delete from public.transport_passenger_locations where trip_id = (select id from public._trtest_ids where key = 'trip1');
insert into public.transport_passenger_locations (trip_id, passenger_id, latitude, longitude, accuracy_m, sharing, recorded_at, updated_at)
values (
  (select id from public._trtest_ids where key = 'trip1'),
  '55555555-5555-4555-8555-555555555505',
  8.4841, -13.2301, 15, false, now() - interval '48 hours', now() - interval '48 hours'
);
insert into public.transport_otp_codes (driver_id, phone, code_hash, expires_at, created_at)
values ((select id from public._trtest_ids where key = 'driver1'), '+23276100001', 'aa:bb', now() - interval '4 days', now() - interval '3 days');
insert into public.transport_driver_sessions (driver_id, token_hash, expires_at, created_at)
values ((select id from public._trtest_ids where key = 'driver4'), repeat('f1', 32), now() - interval '3 days', now() - interval '4 days');

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select public.transport_admin_purge_expired_data()$q$,
  '42501',
  'J45: non-founders cannot run the retention purge'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select ((r ->> 'ok')::boolean
       and (r ->> 'location_history_deleted')::int >= 1
       and (r ->> 'passenger_locations_deleted')::int >= 1
       and (r ->> 'otp_codes_deleted')::int >= 1
       and (r ->> 'sessions_deleted')::int >= 1)::text
     from (select public.transport_admin_purge_expired_data() as r) s$q$,
  'true',
  'J46: founder purge removes expired history, passenger locations, OTP codes and sessions'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_driver_location_history
     where driver_id = (select id from public._trtest_ids where key = 'driver1')
       and recorded_at < now() - interval '30 days'$q$,
  '0',
  'J47: location history older than the retention window is deleted'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (count(*) >= 1)::text from public.transport_driver_location_history
     where driver_id = (select id from public._trtest_ids where key = 'driver1')$q$,
  'true',
  'J48: location history inside the retention window is preserved'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_passenger_locations$q$,
  '0',
  'J49: expired passenger trip locations are deleted after the retention window'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_otp_codes where code_hash = 'aa:bb'$q$,
  '0',
  'J50: old OTP codes are purged'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_driver_sessions where token_hash = repeat('f1', 32)$q$,
  '0',
  'J51: expired driver sessions are purged'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.transport_admin_audit_logs where action = 'transport.data.purged'$q$,
  '1',
  'J52: retention purge is recorded in the audit log'
);

-- ---------------------------------------------------------------------------
-- K. Row level security, direct write denials, spatial data and storage policies
-- ---------------------------------------------------------------------------

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*)::text from public.transport_driver_locations$q$,
  '0',
  'K1: signed-in passengers cannot read live driver location rows directly'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555502',
  $q$select count(*)::text from public.transport_driver_locations$q$,
  '1',
  'K2: a driver can read only their own live driver location row'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555502',
  $q$select count(*)::text from public.transport_driver_profiles$q$,
  '1',
  'K3: a driver can read only their own driver profile'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555502',
  $q$select count(*)::text from public.transport_driver_location_history$q$,
  '0',
  'K4: location history rows are visible to founders only'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select (count(*) >= 1)::text from public.transport_driver_location_history$q$,
  'true',
  'K5: founder can read driver location history'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*)::text from public.transport_trips$q$,
  '3',
  'K6: a passenger only sees trips they requested'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555506',
  $q$select count(*)::text from public.transport_trips$q$,
  '2',
  'K7: another passenger only sees their own trips'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$insert into public.transport_vehicle_categories (slug, name) values ('spaceships', 'Spaceships')$q$,
  '42501',
  'K8: clients cannot insert vehicle categories directly'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$update public.transport_driver_profiles set full_name = 'Changed' where user_id = '55555555-5555-4555-8555-555555555505'$q$,
  '42501',
  'K9: clients cannot update driver profiles directly'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$insert into public.transport_trips (passenger_id, category_id, status, passenger_name, passenger_phone)
     values ('55555555-5555-4555-8555-555555555505', (select id from public._trtest_ids where key = 'cat_bikes'), 'REQUESTED', 'Fatmata Bangura', '+23276555111')$q$,
  '42501',
  'K10: clients cannot insert trips directly and must use the validated trip RPC'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*) from public.transport_otp_codes$q$,
  '42501',
  'K11: OTP codes are not readable by signed-in users'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*) from public.transport_driver_sessions$q$,
  '42501',
  'K12: driver session tokens are not readable by signed-in users'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (location is not null)::text from public.transport_driver_locations
     where driver_id = (select id from public._trtest_ids where key = 'driver1')$q$,
  'true',
  'K13: PostGIS geography is populated for live driver locations'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select (count(*) > 0 and count(*) = count(location))::text from public.transport_driver_location_history$q$,
  'true',
  'K14: PostGIS geography is populated for every historical driver location'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select "public"::text || '|' || file_size_limit::text || '|' || array_length(allowed_mime_types, 1)::text
     from storage.buckets where id = 'transport-driver-documents'$q$,
  'false|5242880|3',
  'K15: driver documents bucket is private with a 5 MB limit and 3 image types'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$insert into storage.objects (bucket_id, name)
     values ('transport-driver-documents', '55555555-5555-4555-8555-555555555508/face-selfie.jpg')$q$,
  'K16: a signed-in driver can upload a face photo into their own folder'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$insert into storage.objects (bucket_id, name)
     values ('transport-driver-documents', '55555555-5555-4555-8555-555555555502/face-selfie.jpg')$q$,
  '42501',
  'K17: drivers cannot upload into another user folder'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$insert into storage.objects (bucket_id, name)
     values ('transport-driver-documents', '55555555-5555-4555-8555-555555555508/vehicle-bad.exe')$q$,
  '42501',
  'K18: non-image driver document uploads are rejected'
);

select public._trtest_err(
  'authenticated', '55555555-5555-4555-8555-555555555510',
  $q$insert into storage.objects (bucket_id, name)
     values ('transport-driver-documents', '55555555-5555-4555-8555-555555555510/face-selfie.jpg')$q$,
  '42501',
  'K19: accounts without a marketplace profile cannot upload driver documents'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '1',
  'K20: a driver can see their own uploaded document'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '0',
  'K21: other signed-in users cannot see driver documents'
);

select public._trtest_expect_scalar(
  'authenticated', '55555555-5555-4555-8555-555555555501',
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '1',
  'K22: founder can review uploaded driver documents'
);

select public._trtest_expect_scalar(
  'anon', null,
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '0',
  'K23: anonymous visitors cannot list driver documents'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555505',
  $q$delete from storage.objects
     where bucket_id = 'transport-driver-documents'
       and name = '55555555-5555-4555-8555-555555555508/face-selfie.jpg'$q$,
  'K24: deleting another user document is a no-op under row level security'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '1',
  'K25: the document remains after another user attempts to delete it'
);

select public._trtest_ok(
  'authenticated', '55555555-5555-4555-8555-555555555508',
  $q$delete from storage.objects
     where bucket_id = 'transport-driver-documents'
       and name = '55555555-5555-4555-8555-555555555508/face-selfie.jpg'$q$,
  'K26: a driver can delete their own document'
);

select public._trtest_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from storage.objects where bucket_id = 'transport-driver-documents'$q$,
  '0',
  'K27: the owner delete removes the driver document'
);

select count(*) as passed_checks from public._trtest_results;

rollback;
