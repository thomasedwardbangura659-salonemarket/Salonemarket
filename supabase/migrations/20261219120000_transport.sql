-- CITYMarket Transport — ride-hailing, live GPS, multi-stop journeys and fleet monitoring
-- Additive migration. Builds on the existing CITYMarket auth, profiles, districts and
-- founder administration. Nothing here alters or deletes existing marketplace data.
--
-- Design notes:
--  * Every client write goes through a SECURITY DEFINER function; direct table writes
--    are revoked. Reads that are safe are exposed through RLS policies.
--  * Coordinates are stored as latitude/longitude. When PostGIS is available (Supabase
--    and the PostGIS-enabled test harness) geography(Point,4326) columns, GiST indexes
--    and an ST_DWithin-based nearby-driver search are installed at the end of this file.
--    When PostGIS is unavailable the same search falls back to haversine distance.
--  * OTP codes are stored only as salted SHA-256 hashes using PostgreSQL's built-in
--    sha256(); driver sessions are stored only as SHA-256 token hashes.
--  * Driver location history is bounded by a configurable retention window that an
--    administrator can purge from the dashboard (or with a scheduled job).

-- ---------------------------------------------------------------------------
-- 1. Settings (single row)
-- ---------------------------------------------------------------------------

create table if not exists public.transport_settings (
  id boolean primary key default true check (id),
  stale_after_seconds integer not null default 90 check (stale_after_seconds between 30 and 600),
  location_stale_seconds integer not null default 45 check (location_stale_seconds between 10 and 300),
  online_update_interval_seconds integer not null default 15 check (online_update_interval_seconds between 5 and 120),
  trip_update_interval_seconds integer not null default 4 check (trip_update_interval_seconds between 2 and 60),
  default_radius_m integer not null default 5000 check (default_radius_m between 500 and 50000),
  max_radius_m integer not null default 50000 check (max_radius_m between 1000 and 100000),
  max_intermediate_stops integer not null default 8 check (max_intermediate_stops between 0 and 20),
  location_retention_days integer not null default 30 check (location_retention_days between 1 and 365),
  passenger_location_hours integer not null default 24 check (passenger_location_hours between 1 and 168),
  otp_ttl_seconds integer not null default 300 check (otp_ttl_seconds between 60 and 900),
  otp_max_attempts integer not null default 5 check (otp_max_attempts between 3 and 10),
  otp_max_per_hour integer not null default 5 check (otp_max_per_hour between 1 and 20),
  session_days integer not null default 30 check (session_days between 1 and 90),
  updated_at timestamptz not null default now()
);

insert into public.transport_settings (id) values (true)
on conflict (id) do nothing;

comment on table public.transport_settings is
  'Configurable transport thresholds: stale availability/location expiry, update intervals, search radius, stop limits, OTP rules and retention windows.';

-- ---------------------------------------------------------------------------
-- 2. Central vehicle categories
-- ---------------------------------------------------------------------------

create table if not exists public.transport_vehicle_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null unique check (char_length(btrim(name)) between 2 and 40),
  description text not null default '' check (char_length(description) <= 200),
  icon text not null default 'taxi' check (icon in ('bikes','kekeh','minibus','taxi','van','lorry','truck')),
  colour text not null default '#f97316' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  seat_capacity integer not null default 1 check (seat_capacity between 1 and 60),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.transport_vehicle_categories (slug, name, description, icon, colour, seat_capacity, sort_order)
values
  ('bikes', 'Bikes', 'Motorbike and okada rides for one or two passengers.', 'bikes', '#f97316', 2, 1),
  ('kekeh', 'Kekeh', 'Motorised tricycle (kekeh) for short town trips and light loads.', 'kekeh', '#eab308', 3, 2),
  ('minibus', 'Minibus', 'Shared and private minibus journeys between towns and communities.', 'minibus', '#3b82f6', 15, 3),
  ('taxis', 'Taxis', 'Private taxi cars for town and intercity journeys.', 'taxi', '#ef4444', 4, 4),
  ('delivery-vans', 'Delivery Vans', 'Vans for moving goods, parcels and small loads.', 'van', '#8b5cf6', 2, 5),
  ('lorries', 'Lorries', 'Medium lorries for farm produce and building materials.', 'lorry', '#10b981', 3, 6),
  ('trucks', 'Trucks', 'Heavy trucks for large loads and long-distance haulage.', 'truck', '#64748b', 2, 7)
on conflict (slug) do nothing;

comment on table public.transport_vehicle_categories is
  'Single source of truth for CITYMarket Transport vehicle categories. Passengers filter and administrators enable/disable categories here.';

-- ---------------------------------------------------------------------------
-- 3. Driver profiles, vehicles and verification
-- ---------------------------------------------------------------------------

create table if not exists public.transport_driver_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  whatsapp_phone text not null unique check (whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'),
  residential_address text not null check (char_length(btrim(residential_address)) between 3 and 240),
  district_id uuid not null references public.districts (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'suspended')),
  status_note text check (status_note is null or char_length(status_note) <= 400),
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transport_driver_profiles_status_idx
  on public.transport_driver_profiles (status);
create index if not exists transport_driver_profiles_district_idx
  on public.transport_driver_profiles (district_id);
create index if not exists transport_driver_profiles_name_idx
  on public.transport_driver_profiles (lower(full_name));

comment on table public.transport_driver_profiles is
  'One driver profile per authenticated user. Pending, rejected and suspended drivers are never shown as verified.';

create table if not exists public.transport_vehicles (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null unique references public.transport_driver_profiles (id) on delete cascade,
  category_id uuid not null references public.transport_vehicle_categories (id) on delete restrict,
  registration_number text not null check (char_length(btrim(registration_number)) between 2 and 24),
  description text check (description is null or char_length(description) <= 300),
  photo_path text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transport_vehicles_category_idx
  on public.transport_vehicles (category_id);
create unique index if not exists transport_vehicles_registration_unique
  on public.transport_vehicles (upper(regexp_replace(registration_number, '\s+', '', 'g')));

create table if not exists public.transport_driver_verifications (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null unique references public.transport_driver_profiles (id) on delete cascade,
  face_photo_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 400),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transport_driver_verifications_status_idx
  on public.transport_driver_verifications (status);

-- ---------------------------------------------------------------------------
-- 4. Availability, live locations and location history
-- ---------------------------------------------------------------------------

create table if not exists public.transport_driver_availability (
  driver_id uuid primary key references public.transport_driver_profiles (id) on delete cascade,
  is_online boolean not null default false,
  online_since timestamptz,
  offline_since timestamptz,
  last_heartbeat_at timestamptz,
  last_location_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists transport_driver_availability_online_idx
  on public.transport_driver_availability (is_online, last_heartbeat_at);

create table if not exists public.transport_driver_locations (
  driver_id uuid primary key references public.transport_driver_profiles (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or (accuracy_m >= 0 and accuracy_m <= 100000)),
  heading double precision check (heading is null or (heading >= 0 and heading <= 360)),
  speed_mps double precision check (speed_mps is null or (speed_mps >= 0 and speed_mps <= 150)),
  sharing boolean not null default false,
  active_trip_id uuid,
  recorded_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists transport_driver_locations_recorded_idx
  on public.transport_driver_locations (recorded_at desc);
create index if not exists transport_driver_locations_lat_lng_idx
  on public.transport_driver_locations (latitude, longitude);

create table if not exists public.transport_driver_location_history (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.transport_driver_profiles (id) on delete cascade,
  trip_id uuid,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or (accuracy_m >= 0 and accuracy_m <= 100000)),
  heading double precision check (heading is null or (heading >= 0 and heading <= 360)),
  speed_mps double precision check (speed_mps is null or (speed_mps >= 0 and speed_mps <= 150)),
  sharing boolean not null default false,
  recorded_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists transport_driver_location_history_driver_idx
  on public.transport_driver_location_history (driver_id, recorded_at desc);
create index if not exists transport_driver_location_history_recorded_idx
  on public.transport_driver_location_history (recorded_at);

-- ---------------------------------------------------------------------------
-- 5. Trips, stops and events
-- ---------------------------------------------------------------------------

create table if not exists public.transport_trips (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references auth.users (id) on delete restrict,
  driver_id uuid references public.transport_driver_profiles (id) on delete set null,
  category_id uuid not null references public.transport_vehicle_categories (id) on delete restrict,
  status text not null default 'REQUESTED' check (
    status in (
      'REQUESTED', 'ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP',
      'TRIP_STARTED', 'STOP_REACHED', 'TRIP_COMPLETED', 'CANCELLED'
    )
  ),
  passenger_name text not null check (char_length(btrim(passenger_name)) between 2 and 120),
  passenger_phone text not null check (passenger_phone ~ '^\+[1-9][0-9]{7,14}$'),
  notes text check (notes is null or char_length(notes) <= 500),
  current_stop_sequence integer not null default 0 check (current_stop_sequence >= 0),
  total_distance_m double precision check (total_distance_m is null or (total_distance_m >= 0 and total_distance_m <> 'NaN'::double precision and total_distance_m <> 'Infinity'::double precision)),
  total_duration_s double precision check (total_duration_s is null or (total_duration_s >= 0 and total_duration_s <> 'NaN'::double precision and total_duration_s <> 'Infinity'::double precision)),
  route_provider text check (route_provider is null or char_length(route_provider) <= 40),
  route_geometry jsonb,
  route_legs jsonb,
  route_calculated_at timestamptz,
  requested_at timestamptz not null default now(),
  accepted_at timestamptz,
  en_route_at timestamptz,
  arrived_at_pickup_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transport_trips_driver_idx
  on public.transport_trips (driver_id);
create index if not exists transport_trips_passenger_idx
  on public.transport_trips (passenger_id, requested_at desc);
create index if not exists transport_trips_status_idx
  on public.transport_trips (status, requested_at desc);
create index if not exists transport_trips_category_status_idx
  on public.transport_trips (category_id, status);
create index if not exists transport_trips_requested_idx
  on public.transport_trips (requested_at desc);

create table if not exists public.transport_trip_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.transport_trips (id) on delete cascade,
  sequence integer not null check (sequence >= 0),
  stop_type text not null check (stop_type in ('pickup', 'intermediate', 'destination')),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  description text check (description is null or char_length(description) <= 300),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  arrival_status text not null default 'pending' check (arrival_status in ('pending', 'arrived', 'completed')),
  arrival_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (trip_id, sequence)
);

create index if not exists transport_trip_stops_trip_idx
  on public.transport_trip_stops (trip_id, sequence);

create table if not exists public.transport_trip_events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.transport_trips (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  actor_role text not null check (actor_role in ('passenger', 'driver', 'admin', 'system')),
  event_type text not null check (char_length(event_type) between 2 and 60),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists transport_trip_events_trip_idx
  on public.transport_trip_events (trip_id, created_at);

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'transport_driver_locations_active_trip_fkey') then
    alter table public.transport_driver_locations
      add constraint transport_driver_locations_active_trip_fkey
      foreign key (active_trip_id) references public.transport_trips (id) on delete set null;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'transport_driver_location_history_trip_fkey') then
    alter table public.transport_driver_location_history
      add constraint transport_driver_location_history_trip_fkey
      foreign key (trip_id) references public.transport_trips (id) on delete set null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Location consents, passenger sharing, reports, audit, OTP and sessions
-- ---------------------------------------------------------------------------

create table if not exists public.transport_location_consents (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('passenger_trip_sharing', 'driver_availability_sharing')),
  trip_id uuid references public.transport_trips (id) on delete cascade,
  passenger_id uuid references auth.users (id) on delete cascade,
  driver_id uuid references public.transport_driver_profiles (id) on delete cascade,
  granted boolean not null,
  granted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (scope = 'passenger_trip_sharing' and trip_id is not null and passenger_id is not null and driver_id is null)
    or
    (scope = 'driver_availability_sharing' and driver_id is not null and trip_id is null and passenger_id is null)
  )
);

create unique index if not exists transport_location_consents_passenger_trip_uidx
  on public.transport_location_consents (trip_id) where scope = 'passenger_trip_sharing';
create unique index if not exists transport_location_consents_driver_active_uidx
  on public.transport_location_consents (driver_id) where scope = 'driver_availability_sharing';

create table if not exists public.transport_passenger_locations (
  trip_id uuid primary key references public.transport_trips (id) on delete cascade,
  passenger_id uuid not null references auth.users (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or (accuracy_m >= 0 and accuracy_m <= 100000)),
  sharing boolean not null default false,
  recorded_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.transport_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  trip_id uuid references public.transport_trips (id) on delete set null,
  driver_id uuid references public.transport_driver_profiles (id) on delete set null,
  category text not null check (category in ('safety', 'driver_behaviour', 'passenger_behaviour', 'vehicle', 'fare', 'other')),
  description text not null check (char_length(btrim(description)) between 5 and 2000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transport_reports_status_idx
  on public.transport_reports (status, created_at desc);
create index if not exists transport_reports_driver_idx
  on public.transport_reports (driver_id);

create table if not exists public.transport_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users (id) on delete restrict,
  action text not null check (char_length(action) between 3 and 80),
  target_type text not null check (char_length(target_type) between 2 and 40),
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists transport_admin_audit_logs_admin_idx
  on public.transport_admin_audit_logs (admin_id, created_at desc);
create index if not exists transport_admin_audit_logs_created_idx
  on public.transport_admin_audit_logs (created_at desc);

create table if not exists public.transport_otp_codes (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.transport_driver_profiles (id) on delete cascade,
  phone text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists transport_otp_codes_driver_idx
  on public.transport_otp_codes (driver_id, created_at desc);

create table if not exists public.transport_driver_sessions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.transport_driver_profiles (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists transport_driver_sessions_driver_idx
  on public.transport_driver_sessions (driver_id);

-- ---------------------------------------------------------------------------
-- 7. updated_at triggers
-- ---------------------------------------------------------------------------

drop trigger if exists transport_settings_set_updated_at on public.transport_settings;
create trigger transport_settings_set_updated_at
  before update on public.transport_settings
  for each row execute function public.set_updated_at();

drop trigger if exists transport_vehicle_categories_set_updated_at on public.transport_vehicle_categories;
create trigger transport_vehicle_categories_set_updated_at
  before update on public.transport_vehicle_categories
  for each row execute function public.set_updated_at();

drop trigger if exists transport_driver_profiles_set_updated_at on public.transport_driver_profiles;
create trigger transport_driver_profiles_set_updated_at
  before update on public.transport_driver_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists transport_vehicles_set_updated_at on public.transport_vehicles;
create trigger transport_vehicles_set_updated_at
  before update on public.transport_vehicles
  for each row execute function public.set_updated_at();

drop trigger if exists transport_driver_verifications_set_updated_at on public.transport_driver_verifications;
create trigger transport_driver_verifications_set_updated_at
  before update on public.transport_driver_verifications
  for each row execute function public.set_updated_at();

drop trigger if exists transport_driver_availability_set_updated_at on public.transport_driver_availability;
create trigger transport_driver_availability_set_updated_at
  before update on public.transport_driver_availability
  for each row execute function public.set_updated_at();

drop trigger if exists transport_trips_set_updated_at on public.transport_trips;
create trigger transport_trips_set_updated_at
  before update on public.transport_trips
  for each row execute function public.set_updated_at();

drop trigger if exists transport_location_consents_set_updated_at on public.transport_location_consents;
create trigger transport_location_consents_set_updated_at
  before update on public.transport_location_consents
  for each row execute function public.set_updated_at();

drop trigger if exists transport_passenger_locations_set_updated_at on public.transport_passenger_locations;
create trigger transport_passenger_locations_set_updated_at
  before update on public.transport_passenger_locations
  for each row execute function public.set_updated_at();

drop trigger if exists transport_reports_set_updated_at on public.transport_reports;
create trigger transport_reports_set_updated_at
  before update on public.transport_reports
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Internal helpers (execute revoked from clients)
-- ---------------------------------------------------------------------------

create or replace function public.transport_settings_json()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'stale_after_seconds', s.stale_after_seconds,
    'location_stale_seconds', s.location_stale_seconds,
    'online_update_interval_seconds', s.online_update_interval_seconds,
    'trip_update_interval_seconds', s.trip_update_interval_seconds,
    'default_radius_m', s.default_radius_m,
    'max_radius_m', s.max_radius_m,
    'max_intermediate_stops', s.max_intermediate_stops,
    'location_retention_days', s.location_retention_days,
    'passenger_location_hours', s.passenger_location_hours,
    'otp_ttl_seconds', s.otp_ttl_seconds,
    'otp_max_attempts', s.otp_max_attempts,
    'otp_max_per_hour', s.otp_max_per_hour,
    'session_days', s.session_days
  )
  from public.transport_settings s
  where s.id;
$$;

create or replace function public.transport_get_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.transport_settings_json();
$$;

create or replace function public.transport_resolve_driver(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is not null then
    select d.id into v_driver
    from public.transport_driver_profiles d
    where d.user_id = v_uid;
  end if;

  if v_driver is null and p_token_hash is not null and p_token_hash ~ '^[0-9a-f]{64}$' then
    select s.driver_id into v_driver
    from public.transport_driver_sessions s
    where s.token_hash = p_token_hash
      and s.revoked_at is null
      and s.expires_at > now();

    if v_driver is not null then
      update public.transport_driver_sessions s
         set last_seen_at = now()
       where s.token_hash = p_token_hash;
    end if;
  end if;

  return v_driver;
end;
$$;

create or replace function public.transport_force_driver_offline(p_driver_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.transport_driver_availability
     set is_online = false,
         offline_since = now(),
         updated_at = now()
   where driver_id = p_driver_id
     and is_online;

  update public.transport_driver_locations
     set sharing = false,
         active_trip_id = null,
         updated_at = now()
   where driver_id = p_driver_id
     and (sharing or active_trip_id is not null);

  update public.transport_location_consents
     set granted = false,
         revoked_at = now(),
         updated_at = now()
   where scope = 'driver_availability_sharing'
     and driver_id = p_driver_id
     and granted;
end;
$$;

create or replace function public.transport_expire_stale_availability()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stale integer;
  v_count integer := 0;
begin
  select stale_after_seconds into v_stale
  from public.transport_settings where id;

  with expired as (
    update public.transport_driver_availability a
       set is_online = false,
           offline_since = now(),
           updated_at = now()
     where a.is_online
       and (
         a.last_heartbeat_at is null
         or a.last_heartbeat_at < now() - make_interval(secs => coalesce(v_stale, 90))
       )
    returning a.driver_id
  )
  select count(*) into v_count from expired;

  update public.transport_driver_locations l
     set sharing = false,
         updated_at = now()
   where l.sharing
     and not exists (
       select 1 from public.transport_driver_availability a
       where a.driver_id = l.driver_id and a.is_online
     );

  update public.transport_location_consents c
     set granted = false,
         revoked_at = now(),
         updated_at = now()
   where c.scope = 'driver_availability_sharing'
     and c.granted
     and not exists (
       select 1 from public.transport_driver_availability a
       where a.driver_id = c.driver_id and a.is_online
     );

  return v_count;
end;
$$;

create or replace function public.transport_upsert_driver_location(
  p_driver_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision,
  p_heading double precision,
  p_speed double precision,
  p_recorded_at timestamptz,
  p_sharing boolean,
  p_trip_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.transport_driver_locations (
    driver_id, latitude, longitude, accuracy_m, heading, speed_mps,
    sharing, active_trip_id, recorded_at, updated_at
  ) values (
    p_driver_id, p_lat, p_lng, p_accuracy, p_heading, p_speed,
    p_sharing, p_trip_id, p_recorded_at, now()
  )
  on conflict (driver_id) do update
    set latitude = excluded.latitude,
        longitude = excluded.longitude,
        accuracy_m = excluded.accuracy_m,
        heading = excluded.heading,
        speed_mps = excluded.speed_mps,
        sharing = excluded.sharing,
        active_trip_id = excluded.active_trip_id,
        recorded_at = excluded.recorded_at,
        updated_at = now();

  insert into public.transport_driver_location_history (
    driver_id, trip_id, latitude, longitude, accuracy_m, heading, speed_mps,
    sharing, recorded_at
  ) values (
    p_driver_id, p_trip_id, p_lat, p_lng, p_accuracy, p_heading, p_speed,
    p_sharing, p_recorded_at
  );
end;
$$;

create or replace function public.transport_trip_payload(p_trip_id uuid, p_role text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'status', t.status,
    'category', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'icon', c.icon, 'colour', c.colour),
    'passenger', jsonb_build_object(
      'id', t.passenger_id,
      'name', t.passenger_name,
      'phone', case when p_role in ('driver', 'admin') then t.passenger_phone else null end
    ),
    'driver', case when t.driver_id is null then null else jsonb_build_object(
      'id', d.id,
      'full_name', d.full_name,
      'status', d.status,
      'whatsapp_phone', case when p_role in ('passenger', 'admin') then d.whatsapp_phone else null end,
      'registration_number', v.registration_number,
      'category_id', v.category_id,
      'category_name', vc.name,
      'category_slug', vc.slug,
      'category_icon', vc.icon,
      'category_colour', vc.colour,
      'verification_status', vr.status
    ) end,
    'notes', t.notes,
    'current_stop_sequence', t.current_stop_sequence,
    'total_distance_m', t.total_distance_m,
    'total_duration_s', t.total_duration_s,
    'route_provider', t.route_provider,
    'route_geometry', t.route_geometry,
    'route_legs', t.route_legs,
    'requested_at', t.requested_at,
    'accepted_at', t.accepted_at,
    'en_route_at', t.en_route_at,
    'arrived_at_pickup_at', t.arrived_at_pickup_at,
    'started_at', t.started_at,
    'completed_at', t.completed_at,
    'cancelled_at', t.cancelled_at,
    'cancel_reason', t.cancel_reason,
    'stops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'sequence', s.sequence,
        'stop_type', s.stop_type,
        'name', s.name,
        'description', s.description,
        'latitude', s.latitude,
        'longitude', s.longitude,
        'arrival_status', s.arrival_status,
        'arrival_at', s.arrival_at,
        'completed_at', s.completed_at
      ) order by s.sequence)
      from public.transport_trip_stops s where s.trip_id = t.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_type', e.event_type,
        'actor_role', e.actor_role,
        'details', e.details,
        'created_at', e.created_at
      ) order by e.created_at)
      from public.transport_trip_events e where e.trip_id = t.id
    ), '[]'::jsonb),
    'driver_location', case
      when t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      then (
        select jsonb_build_object(
          'latitude', l.latitude, 'longitude', l.longitude, 'accuracy_m', l.accuracy_m,
          'heading', l.heading, 'speed_mps', l.speed_mps, 'recorded_at', l.recorded_at, 'sharing', l.sharing
        )
        from public.transport_driver_locations l
        where l.driver_id = t.driver_id and l.sharing
      )
      else null
    end,
    'passenger_location', case
      when t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      then (
        select jsonb_build_object(
          'latitude', pl.latitude, 'longitude', pl.longitude, 'accuracy_m', pl.accuracy_m,
          'recorded_at', pl.recorded_at, 'sharing', pl.sharing
        )
        from public.transport_passenger_locations pl
        where pl.trip_id = t.id
          and pl.sharing
          and exists (
            select 1 from public.transport_location_consents lc
            where lc.trip_id = t.id
              and lc.scope = 'passenger_trip_sharing'
              and lc.granted
          )
      )
      else null
    end,
    'passenger_sharing_granted', (
      t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      and exists (
        select 1 from public.transport_location_consents lc
        where lc.trip_id = t.id
          and lc.scope = 'passenger_trip_sharing'
          and lc.granted
      )
    )
  )
  from public.transport_trips t
  join public.transport_vehicle_categories c on c.id = t.category_id
  left join public.transport_driver_profiles d on d.id = t.driver_id
  left join public.transport_vehicles v on v.driver_id = d.id
  left join public.transport_vehicle_categories vc on vc.id = v.category_id
  left join public.transport_driver_verifications vr on vr.driver_id = d.id
  where t.id = p_trip_id;
$$;

-- ---------------------------------------------------------------------------
-- 9. Driver registration, OTP login and driver session
-- ---------------------------------------------------------------------------

create or replace function public.transport_register_driver(
  p_full_name text,
  p_whatsapp_phone text,
  p_residential_address text,
  p_district_id uuid,
  p_category_id uuid,
  p_registration_number text,
  p_vehicle_description text,
  p_vehicle_photo_path text,
  p_face_photo_path text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := btrim(coalesce(p_whatsapp_phone, ''));
  v_address text := btrim(coalesce(p_residential_address, ''));
  v_reg text := upper(regexp_replace(coalesce(p_registration_number, ''), '\s+', '', 'g'));
  v_desc text := nullif(btrim(coalesce(p_vehicle_description, '')), '');
  v_profile_id uuid;
  v_vehicle_id uuid;
  v_verification_id uuid;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'Sign in to register as a driver.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot register as drivers.' using errcode = '42501';
  end if;

  if exists (select 1 from public.transport_driver_profiles d where d.user_id = v_uid) then
    raise exception 'You already have a driver profile.' using errcode = '23505';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;

  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter your WhatsApp number in international format, for example +232 76 123 456.' using errcode = '22023';
  end if;

  if exists (select 1 from public.transport_driver_profiles d where d.whatsapp_phone = v_phone) then
    raise exception 'That WhatsApp number is already registered to another driver.' using errcode = '23505';
  end if;

  if char_length(v_address) < 3 or char_length(v_address) > 240 then
    raise exception 'Enter your residential address.' using errcode = '22023';
  end if;

  if p_district_id is null or not exists (
    select 1 from public.districts d where d.id = p_district_id and d.is_active
  ) then
    raise exception 'Choose your district.' using errcode = '22023';
  end if;

  if p_category_id is null or not exists (
    select 1 from public.transport_vehicle_categories c where c.id = p_category_id and c.is_active
  ) then
    raise exception 'Choose an available vehicle category.' using errcode = '22023';
  end if;

  if char_length(v_reg) < 2 or char_length(v_reg) > 24 or v_reg !~ '^[A-Z0-9][A-Z0-9/-]{1,23}$' then
    raise exception 'Enter a valid vehicle registration number, for example SL 1234.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.transport_vehicles v
    where upper(regexp_replace(v.registration_number, '\s+', '', 'g')) = v_reg
  ) then
    raise exception 'That vehicle registration number is already registered.' using errcode = '23505';
  end if;

  if v_desc is not null and char_length(v_desc) > 300 then
    raise exception 'Keep the vehicle description under 300 characters.' using errcode = '22023';
  end if;

  if p_vehicle_photo_path is null
     or p_vehicle_photo_path !~ '^[0-9a-f-]{36}/vehicle-[a-z0-9-]{1,60}\.(jpg|jpeg|png|webp)$'
     or left(p_vehicle_photo_path, 37) <> v_uid::text || '/' then
    raise exception 'Upload the vehicle photograph from your own account.' using errcode = '22023';
  end if;

  if p_face_photo_path is null
     or p_face_photo_path !~ '^[0-9a-f-]{36}/face-[a-z0-9-]{1,60}\.(jpg|jpeg|png|webp)$'
     or left(p_face_photo_path, 37) <> v_uid::text || '/' then
    raise exception 'Take your face verification photograph from your own account.' using errcode = '22023';
  end if;

  insert into public.transport_driver_profiles (
    user_id, full_name, whatsapp_phone, residential_address, district_id, status
  ) values (
    v_uid, v_name, v_phone, v_address, p_district_id, 'pending'
  )
  returning id into v_profile_id;

  insert into public.transport_vehicles (
    driver_id, category_id, registration_number, description, photo_path
  ) values (
    v_profile_id, p_category_id, v_reg, v_desc, p_vehicle_photo_path
  )
  returning id into v_vehicle_id;

  insert into public.transport_driver_verifications (
    driver_id, face_photo_path, status
  ) values (
    v_profile_id, p_face_photo_path, 'pending'
  )
  returning id into v_verification_id;

  return jsonb_build_object(
    'driver_id', v_profile_id,
    'vehicle_id', v_vehicle_id,
    'verification_id', v_verification_id,
    'status', 'pending'
  );
end;
$$;

comment on function public.transport_register_driver(text, text, text, uuid, uuid, text, text, text, text) is
  'One-time driver registration for a signed-in user. Creates a pending profile, vehicle and face verification atomically.';

create or replace function public.transport_otp_request(
  p_full_name text,
  p_phone text,
  p_code text,
  p_salt text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := btrim(coalesce(p_phone, ''));
  v_name text := lower(btrim(coalesce(p_full_name, '')));
  v_driver public.transport_driver_profiles%rowtype;
  v_settings public.transport_settings%rowtype;
  v_recent integer;
  v_hash text;
  v_id uuid;
  v_expires timestamptz;
begin
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter your registered WhatsApp phone number.' using errcode = '22023';
  end if;

  if p_code is null or p_code !~ '^[0-9]{6}$' then
    raise exception 'Verification code could not be generated.' using errcode = '22023';
  end if;

  if p_salt is null or p_salt !~ '^[0-9a-f]{32,64}$' then
    raise exception 'Verification request is invalid.' using errcode = '22023';
  end if;

  select * into v_settings from public.transport_settings where id;

  select * into v_driver
  from public.transport_driver_profiles d
  where d.whatsapp_phone = v_phone;

  if v_driver.id is null or lower(btrim(v_driver.full_name)) <> v_name then
    raise exception 'No driver account matches that name and WhatsApp number.' using errcode = 'P0002';
  end if;

  if v_driver.status = 'suspended' then
    raise exception 'This driver account is suspended. Contact CTMarket support.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_driver.user_id) then
    raise exception 'This account is suspended. Contact CTMarket support.' using errcode = '42501';
  end if;

  select count(*) into v_recent
  from public.transport_otp_codes c
  where c.driver_id = v_driver.id
    and c.created_at > now() - interval '1 hour';

  if v_recent >= coalesce(v_settings.otp_max_per_hour, 5) then
    raise exception 'Too many verification codes requested. Try again in an hour.' using errcode = '54000';
  end if;

  update public.transport_otp_codes c
     set consumed_at = now()
   where c.driver_id = v_driver.id
     and c.consumed_at is null;

  v_hash := encode(sha256(convert_to(p_salt || ':' || p_code, 'UTF8')), 'hex');
  v_expires := now() + make_interval(secs => coalesce(v_settings.otp_ttl_seconds, 300));

  insert into public.transport_otp_codes (
    driver_id, phone, code_hash, expires_at, max_attempts
  ) values (
    v_driver.id, v_phone, p_salt || ':' || v_hash, v_expires, coalesce(v_settings.otp_max_attempts, 5)
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'expires_at', v_expires, 'challenge_id', v_id);
end;
$$;

create or replace function public.transport_otp_verify(
  p_phone text,
  p_code text,
  p_session_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver public.transport_driver_profiles%rowtype;
  v_otp public.transport_otp_codes%rowtype;
  v_settings public.transport_settings%rowtype;
  v_parts text[];
  v_hash text;
  v_expires timestamptz;
begin
  if p_session_token_hash is null or p_session_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid session request.' using errcode = '22023';
  end if;

  if p_code is null or p_code !~ '^[0-9]{6}$' then
    raise exception 'Enter the 6-digit verification code.' using errcode = '22023';
  end if;

  select * into v_settings from public.transport_settings where id;

  select * into v_driver
  from public.transport_driver_profiles d
  where d.whatsapp_phone = btrim(coalesce(p_phone, ''));

  if v_driver.id is null then
    raise exception 'Invalid or expired verification code.' using errcode = '22023';
  end if;

  if v_driver.status = 'suspended' or public.account_is_suspended(v_driver.user_id) then
    raise exception 'This driver account is suspended. Contact CTMarket support.' using errcode = '42501';
  end if;

  select * into v_otp
  from public.transport_otp_codes c
  where c.driver_id = v_driver.id
    and c.consumed_at is null
  order by c.created_at desc
  limit 1;

  if v_otp.id is null or v_otp.expires_at <= now() then
    raise exception 'Invalid or expired verification code.' using errcode = '22023';
  end if;

  if v_otp.attempts >= v_otp.max_attempts then
    update public.transport_otp_codes set consumed_at = coalesce(consumed_at, now()) where id = v_otp.id;
    return jsonb_build_object(
      'ok', false,
      'error', 'too_many_attempts',
      'message', 'Too many incorrect attempts. Request a new code.'
    );
  end if;

  v_parts := string_to_array(v_otp.code_hash, ':');
  v_hash := encode(sha256(convert_to(v_parts[1] || ':' || p_code, 'UTF8')), 'hex');

  -- Failed attempts must be persisted, so a wrong code returns a structured
  -- failure instead of raising (an exception would roll the counter back).
  if v_parts[2] is null or v_hash <> v_parts[2] then
    update public.transport_otp_codes
       set attempts = attempts + 1,
           consumed_at = case when attempts + 1 >= max_attempts then now() else consumed_at end
     where id = v_otp.id;
    return jsonb_build_object(
      'ok', false,
      'error', 'invalid_code',
      'message', 'Invalid or expired verification code.',
      'attempts_remaining', greatest(0, v_otp.max_attempts - (v_otp.attempts + 1))
    );
  end if;

  update public.transport_otp_codes set consumed_at = now() where id = v_otp.id;

  v_expires := now() + make_interval(days => coalesce(v_settings.session_days, 30));

  insert into public.transport_driver_sessions (driver_id, token_hash, expires_at)
  values (v_driver.id, p_session_token_hash, v_expires);

  return jsonb_build_object(
    'ok', true,
    'driver_id', v_driver.id,
    'full_name', v_driver.full_name,
    'status', v_driver.status,
    'expires_at', v_expires
  );
end;
$$;

create or replace function public.transport_driver_session_logout(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.transport_driver_sessions
     set revoked_at = now()
   where token_hash = p_token_hash
     and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Driver dashboard, availability and location publishing
-- ---------------------------------------------------------------------------

create or replace function public.transport_driver_dashboard(p_token_hash text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver_id uuid;
  v_result jsonb;
begin
  v_driver_id := public.transport_resolve_driver(p_token_hash);

  if v_driver_id is null then
    return jsonb_build_object('authenticated', false, 'server_time', now());
  end if;

  perform public.transport_expire_stale_availability();

  select jsonb_build_object(
    'authenticated', true,
    'server_time', now(),
    'driver', jsonb_build_object(
      'id', d.id,
      'full_name', d.full_name,
      'whatsapp_phone', d.whatsapp_phone,
      'residential_address', d.residential_address,
      'district_id', d.district_id,
      'district_name', dist.name,
      'status', d.status,
      'status_note', d.status_note,
      'verified_at', d.verified_at,
      'created_at', d.created_at
    ),
    'vehicle', (
      select jsonb_build_object(
        'id', v.id,
        'registration_number', v.registration_number,
        'description', v.description,
        'category_id', v.category_id,
        'category_slug', c.slug,
        'category_name', c.name,
        'category_icon', c.icon,
        'category_colour', c.colour,
        'photo_path', v.photo_path
      )
      from public.transport_vehicles v
      join public.transport_vehicle_categories c on c.id = v.category_id
      where v.driver_id = d.id
    ),
    'verification', (
      select jsonb_build_object(
        'status', vr.status,
        'review_note', vr.review_note,
        'reviewed_at', vr.reviewed_at,
        'created_at', vr.created_at
      )
      from public.transport_driver_verifications vr
      where vr.driver_id = d.id
    ),
    'availability', coalesce((
      select jsonb_build_object(
        'is_online', a.is_online,
        'online_since', a.online_since,
        'offline_since', a.offline_since,
        'last_heartbeat_at', a.last_heartbeat_at,
        'last_location_at', a.last_location_at
      )
      from public.transport_driver_availability a
      where a.driver_id = d.id
    ), '{}'::jsonb),
    'location', (
      select jsonb_build_object(
        'latitude', l.latitude,
        'longitude', l.longitude,
        'accuracy_m', l.accuracy_m,
        'heading', l.heading,
        'speed_mps', l.speed_mps,
        'sharing', l.sharing,
        'recorded_at', l.recorded_at,
        'active_trip_id', l.active_trip_id
      )
      from public.transport_driver_locations l
      where l.driver_id = d.id
    ),
    'today', jsonb_build_object(
      'completed_trips', (
        select count(*) from public.transport_trips t
        where t.driver_id = d.id and t.status = 'TRIP_COMPLETED'
          and t.completed_at >= date_trunc('day', now())
      ),
      'cancelled_trips', (
        select count(*) from public.transport_trips t
        where t.driver_id = d.id and t.status = 'CANCELLED'
          and t.cancelled_at >= date_trunc('day', now())
      ),
      'accepted_trips', (
        select count(*) from public.transport_trips t
        where t.driver_id = d.id and t.accepted_at >= date_trunc('day', now())
      ),
      'active_trips', (
        select count(*) from public.transport_trips t
        where t.driver_id = d.id
          and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      )
    ),
    'open_requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'status', t.status,
        'passenger_name', t.passenger_name,
        'notes', t.notes,
        'category_id', t.category_id,
        'requested_at', t.requested_at,
        'total_distance_m', t.total_distance_m,
        'total_duration_s', t.total_duration_s,
        'pickup', (
          select jsonb_build_object('name', s.name, 'latitude', s.latitude, 'longitude', s.longitude)
          from public.transport_trip_stops s where s.trip_id = t.id and s.sequence = 0
        ),
        'destination', (
          select jsonb_build_object('name', s.name, 'latitude', s.latitude, 'longitude', s.longitude)
          from public.transport_trip_stops s where s.trip_id = t.id and s.stop_type = 'destination' limit 1
        ),
        'stop_count', (select count(*) from public.transport_trip_stops s where s.trip_id = t.id)
      ) order by t.requested_at desc)
      from public.transport_trips t
      where t.status = 'REQUESTED'
        and (t.driver_id is null or t.driver_id = d.id)
        and t.category_id = (select v2.category_id from public.transport_vehicles v2 where v2.driver_id = d.id)
        and d.status = 'verified'
    ), '[]'::jsonb),
    'active_trip', (
      select public.transport_trip_payload(t.id, 'driver')
      from public.transport_trips t
      where t.driver_id = d.id
        and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      order by t.accepted_at desc
      limit 1
    ),
    'recent_trips', coalesce((
      select jsonb_agg(x) from (
        select jsonb_build_object(
          'id', t.id,
          'status', t.status,
          'requested_at', t.requested_at,
          'completed_at', t.completed_at,
          'cancelled_at', t.cancelled_at,
          'passenger_name', t.passenger_name,
          'pickup_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.sequence = 0),
          'destination_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.stop_type = 'destination' limit 1)
        ) as x
        from public.transport_trips t
        where t.driver_id = d.id
          and t.status in ('TRIP_COMPLETED', 'CANCELLED')
        order by coalesce(t.completed_at, t.cancelled_at) desc
        limit 10
      ) recent
    ), '[]'::jsonb),
    'settings', public.transport_settings_json()
  )
  into v_result
  from public.transport_driver_profiles d
  join public.districts dist on dist.id = d.district_id
  where d.id = v_driver_id;

  return v_result;
end;
$$;

create or replace function public.transport_driver_go_online(
  p_token_hash text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision default null,
  p_heading double precision default null,
  p_speed double precision default null,
  p_recorded_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid := public.transport_resolve_driver(p_token_hash);
  v_profile public.transport_driver_profiles%rowtype;
  v_recorded timestamptz := coalesce(p_recorded_at, now());
  v_since timestamptz;
begin
  if v_driver is null then
    raise exception 'Sign in to your driver account first.' using errcode = '42501';
  end if;

  select * into v_profile from public.transport_driver_profiles where id = v_driver;

  if v_profile.status <> 'verified' then
    raise exception 'Your driver account is not verified yet.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_profile.user_id) then
    raise exception 'This account is suspended.' using errcode = '42501';
  end if;

  if p_lat is null or p_lng is null
     or p_lat <> p_lat or p_lng <> p_lng
     or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Current GPS location is invalid.' using errcode = '22023';
  end if;

  if v_recorded > now() + interval '2 minutes' then
    raise exception 'The GPS reading has a future timestamp.' using errcode = '22023';
  end if;

  if v_recorded < now() - interval '5 minutes' then
    raise exception 'The GPS reading is too old. Retry location detection.' using errcode = '22023';
  end if;

  if p_accuracy is not null and (p_accuracy <> p_accuracy or p_accuracy < 0 or p_accuracy > 100000) then
    raise exception 'GPS accuracy value is invalid.' using errcode = '22023';
  end if;

  if p_heading is not null and (p_heading <> p_heading or p_heading < 0 or p_heading > 360) then
    raise exception 'GPS heading value is invalid.' using errcode = '22023';
  end if;

  if p_speed is not null and (p_speed <> p_speed or p_speed < 0 or p_speed > 150) then
    raise exception 'GPS speed value is invalid.' using errcode = '22023';
  end if;

  perform public.transport_expire_stale_availability();

  insert into public.transport_driver_availability (
    driver_id, is_online, online_since, last_heartbeat_at, last_location_at, updated_at
  ) values (
    v_driver, true, now(), now(), v_recorded, now()
  )
  on conflict (driver_id) do update
    set is_online = true,
        online_since = case
          when public.transport_driver_availability.is_online
          then public.transport_driver_availability.online_since
          else now()
        end,
        last_heartbeat_at = now(),
        last_location_at = v_recorded,
        updated_at = now();

  perform public.transport_upsert_driver_location(
    v_driver, p_lat, p_lng, p_accuracy, p_heading, p_speed, v_recorded, true, null
  );

  insert into public.transport_location_consents (
    scope, driver_id, granted, granted_at, revoked_at, updated_at
  ) values (
    'driver_availability_sharing', v_driver, true, now(), null, now()
  )
  on conflict (driver_id) where scope = 'driver_availability_sharing'
  do update
    set granted = true,
        granted_at = now(),
        revoked_at = null,
        updated_at = now();

  select online_since into v_since
  from public.transport_driver_availability where driver_id = v_driver;

  return jsonb_build_object(
    'ok', true,
    'is_online', true,
    'online_since', v_since,
    'recorded_at', v_recorded,
    'server_time', now()
  );
end;
$$;

create or replace function public.transport_driver_go_offline(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid := public.transport_resolve_driver(p_token_hash);
  v_active_trip uuid;
begin
  if v_driver is null then
    raise exception 'Sign in to your driver account first.' using errcode = '42501';
  end if;

  select t.id into v_active_trip
  from public.transport_trips t
  where t.driver_id = v_driver
    and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
  limit 1;

  if v_active_trip is not null then
    raise exception 'Complete or cancel your active trip before going offline.' using errcode = '55000';
  end if;

  update public.transport_driver_availability
     set is_online = false,
         offline_since = now(),
         updated_at = now()
   where driver_id = v_driver;

  update public.transport_driver_locations
     set sharing = false,
         updated_at = now()
   where driver_id = v_driver
     and sharing;

  update public.transport_location_consents
     set granted = false,
         revoked_at = now(),
         updated_at = now()
   where scope = 'driver_availability_sharing'
     and driver_id = v_driver
     and granted;

  return jsonb_build_object('ok', true, 'is_online', false);
end;
$$;

create or replace function public.transport_driver_publish_location(
  p_token_hash text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision default null,
  p_heading double precision default null,
  p_speed double precision default null,
  p_recorded_at timestamptz default null,
  p_sharing boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid := public.transport_resolve_driver(p_token_hash);
  v_profile public.transport_driver_profiles%rowtype;
  v_avail public.transport_driver_availability%rowtype;
  v_location public.transport_driver_locations%rowtype;
  v_trip uuid;
  v_recorded timestamptz := coalesce(p_recorded_at, now());
  v_sharing boolean := coalesce(p_sharing, true);
begin
  if v_driver is null then
    raise exception 'Sign in to your driver account first.' using errcode = '42501';
  end if;

  select * into v_profile from public.transport_driver_profiles where id = v_driver;

  if v_profile.status <> 'verified' then
    raise exception 'Your driver account is not verified.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_profile.user_id) then
    perform public.transport_force_driver_offline(v_driver);
    raise exception 'This account is suspended.' using errcode = '42501';
  end if;

  select * into v_avail from public.transport_driver_availability where driver_id = v_driver;

  if v_avail.driver_id is null or not v_avail.is_online then
    raise exception 'Go online before sharing your location.' using errcode = '42501';
  end if;

  if p_lat is null or p_lng is null
     or p_lat <> p_lat or p_lng <> p_lng
     or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'GPS location is invalid.' using errcode = '22023';
  end if;

  if v_recorded > now() + interval '2 minutes' then
    raise exception 'The GPS reading has a future timestamp.' using errcode = '22023';
  end if;

  if v_recorded < now() - interval '2 minutes' then
    raise exception 'The GPS reading is stale and was rejected.' using errcode = '22023';
  end if;

  if p_accuracy is not null and (p_accuracy <> p_accuracy or p_accuracy < 0 or p_accuracy > 100000) then
    raise exception 'GPS accuracy value is invalid.' using errcode = '22023';
  end if;

  if p_heading is not null and (p_heading <> p_heading or p_heading < 0 or p_heading > 360) then
    raise exception 'GPS heading value is invalid.' using errcode = '22023';
  end if;

  if p_speed is not null and (p_speed <> p_speed or p_speed < 0 or p_speed > 150) then
    raise exception 'GPS speed value is invalid.' using errcode = '22023';
  end if;

  select * into v_location from public.transport_driver_locations where driver_id = v_driver;

  if v_location.driver_id is not null and v_location.updated_at > now() - interval '2 seconds' then
    raise exception 'Location updates are arriving too quickly. Please slow down.' using errcode = '54000';
  end if;

  select t.id into v_trip
  from public.transport_trips t
  where t.driver_id = v_driver
    and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
  order by t.accepted_at desc
  limit 1;

  perform public.transport_upsert_driver_location(
    v_driver, p_lat, p_lng, p_accuracy, p_heading, p_speed, v_recorded, v_sharing, v_trip
  );

  update public.transport_driver_availability
     set last_heartbeat_at = now(),
         last_location_at = case when v_sharing then v_recorded else last_location_at end,
         updated_at = now()
   where driver_id = v_driver;

  return jsonb_build_object(
    'ok', true,
    'recorded_at', v_recorded,
    'sharing', v_sharing,
    'active_trip_id', v_trip,
    'server_time', now()
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. Driver discovery and gated contact
-- ---------------------------------------------------------------------------

create or replace function public.transport_find_nearby_drivers(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_m double precision default null,
  p_category_slugs text[] default null,
  p_district_id uuid default null,
  p_limit integer default 50
)
returns table (
  driver_id uuid,
  display_name text,
  category_id uuid,
  category_slug text,
  category_name text,
  category_icon text,
  category_colour text,
  registration_number text,
  vehicle_description text,
  district_id uuid,
  district_name text,
  verification_status text,
  latitude double precision,
  longitude double precision,
  distance_m double precision,
  last_location_at timestamptz,
  location_age_seconds integer,
  is_live boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.transport_settings%rowtype;
  v_radius double precision;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_has_point boolean := p_lat is not null and p_lng is not null
    and p_lat = p_lat and p_lng = p_lng
    and p_lat between -90 and 90 and p_lng between -180 and 180;
begin
  if p_district_id is null and not v_has_point then
    raise exception 'Provide a location or choose a district to search.' using errcode = '22023';
  end if;

  select * into v_settings from public.transport_settings where id;
  v_radius := least(greatest(coalesce(p_radius_m, v_settings.default_radius_m), 200), v_settings.max_radius_m);

  perform public.transport_expire_stale_availability();

  return query
  select
    d.id,
    d.full_name,
    c.id,
    c.slug,
    c.name,
    c.icon,
    c.colour,
    v.registration_number,
    v.description,
    d.district_id,
    dist.name,
    vr.status,
    l.latitude,
    l.longitude,
    dd.dist,
    l.recorded_at,
    greatest(0, floor(extract(epoch from (now() - l.recorded_at))))::integer,
    (l.recorded_at >= now() - make_interval(secs => v_settings.location_stale_seconds))
  from public.transport_driver_profiles d
  join public.transport_vehicles v on v.driver_id = d.id
  join public.transport_vehicle_categories c on c.id = v.category_id and c.is_active
  join public.transport_driver_verifications vr on vr.driver_id = d.id and vr.status = 'approved'
  join public.districts dist on dist.id = d.district_id
  join public.transport_driver_availability a on a.driver_id = d.id and a.is_online
  join public.transport_driver_locations l on l.driver_id = d.id and l.sharing
  cross join lateral (
    select case
      when v_has_point then 2 * 6371000 * asin(least(1.0, sqrt(
        power(sin(radians(l.latitude - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(l.latitude))
          * power(sin(radians(l.longitude - p_lng) / 2), 2)
      )))
      else null
    end as dist
  ) dd
  where d.status = 'verified'
    and not public.account_is_suspended(d.user_id)
    and a.last_heartbeat_at is not null
    and a.last_heartbeat_at >= now() - make_interval(secs => v_settings.stale_after_seconds)
    and l.recorded_at >= now() - make_interval(secs => v_settings.location_stale_seconds)
    and (p_category_slugs is null or cardinality(p_category_slugs) = 0 or c.slug = any(p_category_slugs))
    and (p_district_id is null or d.district_id = p_district_id)
    and (not v_has_point or dd.dist <= v_radius)
  order by dd.dist asc nulls last, l.recorded_at desc
  limit v_limit;
end;
$$;

comment on function public.transport_find_nearby_drivers(double precision, double precision, double precision, text[], uuid, integer) is
  'Returns only verified, approved, non-suspended drivers who are online with a fresh shared location. Never returns phone numbers. Replaced with a PostGIS ST_DWithin version when PostGIS is installed.';

create or replace function public.transport_driver_contact(p_driver_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.transport_driver_profiles%rowtype;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'Sign in to see driver contact details.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot contact drivers.' using errcode = '42501';
  end if;

  select * into v_driver
  from public.transport_driver_profiles d
  where d.id = p_driver_id;

  if v_driver.id is null
     or v_driver.status <> 'verified'
     or public.account_is_suspended(v_driver.user_id)
     or not exists (
       select 1 from public.transport_driver_verifications vr
       where vr.driver_id = p_driver_id and vr.status = 'approved'
     ) then
    raise exception 'This driver is not available.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'driver_id', v_driver.id,
    'full_name', v_driver.full_name,
    'whatsapp_phone', v_driver.whatsapp_phone
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Trips: request, accept, transitions, cancel, detail
-- ---------------------------------------------------------------------------

create or replace function public.transport_create_trip(
  p_category_id uuid,
  p_passenger_name text,
  p_passenger_phone text,
  p_notes text,
  p_stops jsonb,
  p_route jsonb,
  p_driver_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_settings public.transport_settings%rowtype;
  v_name text := btrim(coalesce(p_passenger_name, ''));
  v_phone text := btrim(coalesce(p_passenger_phone, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_count integer;
  v_index integer;
  v_stop jsonb;
  v_trip_id uuid;
  v_total_distance double precision;
  v_total_duration double precision;
  v_provider text;
  v_geometry jsonb;
  v_legs jsonb;
  v_leg jsonb;
  v_coord jsonb;
  v_lat double precision;
  v_lng double precision;
  v_stop_name text;
  v_stop_desc text;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'Sign in to request a trip.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot request trips.' using errcode = '42501';
  end if;

  select * into v_settings from public.transport_settings where id;

  if p_category_id is null or not exists (
    select 1 from public.transport_vehicle_categories c
    where c.id = p_category_id and c.is_active
  ) then
    raise exception 'Choose an available vehicle category.' using errcode = '22023';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Enter the passenger name.' using errcode = '22023';
  end if;

  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a WhatsApp phone number in international format for the driver to reach you.' using errcode = '22023';
  end if;

  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Keep notes under 500 characters.' using errcode = '22023';
  end if;

  if p_driver_id is not null and not exists (
    select 1
    from public.transport_driver_profiles d
    join public.transport_vehicles v on v.driver_id = d.id
    join public.transport_driver_verifications vr on vr.driver_id = d.id
    where d.id = p_driver_id
      and d.status = 'verified'
      and vr.status = 'approved'
      and not public.account_is_suspended(d.user_id)
      and v.category_id = p_category_id
  ) then
    raise exception 'The selected driver is not available for this vehicle category.' using errcode = '22023';
  end if;

  if p_stops is null or jsonb_typeof(p_stops) <> 'array' then
    raise exception 'Add a pickup point and a destination.' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_stops);

  if v_count < 2 then
    raise exception 'Add a pickup point and a destination.' using errcode = '22023';
  end if;

  if v_count > 2 + coalesce(v_settings.max_intermediate_stops, 8) then
    raise exception 'Too many stops. You can add up to % intermediate stops.', v_settings.max_intermediate_stops
      using errcode = '22023';
  end if;

  if p_route is null or jsonb_typeof(p_route) <> 'object' then
    raise exception 'Calculate the road route before requesting the trip.' using errcode = '22023';
  end if;

  v_provider := nullif(btrim(coalesce(p_route ->> 'provider', '')), '');
  v_geometry := p_route -> 'geometry';
  v_legs := p_route -> 'legs';

  if v_provider is null or char_length(v_provider) > 40 then
    raise exception 'The road route is missing its routing provider. Recalculate the route.' using errcode = '22023';
  end if;

  begin
    v_total_distance := (p_route ->> 'distance_m')::double precision;
    v_total_duration := (p_route ->> 'duration_s')::double precision;
  exception when others then
    raise exception 'The road route distance or duration is invalid. Recalculate the route.' using errcode = '22023';
  end;

  if v_total_distance is null or v_total_distance <= 0
     or v_total_distance = 'NaN'::double precision or v_total_distance = 'Infinity'::double precision then
    raise exception 'The road route distance is invalid. Recalculate the route.' using errcode = '22023';
  end if;

  if v_total_duration is null or v_total_duration <= 0
     or v_total_duration = 'NaN'::double precision or v_total_duration = 'Infinity'::double precision then
    raise exception 'The road route duration is invalid. Recalculate the route.' using errcode = '22023';
  end if;

  if v_geometry is null
     or jsonb_typeof(v_geometry) <> 'object'
     or coalesce(v_geometry ->> 'type', '') <> 'LineString'
     or jsonb_typeof(v_geometry -> 'coordinates') <> 'array'
     or jsonb_array_length(v_geometry -> 'coordinates') < 2 then
    raise exception 'The road route has no drivable path. Recalculate the route.' using errcode = '22023';
  end if;

  for v_coord in select jsonb_array_elements(v_geometry -> 'coordinates') loop
    if jsonb_typeof(v_coord) <> 'array' or jsonb_array_length(v_coord) < 2 then
      raise exception 'The road route path is invalid. Recalculate the route.' using errcode = '22023';
    end if;
    begin
      v_lng := (v_coord ->> 0)::double precision;
      v_lat := (v_coord ->> 1)::double precision;
    exception when others then
      raise exception 'The road route path is invalid. Recalculate the route.' using errcode = '22023';
    end;
    if v_lat is null or v_lng is null
       or v_lat <> v_lat or v_lng <> v_lng
       or v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180 then
      raise exception 'The road route path is invalid. Recalculate the route.' using errcode = '22023';
    end if;
  end loop;

  if v_legs is null or jsonb_typeof(v_legs) <> 'array' or jsonb_array_length(v_legs) <> v_count - 1 then
    raise exception 'The road route legs do not match the stops. Recalculate the route.' using errcode = '22023';
  end if;

  for v_leg in select jsonb_array_elements(v_legs) loop
    if jsonb_typeof(v_leg) <> 'object'
       or jsonb_typeof(v_leg -> 'distance_m') is null
       or jsonb_typeof(v_leg -> 'duration_s') is null then
      raise exception 'The road route legs are invalid. Recalculate the route.' using errcode = '22023';
    end if;
    begin
      v_lat := (v_leg ->> 'distance_m')::double precision;
      v_lng := (v_leg ->> 'duration_s')::double precision;
    exception when others then
      raise exception 'The road route legs are invalid. Recalculate the route.' using errcode = '22023';
    end;
    if v_lat is null or v_lng is null or v_lat < 0 or v_lng < 0
       or v_lat = 'NaN'::double precision or v_lng = 'NaN'::double precision
       or v_lat = 'Infinity'::double precision or v_lng = 'Infinity'::double precision then
      raise exception 'The road route legs are invalid. Recalculate the route.' using errcode = '22023';
    end if;
  end loop;

  insert into public.transport_trips (
    passenger_id, driver_id, category_id, status, passenger_name, passenger_phone, notes,
    total_distance_m, total_duration_s, route_provider, route_geometry, route_legs, route_calculated_at
  ) values (
    v_uid, p_driver_id, p_category_id, 'REQUESTED', v_name, v_phone, v_notes,
    v_total_distance, v_total_duration, v_provider, v_geometry, v_legs, now()
  )
  returning id into v_trip_id;

  for v_index in 0 .. v_count - 1 loop
    v_stop := p_stops -> v_index;

    if jsonb_typeof(v_stop) <> 'object' then
      raise exception 'Stop % is invalid.', v_index + 1 using errcode = '22023';
    end if;

    v_stop_name := btrim(coalesce(v_stop ->> 'name', ''));
    v_stop_desc := nullif(btrim(coalesce(v_stop ->> 'description', '')), '');

    begin
      v_lat := (v_stop ->> 'latitude')::double precision;
      v_lng := (v_stop ->> 'longitude')::double precision;
    exception when others then
      raise exception 'Stop % has an invalid location.', v_index + 1 using errcode = '22023';
    end;

    if v_lat is null or v_lng is null
       or v_lat <> v_lat or v_lng <> v_lng
       or v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180 then
      raise exception 'Stop % has an invalid location.', v_index + 1 using errcode = '22023';
    end if;

    if char_length(v_stop_name) < 1 or char_length(v_stop_name) > 160 then
      raise exception 'Stop % needs a name.', v_index + 1 using errcode = '22023';
    end if;

    if v_stop_desc is not null and char_length(v_stop_desc) > 300 then
      raise exception 'Keep stop descriptions under 300 characters.' using errcode = '22023';
    end if;

    insert into public.transport_trip_stops (
      trip_id, sequence, stop_type, name, description, latitude, longitude
    ) values (
      v_trip_id,
      v_index,
      case
        when v_index = 0 then 'pickup'
        when v_index = v_count - 1 then 'destination'
        else 'intermediate'
      end,
      v_stop_name,
      v_stop_desc,
      v_lat,
      v_lng
    );
  end loop;

  insert into public.transport_trip_events (trip_id, actor_id, actor_role, event_type, details)
  values (
    v_trip_id, v_uid, 'passenger', 'TRIP_REQUESTED',
    jsonb_build_object('category_id', p_category_id, 'stop_count', v_count, 'preferred_driver_id', p_driver_id)
  );

  return jsonb_build_object('trip_id', v_trip_id, 'status', 'REQUESTED');
end;
$$;

create or replace function public.transport_driver_accept_trip(
  p_token_hash text,
  p_trip_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid := public.transport_resolve_driver(p_token_hash);
  v_profile public.transport_driver_profiles%rowtype;
  v_vehicle public.transport_vehicles%rowtype;
  v_trip public.transport_trips%rowtype;
  v_updated integer;
begin
  if v_driver is null then
    raise exception 'Sign in to your driver account first.' using errcode = '42501';
  end if;

  select * into v_profile from public.transport_driver_profiles where id = v_driver;

  if v_profile.status <> 'verified' then
    raise exception 'Only verified drivers can accept trips.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_profile.user_id) then
    raise exception 'This account is suspended.' using errcode = '42501';
  end if;

  perform public.transport_expire_stale_availability();

  if not exists (
    select 1 from public.transport_driver_availability a
    where a.driver_id = v_driver and a.is_online
  ) then
    raise exception 'Go online before accepting a trip.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.transport_trips t
    where t.driver_id = v_driver
      and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
  ) then
    raise exception 'Complete your current trip first.' using errcode = '55000';
  end if;

  select * into v_vehicle from public.transport_vehicles where driver_id = v_driver;
  select * into v_trip from public.transport_trips where id = p_trip_id;

  if v_trip.id is null then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  if v_trip.status <> 'REQUESTED' then
    raise exception 'This trip is no longer available.' using errcode = '55000';
  end if;

  if v_trip.driver_id is not null and v_trip.driver_id <> v_driver then
    raise exception 'This trip was requested from another driver.' using errcode = '42501';
  end if;

  if v_trip.category_id <> v_vehicle.category_id then
    raise exception 'This trip is for a different vehicle category.' using errcode = '42501';
  end if;

  if v_trip.passenger_id = v_profile.user_id then
    raise exception 'You cannot accept your own trip.' using errcode = '42501';
  end if;

  update public.transport_trips
     set driver_id = v_driver,
         status = 'ACCEPTED',
         accepted_at = now(),
         updated_at = now()
   where id = p_trip_id
     and status = 'REQUESTED'
     and (driver_id is null or driver_id = v_driver);

  get diagnostics v_updated = row_count;

  if v_updated <> 1 then
    raise exception 'This trip is no longer available.' using errcode = '55000';
  end if;

  update public.transport_driver_locations
     set active_trip_id = p_trip_id,
         updated_at = now()
   where driver_id = v_driver;

  insert into public.transport_trip_events (trip_id, actor_id, actor_role, event_type, details)
  values (
    p_trip_id, v_profile.user_id, 'driver', 'TRIP_ACCEPTED',
    jsonb_build_object('driver_id', v_driver)
  );

  return public.transport_trip_payload(p_trip_id, 'driver');
end;
$$;

create or replace function public.transport_driver_trip_action(
  p_token_hash text,
  p_trip_id uuid,
  p_action text,
  p_stop_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver uuid := public.transport_resolve_driver(p_token_hash);
  v_profile public.transport_driver_profiles%rowtype;
  v_trip public.transport_trips%rowtype;
  v_stop public.transport_trip_stops%rowtype;
  v_event text;
  v_stop_id uuid;
  v_stop_sequence integer;
begin
  if v_driver is null then
    raise exception 'Sign in to your driver account first.' using errcode = '42501';
  end if;

  select * into v_profile from public.transport_driver_profiles where id = v_driver;

  if v_profile.status <> 'verified' then
    raise exception 'Only verified drivers can manage trips.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_profile.user_id) then
    raise exception 'This account is suspended.' using errcode = '42501';
  end if;

  select * into v_trip from public.transport_trips where id = p_trip_id for update;

  if v_trip.id is null then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  if v_trip.driver_id is distinct from v_driver then
    raise exception 'This trip is assigned to another driver.' using errcode = '42501';
  end if;

  if p_action = 'en_route' then
    if v_trip.status <> 'ACCEPTED' then
      raise exception 'The trip cannot start driving from status %.', v_trip.status using errcode = '55000';
    end if;
    update public.transport_trips
       set status = 'DRIVER_EN_ROUTE', en_route_at = now(), updated_at = now()
     where id = p_trip_id;
    v_event := 'DRIVER_EN_ROUTE';

  elsif p_action = 'arrived_pickup' then
    if v_trip.status <> 'DRIVER_EN_ROUTE' then
      raise exception 'The trip cannot be marked arrived at pickup from status %.', v_trip.status using errcode = '55000';
    end if;
    update public.transport_trip_stops
       set arrival_status = 'arrived', arrival_at = now()
     where trip_id = p_trip_id and sequence = 0 and arrival_status = 'pending';
    if not found then
      raise exception 'The pickup stop has already been confirmed.' using errcode = '55000';
    end if;
    update public.transport_trips
       set status = 'ARRIVED_AT_PICKUP', arrived_at_pickup_at = now(), updated_at = now()
     where id = p_trip_id;
    v_stop_id := (select s.id from public.transport_trip_stops s where s.trip_id = p_trip_id and s.sequence = 0);
    v_stop_sequence := 0;
    v_event := 'ARRIVED_AT_PICKUP';

  elsif p_action = 'start_trip' then
    if v_trip.status <> 'ARRIVED_AT_PICKUP' then
      raise exception 'The trip cannot start from status %.', v_trip.status using errcode = '55000';
    end if;
    update public.transport_trip_stops
       set arrival_status = 'completed', completed_at = now()
     where trip_id = p_trip_id and sequence = 0;
    update public.transport_trips
       set status = 'TRIP_STARTED', started_at = now(), current_stop_sequence = 1, updated_at = now()
     where id = p_trip_id;
    v_stop_id := (select s.id from public.transport_trip_stops s where s.trip_id = p_trip_id and s.sequence = 0);
    v_stop_sequence := 0;
    v_event := 'TRIP_STARTED';

  elsif p_action = 'arrive_stop' then
    if v_trip.status <> 'TRIP_STARTED' then
      raise exception 'A stop cannot be reached from status %.', v_trip.status using errcode = '55000';
    end if;
    select * into v_stop
    from public.transport_trip_stops s
    where s.trip_id = p_trip_id and s.sequence = v_trip.current_stop_sequence;
    if v_stop.id is null then
      raise exception 'There is no remaining stop on this trip.' using errcode = '55000';
    end if;
    if p_stop_id is not null and p_stop_id <> v_stop.id then
      raise exception 'That is not the next stop on this trip.' using errcode = '22023';
    end if;
    if v_stop.arrival_status <> 'pending' then
      raise exception 'This stop has already been reached.' using errcode = '55000';
    end if;
    update public.transport_trip_stops
       set arrival_status = 'arrived', arrival_at = now()
     where id = v_stop.id;
    update public.transport_trips
       set status = 'STOP_REACHED', updated_at = now()
     where id = p_trip_id;
    v_stop_id := v_stop.id;
    v_stop_sequence := v_stop.sequence;
    v_event := 'STOP_REACHED';

  elsif p_action = 'complete_stop' then
    if v_trip.status <> 'STOP_REACHED' then
      raise exception 'A stop cannot be completed from status %.', v_trip.status using errcode = '55000';
    end if;
    select * into v_stop
    from public.transport_trip_stops s
    where s.trip_id = p_trip_id and s.sequence = v_trip.current_stop_sequence;
    if v_stop.id is null or v_stop.arrival_status <> 'arrived' then
      raise exception 'Confirm arrival at the stop first.' using errcode = '55000';
    end if;
    if p_stop_id is not null and p_stop_id <> v_stop.id then
      raise exception 'That is not the current stop on this trip.' using errcode = '22023';
    end if;
    if v_stop.stop_type = 'destination' then
      raise exception 'Use Complete trip to finish at the final destination.' using errcode = '55000';
    end if;
    update public.transport_trip_stops
       set arrival_status = 'completed', completed_at = now()
     where id = v_stop.id;
    update public.transport_trips
       set status = 'TRIP_STARTED',
           current_stop_sequence = v_trip.current_stop_sequence + 1,
           updated_at = now()
     where id = p_trip_id;
    v_stop_id := v_stop.id;
    v_stop_sequence := v_stop.sequence;
    v_event := 'STOP_COMPLETED';

  elsif p_action = 'complete_trip' then
    if v_trip.status <> 'STOP_REACHED' then
      raise exception 'The trip cannot be completed from status %.', v_trip.status using errcode = '55000';
    end if;
    select * into v_stop
    from public.transport_trip_stops s
    where s.trip_id = p_trip_id and s.sequence = v_trip.current_stop_sequence;
    if v_stop.id is null
       or v_stop.arrival_status <> 'arrived'
       or v_stop.stop_type <> 'destination' then
      raise exception 'Confirm arrival at the final destination first.' using errcode = '55000';
    end if;
    update public.transport_trip_stops
       set arrival_status = 'completed', completed_at = now()
     where id = v_stop.id;
    update public.transport_trips
       set status = 'TRIP_COMPLETED', completed_at = now(), updated_at = now()
     where id = p_trip_id;
    update public.transport_passenger_locations
       set sharing = false, updated_at = now()
     where trip_id = p_trip_id;
    update public.transport_location_consents
       set granted = false, revoked_at = now(), updated_at = now()
     where trip_id = p_trip_id and scope = 'passenger_trip_sharing' and granted;
    update public.transport_driver_locations
       set active_trip_id = null, updated_at = now()
     where driver_id = v_driver and active_trip_id = p_trip_id;
    v_stop_id := v_stop.id;
    v_stop_sequence := v_stop.sequence;
    v_event := 'TRIP_COMPLETED';

  else
    raise exception 'Unknown trip action.' using errcode = '22023';
  end if;

  insert into public.transport_trip_events (trip_id, actor_id, actor_role, event_type, details)
  values (
    p_trip_id, v_profile.user_id, 'driver', v_event,
    jsonb_build_object('action', p_action, 'stop_id', v_stop_id, 'stop_sequence', v_stop_sequence)
  );

  if v_event not in ('TRIP_COMPLETED') then
    update public.transport_driver_locations
       set active_trip_id = p_trip_id, updated_at = now()
     where driver_id = v_driver;
  end if;

  return public.transport_trip_payload(p_trip_id, 'driver');
end;
$$;

create or replace function public.transport_cancel_trip(
  p_trip_id uuid,
  p_reason text default null,
  p_token_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.transport_trips%rowtype;
  v_driver uuid;
  v_actor uuid;
  v_role text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_trip from public.transport_trips where id = p_trip_id for update;

  if v_trip.id is null then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  v_driver := public.transport_resolve_driver(p_token_hash);

  if v_uid is not null and v_uid = v_trip.passenger_id then
    v_actor := v_uid;
    v_role := 'passenger';
  elsif v_driver is not null and v_driver = v_trip.driver_id then
    select d.user_id into v_actor from public.transport_driver_profiles d where d.id = v_driver;
    v_role := 'driver';
  else
    raise exception 'You do not have access to this trip.' using errcode = '42501';
  end if;

  if v_role = 'passenger'
     and v_trip.status in ('REQUESTED', 'ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP') then
    null;
  elsif v_role = 'driver'
     and v_trip.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP') then
    null;
  else
    raise exception 'This trip can no longer be cancelled.' using errcode = '55000';
  end if;

  if v_reason is not null and char_length(v_reason) > 300 then
    raise exception 'Keep the cancellation reason under 300 characters.' using errcode = '22023';
  end if;

  update public.transport_trips
     set status = 'CANCELLED',
         cancelled_at = now(),
         cancelled_by = v_actor,
         cancel_reason = v_reason,
         updated_at = now()
   where id = p_trip_id;

  update public.transport_passenger_locations
     set sharing = false, updated_at = now()
   where trip_id = p_trip_id;

  update public.transport_location_consents
     set granted = false, revoked_at = now(), updated_at = now()
   where trip_id = p_trip_id and scope = 'passenger_trip_sharing' and granted;

  update public.transport_driver_locations
     set active_trip_id = null, updated_at = now()
   where driver_id = v_trip.driver_id and active_trip_id = p_trip_id;

  insert into public.transport_trip_events (trip_id, actor_id, actor_role, event_type, details)
  values (
    p_trip_id, v_actor, v_role, 'TRIP_CANCELLED',
    jsonb_build_object('reason', v_reason)
  );

  return jsonb_build_object('ok', true, 'status', 'CANCELLED');
end;
$$;

create or replace function public.transport_trip_detail(
  p_trip_id uuid,
  p_token_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.transport_trips%rowtype;
  v_driver uuid;
  v_is_founder boolean := false;
  v_role text;
begin
  select * into v_trip from public.transport_trips where id = p_trip_id;

  if v_trip.id is null then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  if v_uid is not null then
    v_is_founder := public.is_founder();
  end if;

  v_driver := public.transport_resolve_driver(p_token_hash);

  if v_is_founder then
    v_role := 'admin';
  elsif v_uid = v_trip.passenger_id then
    v_role := 'passenger';
  elsif v_driver is not null and v_driver = v_trip.driver_id then
    v_role := 'driver';
  else
    raise exception 'You do not have access to this trip.' using errcode = '42501';
  end if;

  return public.transport_trip_payload(p_trip_id, v_role);
end;
$$;

create or replace function public.transport_passenger_trips()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in to view your trips.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object(
        'id', t.id,
        'status', t.status,
        'requested_at', t.requested_at,
        'completed_at', t.completed_at,
        'cancelled_at', t.cancelled_at,
        'category_name', c.name,
        'category_icon', c.icon,
        'category_colour', c.colour,
        'driver_name', d.full_name,
        'pickup_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.sequence = 0),
        'destination_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.stop_type = 'destination' limit 1),
        'stop_count', (select count(*) from public.transport_trip_stops s where s.trip_id = t.id),
        'total_distance_m', t.total_distance_m,
        'total_duration_s', t.total_duration_s,
        'passenger_sharing_granted', exists (
          select 1 from public.transport_location_consents lc
          where lc.trip_id = t.id and lc.scope = 'passenger_trip_sharing' and lc.granted
        )
      ) as x
      from public.transport_trips t
      join public.transport_vehicle_categories c on c.id = t.category_id
      left join public.transport_driver_profiles d on d.id = t.driver_id
      where t.passenger_id = v_uid
      order by t.requested_at desc
      limit 50
    ) trips
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 13. Passenger location sharing (explicit consent + active trip only)
-- ---------------------------------------------------------------------------

create or replace function public.transport_set_passenger_location_consent(
  p_trip_id uuid,
  p_granted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.transport_trips%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to share your location.' using errcode = '42501';
  end if;

  select * into v_trip from public.transport_trips where id = p_trip_id;

  if v_trip.id is null or v_trip.passenger_id <> v_uid then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  if p_granted is null then
    raise exception 'Choose whether to share your location.' using errcode = '22023';
  end if;

  if p_granted and v_trip.status not in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED') then
    raise exception 'Location sharing is only available while a trip is active.' using errcode = '55000';
  end if;

  insert into public.transport_location_consents (
    scope, trip_id, passenger_id, granted, granted_at, revoked_at, updated_at
  ) values (
    'passenger_trip_sharing',
    p_trip_id,
    v_uid,
    p_granted,
    case when p_granted then now() end,
    case when not p_granted then now() end,
    now()
  )
  on conflict (trip_id) where scope = 'passenger_trip_sharing'
  do update
    set granted = excluded.granted,
        granted_at = case
          when excluded.granted then now()
          else public.transport_location_consents.granted_at
        end,
        revoked_at = case when excluded.granted then null else now() end,
        updated_at = now();

  if not p_granted then
    update public.transport_passenger_locations
       set sharing = false, updated_at = now()
     where trip_id = p_trip_id;
  end if;

  return jsonb_build_object('ok', true, 'granted', p_granted);
end;
$$;

create or replace function public.transport_passenger_share_location(
  p_trip_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision default null,
  p_recorded_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.transport_trips%rowtype;
  v_recorded timestamptz := coalesce(p_recorded_at, now());
begin
  if v_uid is null then
    raise exception 'Sign in to share your location.' using errcode = '42501';
  end if;

  select * into v_trip from public.transport_trips where id = p_trip_id;

  if v_trip.id is null or v_trip.passenger_id <> v_uid then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;

  if v_trip.status not in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED') then
    raise exception 'Location sharing is only available while a trip is active.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.transport_location_consents c
    where c.trip_id = p_trip_id and c.scope = 'passenger_trip_sharing' and c.granted
  ) then
    raise exception 'Turn on location sharing for this trip first.' using errcode = '42501';
  end if;

  if p_lat is null or p_lng is null
     or p_lat <> p_lat or p_lng <> p_lng
     or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'GPS location is invalid.' using errcode = '22023';
  end if;

  if v_recorded > now() + interval '2 minutes' then
    raise exception 'The GPS reading has a future timestamp.' using errcode = '22023';
  end if;

  if v_recorded < now() - interval '2 minutes' then
    raise exception 'The GPS reading is stale and was rejected.' using errcode = '22023';
  end if;

  if p_accuracy is not null and (p_accuracy <> p_accuracy or p_accuracy < 0 or p_accuracy > 100000) then
    raise exception 'GPS accuracy value is invalid.' using errcode = '22023';
  end if;

  insert into public.transport_passenger_locations (
    trip_id, passenger_id, latitude, longitude, accuracy_m, sharing, recorded_at, updated_at
  ) values (
    p_trip_id, v_uid, p_lat, p_lng, p_accuracy, true, v_recorded, now()
  )
  on conflict (trip_id) do update
    set latitude = excluded.latitude,
        longitude = excluded.longitude,
        accuracy_m = excluded.accuracy_m,
        sharing = true,
        recorded_at = excluded.recorded_at,
        updated_at = now();

  return jsonb_build_object('ok', true, 'recorded_at', v_recorded);
end;
$$;

-- ---------------------------------------------------------------------------
-- 14. Incident reports
-- ---------------------------------------------------------------------------

create or replace function public.transport_create_report(
  p_category text,
  p_description text,
  p_trip_id uuid default null,
  p_driver_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_category text := btrim(coalesce(p_category, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_driver uuid := p_driver_id;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to report an incident.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot submit reports.' using errcode = '42501';
  end if;

  if v_category not in ('safety', 'driver_behaviour', 'passenger_behaviour', 'vehicle', 'fare', 'other') then
    raise exception 'Choose what you are reporting.' using errcode = '22023';
  end if;

  if char_length(v_desc) < 5 or char_length(v_desc) > 2000 then
    raise exception 'Describe what happened (5 to 2000 characters).' using errcode = '22023';
  end if;

  if p_trip_id is not null then
    if not exists (
      select 1 from public.transport_trips t
      where t.id = p_trip_id
        and (
          t.passenger_id = v_uid
          or t.driver_id in (select d.id from public.transport_driver_profiles d where d.user_id = v_uid)
        )
    ) then
      raise exception 'Trip not found.' using errcode = 'P0002';
    end if;

    if v_driver is null then
      select t.driver_id into v_driver from public.transport_trips t where t.id = p_trip_id;
    end if;
  end if;

  if v_driver is not null and not exists (
    select 1 from public.transport_driver_profiles d where d.id = v_driver
  ) then
    raise exception 'Driver not found.' using errcode = 'P0002';
  end if;

  if p_trip_id is null and v_driver is null then
    raise exception 'Choose a trip or a driver to report.' using errcode = '22023';
  end if;

  insert into public.transport_reports (reporter_id, trip_id, driver_id, category, description)
  values (v_uid, p_trip_id, v_driver, v_category, v_desc)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'report_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 15. Administrative transport functions (marketplace founders only)
-- ---------------------------------------------------------------------------

create or replace function public.transport_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_stale integer;
  v_loc_stale integer;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  perform public.transport_expire_stale_availability();

  select stale_after_seconds, location_stale_seconds into v_stale, v_loc_stale
  from public.transport_settings where id;

  select jsonb_build_object(
    'generated_at', now(),
    'drivers', jsonb_build_object(
      'total', (select count(*) from public.transport_driver_profiles),
      'pending', (select count(*) from public.transport_driver_profiles where status = 'pending'),
      'verified', (select count(*) from public.transport_driver_profiles where status = 'verified'),
      'rejected', (select count(*) from public.transport_driver_profiles where status = 'rejected'),
      'suspended', (select count(*) from public.transport_driver_profiles where status = 'suspended')
    ),
    'online_drivers', (
      select count(*)
      from public.transport_driver_availability a
      join public.transport_driver_profiles d on d.id = a.driver_id
      where a.is_online
        and d.status = 'verified'
        and a.last_heartbeat_at >= now() - make_interval(secs => coalesce(v_stale, 90))
    ),
    'live_locations', (
      select count(*)
      from public.transport_driver_locations l
      join public.transport_driver_availability a on a.driver_id = l.driver_id
      join public.transport_driver_profiles d on d.id = l.driver_id
      where a.is_online
        and l.sharing
        and d.status = 'verified'
        and l.recorded_at >= now() - make_interval(secs => coalesce(v_loc_stale, 45))
    ),
    'trips', jsonb_build_object(
      'active', (
        select count(*) from public.transport_trips
        where status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      ),
      'requested', (select count(*) from public.transport_trips where status = 'REQUESTED'),
      'completed_today', (
        select count(*) from public.transport_trips
        where status = 'TRIP_COMPLETED' and completed_at >= date_trunc('day', now())
      ),
      'cancelled_today', (
        select count(*) from public.transport_trips
        where status = 'CANCELLED' and cancelled_at >= date_trunc('day', now())
      ),
      'total', (select count(*) from public.transport_trips)
    ),
    'reports', jsonb_build_object(
      'open', (select count(*) from public.transport_reports where status = 'open'),
      'reviewing', (select count(*) from public.transport_reports where status = 'reviewing'),
      'resolved', (select count(*) from public.transport_reports where status in ('resolved', 'dismissed'))
    ),
    'categories', jsonb_build_object(
      'total', (select count(*) from public.transport_vehicle_categories),
      'active', (select count(*) from public.transport_vehicle_categories where is_active)
    ),
    'settings', public.transport_settings_json()
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.transport_admin_list_drivers(
  p_status text default null,
  p_category_id uuid default null,
  p_district_id uuid default null,
  p_query text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  perform public.transport_expire_stale_availability();

  select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb)
  into v_result
  from (
    select jsonb_build_object(
      'id', d.id,
      'user_id', d.user_id,
      'full_name', d.full_name,
      'whatsapp_phone', d.whatsapp_phone,
      'residential_address', d.residential_address,
      'district_id', d.district_id,
      'district_name', dist.name,
      'status', d.status,
      'status_note', d.status_note,
      'verified_at', d.verified_at,
      'created_at', d.created_at,
      'vehicle', (
        select jsonb_build_object(
          'id', v.id,
          'category_id', v.category_id,
          'category_slug', c.slug,
          'category_name', c.name,
          'category_icon', c.icon,
          'category_colour', c.colour,
          'registration_number', v.registration_number,
          'description', v.description,
          'photo_path', v.photo_path
        )
        from public.transport_vehicles v
        join public.transport_vehicle_categories c on c.id = v.category_id
        where v.driver_id = d.id
      ),
      'verification', (
        select jsonb_build_object(
          'id', vr.id,
          'status', vr.status,
          'face_photo_path', vr.face_photo_path,
          'review_note', vr.review_note,
          'reviewed_at', vr.reviewed_at,
          'submitted_at', vr.created_at
        )
        from public.transport_driver_verifications vr
        where vr.driver_id = d.id
      ),
      'online', coalesce((
        select a.is_online
          and a.last_heartbeat_at >= now() - make_interval(secs => st.stale_after_seconds)
        from public.transport_driver_availability a
        where a.driver_id = d.id
      ), false),
      'last_heartbeat_at', (
        select a.last_heartbeat_at from public.transport_driver_availability a where a.driver_id = d.id
      ),
      'location', (
        select jsonb_build_object(
          'latitude', l.latitude,
          'longitude', l.longitude,
          'accuracy_m', l.accuracy_m,
          'recorded_at', l.recorded_at,
          'sharing', l.sharing,
          'age_seconds', greatest(0, floor(extract(epoch from (now() - l.recorded_at))))::integer
        )
        from public.transport_driver_locations l
        where l.driver_id = d.id
      ),
      'active_trip_id', (
        select t.id from public.transport_trips t
        where t.driver_id = d.id
          and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
        limit 1
      ),
      'suspended_account', public.account_is_suspended(d.user_id)
    ) as x
    from public.transport_driver_profiles d
    join public.districts dist on dist.id = d.district_id
    join public.transport_settings st on st.id
    left join public.transport_vehicles v on v.driver_id = d.id
    where (v_status is null or d.status = v_status)
      and (p_category_id is null or v.category_id = p_category_id)
      and (p_district_id is null or d.district_id = p_district_id)
      and (
        v_query is null
        or d.full_name ilike '%' || v_query || '%'
        or d.whatsapp_phone ilike '%' || v_query || '%'
        or v.registration_number ilike '%' || v_query || '%'
      )
  ) found;

  return jsonb_build_object('generated_at', now(), 'drivers', v_result);
end;
$$;

create or replace function public.transport_admin_review_driver(
  p_driver_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.transport_driver_profiles%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_action text;
  v_trip record;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  select * into v_driver from public.transport_driver_profiles where id = p_driver_id for update;

  if v_driver.id is null then
    raise exception 'Driver not found.' using errcode = 'P0002';
  end if;

  if v_note is not null and char_length(v_note) > 400 then
    raise exception 'Keep the note under 400 characters.' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    if v_driver.status not in ('pending', 'rejected') then
      raise exception 'Only pending or rejected drivers can be approved.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.transport_driver_verifications vr where vr.driver_id = p_driver_id
    ) then
      raise exception 'This driver has no verification submission.' using errcode = '55000';
    end if;
    update public.transport_driver_profiles
       set status = 'verified', status_note = v_note, verified_at = now(), verified_by = v_uid, updated_at = now()
     where id = p_driver_id;
    update public.transport_driver_verifications
       set status = 'approved', review_note = v_note, reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
     where driver_id = p_driver_id;
    v_action := 'transport.driver.approved';

  elsif p_decision = 'reject' then
    if v_driver.status <> 'pending' then
      raise exception 'Only pending drivers can be rejected.' using errcode = '55000';
    end if;
    if v_note is null or char_length(v_note) < 3 then
      raise exception 'Give the driver a reason for rejection.' using errcode = '22023';
    end if;
    update public.transport_driver_profiles
       set status = 'rejected', status_note = v_note, updated_at = now()
     where id = p_driver_id;
    update public.transport_driver_verifications
       set status = 'rejected', review_note = v_note, reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
     where driver_id = p_driver_id;
    v_action := 'transport.driver.rejected';

  elsif p_decision = 'suspend' then
    if v_driver.status = 'suspended' then
      raise exception 'This driver is already suspended.' using errcode = '55000';
    end if;
    if v_note is null or char_length(v_note) < 3 then
      raise exception 'Give a reason for suspending the driver.' using errcode = '22023';
    end if;
    update public.transport_driver_profiles
       set status = 'suspended', status_note = v_note, updated_at = now()
     where id = p_driver_id;
    for v_trip in
      select t.id from public.transport_trips t
      where t.driver_id = p_driver_id
        and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      for update
    loop
      update public.transport_trips
         set status = 'CANCELLED',
             cancelled_at = now(),
             cancelled_by = v_uid,
             cancel_reason = 'Driver suspended by administration',
             updated_at = now()
       where id = v_trip.id;
      update public.transport_passenger_locations
         set sharing = false, updated_at = now()
       where trip_id = v_trip.id;
      update public.transport_location_consents
         set granted = false, revoked_at = now(), updated_at = now()
       where trip_id = v_trip.id and scope = 'passenger_trip_sharing' and granted;
      insert into public.transport_trip_events (trip_id, actor_id, actor_role, event_type, details)
      values (
        v_trip.id, v_uid, 'admin', 'TRIP_CANCELLED',
        jsonb_build_object('reason', 'Driver suspended by administration')
      );
    end loop;
    perform public.transport_force_driver_offline(p_driver_id);
    v_action := 'transport.driver.suspended';

  elsif p_decision = 'reinstate' then
    if v_driver.status <> 'suspended' then
      raise exception 'Only suspended drivers can be reinstated.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.transport_driver_verifications vr
      where vr.driver_id = p_driver_id and vr.status = 'approved'
    ) then
      raise exception 'This driver was never approved and cannot be reinstated.' using errcode = '55000';
    end if;
    update public.transport_driver_profiles
       set status = 'verified', status_note = v_note, updated_at = now()
     where id = p_driver_id;
    v_action := 'transport.driver.reinstated';

  elsif p_decision = 'force_offline' then
    perform public.transport_force_driver_offline(p_driver_id);
    v_action := 'transport.driver.forced_offline';

  else
    raise exception 'Unknown decision.' using errcode = '22023';
  end if;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    v_uid, v_action, 'driver', p_driver_id::text,
    jsonb_build_object('decision', p_decision, 'note', v_note)
  );

  return jsonb_build_object(
    'ok', true,
    'driver_id', p_driver_id,
    'status', (select d.status from public.transport_driver_profiles d where d.id = p_driver_id)
  );
end;
$$;

create or replace function public.transport_admin_live_map(
  p_category_id uuid default null,
  p_district_id uuid default null,
  p_query text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_drivers jsonb;
  v_trips jsonb;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  perform public.transport_expire_stale_availability();

  -- Record administrative access to live location data (at most once per minute).
  if not exists (
    select 1 from public.transport_admin_audit_logs a
    where a.admin_id = v_uid
      and a.action = 'transport.fleet.viewed'
      and a.created_at > now() - interval '1 minute'
  ) then
    insert into public.transport_admin_audit_logs (admin_id, action, target_type, details)
    values (
      v_uid, 'transport.fleet.viewed', 'fleet',
      jsonb_build_object('category_id', p_category_id, 'district_id', p_district_id, 'query', v_query)
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'driver_id', d.id,
    'full_name', d.full_name,
    'whatsapp_phone', d.whatsapp_phone,
    'status', d.status,
    'district_id', d.district_id,
    'district_name', dist.name,
    'category_id', v.category_id,
    'category_slug', c.slug,
    'category_name', c.name,
    'category_icon', c.icon,
    'category_colour', c.colour,
    'registration_number', v.registration_number,
    'online', a.is_online,
    'sharing', coalesce(l.sharing, false),
    'latitude', l.latitude,
    'longitude', l.longitude,
    'accuracy_m', l.accuracy_m,
    'recorded_at', l.recorded_at,
    'location_age_seconds', case
      when l.recorded_at is null then null
      else greatest(0, floor(extract(epoch from (now() - l.recorded_at))))::integer
    end,
    'is_live', (
      a.is_online
      and coalesce(l.sharing, false)
      and a.last_heartbeat_at >= now() - make_interval(secs => st.stale_after_seconds)
      and l.recorded_at >= now() - make_interval(secs => st.location_stale_seconds)
    ),
    'active_trip_id', (
      select t.id from public.transport_trips t
      where t.driver_id = d.id
        and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
      limit 1
    )
  ) order by d.full_name), '[]'::jsonb)
  into v_drivers
  from public.transport_driver_profiles d
  join public.transport_vehicles v on v.driver_id = d.id
  join public.transport_vehicle_categories c on c.id = v.category_id
  join public.districts dist on dist.id = d.district_id
  join public.transport_driver_availability a on a.driver_id = d.id and a.is_online
  left join public.transport_driver_locations l on l.driver_id = d.id
  join public.transport_settings st on st.id
  where d.status = 'verified'
    and not public.account_is_suspended(d.user_id)
    and (p_category_id is null or v.category_id = p_category_id)
    and (p_district_id is null or d.district_id = p_district_id)
    and (
      v_query is null
      or d.full_name ilike '%' || v_query || '%'
      or v.registration_number ilike '%' || v_query || '%'
      or dist.name ilike '%' || v_query || '%'
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'status', t.status,
    'passenger_name', t.passenger_name,
    'passenger_phone', t.passenger_phone,
    'driver_id', t.driver_id,
    'driver_name', d.full_name,
    'driver_phone', d.whatsapp_phone,
    'category_id', t.category_id,
    'category_name', c.name,
    'category_slug', c.slug,
    'category_icon', c.icon,
    'category_colour', c.colour,
    'requested_at', t.requested_at,
    'accepted_at', t.accepted_at,
    'started_at', t.started_at,
    'current_stop_sequence', t.current_stop_sequence,
    'total_distance_m', t.total_distance_m,
    'total_duration_s', t.total_duration_s,
    'route_geometry', t.route_geometry,
    'stops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'sequence', s.sequence, 'stop_type', s.stop_type, 'name', s.name,
        'description', s.description, 'latitude', s.latitude, 'longitude', s.longitude,
        'arrival_status', s.arrival_status, 'arrival_at', s.arrival_at, 'completed_at', s.completed_at
      ) order by s.sequence)
      from public.transport_trip_stops s where s.trip_id = t.id
    ), '[]'::jsonb),
    'passenger_location', (
      select jsonb_build_object(
        'latitude', pl.latitude, 'longitude', pl.longitude, 'accuracy_m', pl.accuracy_m,
        'recorded_at', pl.recorded_at, 'sharing', pl.sharing
      )
      from public.transport_passenger_locations pl
      where pl.trip_id = t.id
        and pl.sharing
        and exists (
          select 1 from public.transport_location_consents lc
          where lc.trip_id = t.id and lc.scope = 'passenger_trip_sharing' and lc.granted
        )
    )
  ) order by coalesce(t.started_at, t.accepted_at, t.requested_at) desc), '[]'::jsonb)
  into v_trips
  from public.transport_trips t
  join public.transport_vehicle_categories c on c.id = t.category_id
  left join public.transport_driver_profiles d on d.id = t.driver_id
  where t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
    and (p_category_id is null or t.category_id = p_category_id);

  return jsonb_build_object(
    'generated_at', now(),
    'settings', public.transport_settings_json(),
    'drivers', v_drivers,
    'trips', v_trips
  );
end;
$$;

create or replace function public.transport_admin_trip_history(
  p_driver_id uuid default null,
  p_passenger_id uuid default null,
  p_status text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_trips jsonb;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    v_uid, 'transport.trip_history.viewed', 'trips', p_driver_id::text,
    jsonb_build_object(
      'driver_id', p_driver_id, 'passenger_id', p_passenger_id, 'status', v_status,
      'from', p_from, 'to', p_to
    )
  );

  select coalesce(jsonb_agg(x), '[]'::jsonb)
  into v_trips
  from (
    select jsonb_build_object(
      'id', t.id,
      'status', t.status,
      'passenger_id', t.passenger_id,
      'passenger_name', t.passenger_name,
      'passenger_phone', t.passenger_phone,
      'driver_id', t.driver_id,
      'driver_name', d.full_name,
      'driver_phone', d.whatsapp_phone,
      'category_name', c.name,
      'category_slug', c.slug,
      'requested_at', t.requested_at,
      'accepted_at', t.accepted_at,
      'started_at', t.started_at,
      'completed_at', t.completed_at,
      'cancelled_at', t.cancelled_at,
      'cancel_reason', t.cancel_reason,
      'total_distance_m', t.total_distance_m,
      'total_duration_s', t.total_duration_s,
      'route_provider', t.route_provider,
      'stop_count', (select count(*) from public.transport_trip_stops s where s.trip_id = t.id),
      'pickup_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.sequence = 0),
      'destination_name', (select s.name from public.transport_trip_stops s where s.trip_id = t.id and s.stop_type = 'destination' limit 1)
    ) as x
    from public.transport_trips t
    join public.transport_vehicle_categories c on c.id = t.category_id
    left join public.transport_driver_profiles d on d.id = t.driver_id
    where (p_driver_id is null or t.driver_id = p_driver_id)
      and (p_passenger_id is null or t.passenger_id = p_passenger_id)
      and (v_status is null or t.status = v_status)
      and (p_from is null or t.requested_at >= p_from)
      and (p_to is null or t.requested_at <= p_to)
    order by t.requested_at desc
    limit v_limit
  ) recent;

  return jsonb_build_object('generated_at', now(), 'trips', v_trips);
end;
$$;

create or replace function public.transport_admin_location_history(
  p_driver_id uuid,
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_points jsonb;
  v_driver_name text;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  select d.full_name into v_driver_name
  from public.transport_driver_profiles d where d.id = p_driver_id;

  if v_driver_name is null then
    raise exception 'Driver not found.' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(x), '[]'::jsonb)
  into v_points
  from (
    select jsonb_build_object(
      'latitude', h.latitude,
      'longitude', h.longitude,
      'accuracy_m', h.accuracy_m,
      'heading', h.heading,
      'speed_mps', h.speed_mps,
      'sharing', h.sharing,
      'trip_id', h.trip_id,
      'recorded_at', h.recorded_at
    ) as x
    from public.transport_driver_location_history h
    where h.driver_id = p_driver_id
    order by h.recorded_at desc
    limit v_limit
  ) recent;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    v_uid, 'transport.location_history.viewed', 'driver', p_driver_id::text,
    jsonb_build_object('driver_name', v_driver_name, 'returned_points', jsonb_array_length(v_points), 'limit', v_limit)
  );

  return jsonb_build_object(
    'generated_at', now(),
    'driver_id', p_driver_id,
    'driver_name', v_driver_name,
    'points', v_points
  );
end;
$$;

create or replace function public.transport_admin_list_reports(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'reports', coalesce((
      select jsonb_agg(x) from (
        select jsonb_build_object(
          'id', r.id,
          'category', r.category,
          'description', r.description,
          'status', r.status,
          'resolution_note', r.resolution_note,
          'resolved_at', r.resolved_at,
          'created_at', r.created_at,
          'reporter_id', r.reporter_id,
          'reporter_name', p.full_name,
          'reporter_email', p.email,
          'trip_id', r.trip_id,
          'trip_status', t.status,
          'driver_id', r.driver_id,
          'driver_name', d.full_name,
          'driver_phone', d.whatsapp_phone,
          'driver_status', d.status,
          'resolved_by_name', rp.full_name
        ) as x
        from public.transport_reports r
        left join public.profiles p on p.id = r.reporter_id
        left join public.transport_trips t on t.id = r.trip_id
        left join public.transport_driver_profiles d on d.id = r.driver_id
        left join public.profiles rp on rp.id = r.resolved_by
        where (v_status is null or r.status = v_status)
        order by r.created_at desc
        limit 200
      ) recent
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.transport_admin_resolve_report(
  p_report_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_report public.transport_reports%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if p_status not in ('open', 'reviewing', 'resolved', 'dismissed') then
    raise exception 'Choose a valid report status.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'Keep the resolution note under 1000 characters.' using errcode = '22023';
  end if;

  select * into v_report from public.transport_reports where id = p_report_id for update;

  if v_report.id is null then
    raise exception 'Report not found.' using errcode = 'P0002';
  end if;

  update public.transport_reports
     set status = p_status,
         resolution_note = v_note,
         resolved_by = case when p_status in ('resolved', 'dismissed') then v_uid else null end,
         resolved_at = case when p_status in ('resolved', 'dismissed') then now() else null end,
         updated_at = now()
   where id = p_report_id;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    v_uid, 'transport.report.updated', 'report', p_report_id::text,
    jsonb_build_object('status', p_status, 'note', v_note)
  );

  return jsonb_build_object('ok', true, 'report_id', p_report_id, 'status', p_status);
end;
$$;

create or replace function public.transport_admin_set_category_active(
  p_category_id uuid,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_category public.transport_vehicle_categories%rowtype;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if p_is_active is null then
    raise exception 'Choose whether the category is enabled.' using errcode = '22023';
  end if;

  update public.transport_vehicle_categories
     set is_active = p_is_active, updated_at = now()
   where id = p_category_id
  returning * into v_category;

  if v_category.id is null then
    raise exception 'Vehicle category not found.' using errcode = 'P0002';
  end if;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (
    v_uid, 'transport.category.updated', 'category', p_category_id::text,
    jsonb_build_object('slug', v_category.slug, 'is_active', p_is_active)
  );

  return jsonb_build_object('ok', true, 'category_id', v_category.id, 'is_active', p_is_active);
end;
$$;

create or replace function public.transport_admin_update_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_text text;
  v_int integer;
  v_stale integer;
  v_loc_stale integer;
  v_online_interval integer;
  v_trip_interval integer;
  v_default_radius integer;
  v_max_radius integer;
  v_max_stops integer;
  v_retention integer;
  v_passenger_hours integer;
  v_otp_ttl integer;
  v_otp_attempts integer;
  v_otp_hour integer;
  v_session_days integer;
  v_changed jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Settings payload is invalid.' using errcode = '22023';
  end if;

  select stale_after_seconds, location_stale_seconds, online_update_interval_seconds,
         trip_update_interval_seconds, default_radius_m, max_radius_m, max_intermediate_stops,
         location_retention_days, passenger_location_hours, otp_ttl_seconds, otp_max_attempts,
         otp_max_per_hour, session_days
    into v_stale, v_loc_stale, v_online_interval, v_trip_interval, v_default_radius, v_max_radius,
         v_max_stops, v_retention, v_passenger_hours, v_otp_ttl, v_otp_attempts, v_otp_hour, v_session_days
  from public.transport_settings where id for update;

  if v_stale is null then
    raise exception 'Transport settings are missing.' using errcode = 'P0002';
  end if;

  for v_key, v_text in select key, value #>> '{}' from jsonb_each(p_settings) loop
    if v_key not in (
      'stale_after_seconds', 'location_stale_seconds', 'online_update_interval_seconds',
      'trip_update_interval_seconds', 'default_radius_m', 'max_radius_m', 'max_intermediate_stops',
      'location_retention_days', 'passenger_location_hours', 'otp_ttl_seconds',
      'otp_max_attempts', 'otp_max_per_hour', 'session_days'
    ) then
      raise exception 'Unknown transport setting: %', v_key using errcode = '22023';
    end if;

    if v_text is null or v_text !~ '^[0-9]{1,7}$' then
      raise exception 'Setting % must be a whole number.', v_key using errcode = '22023';
    end if;

    v_int := v_text::integer;

    if v_key = 'stale_after_seconds' then
      if v_int < 30 or v_int > 600 then raise exception 'Stale availability must be between 30 and 600 seconds.' using errcode = '22023'; end if;
      v_stale := v_int;
    elsif v_key = 'location_stale_seconds' then
      if v_int < 10 or v_int > 300 then raise exception 'Stale location must be between 10 and 300 seconds.' using errcode = '22023'; end if;
      v_loc_stale := v_int;
    elsif v_key = 'online_update_interval_seconds' then
      if v_int < 5 or v_int > 120 then raise exception 'Online update interval must be between 5 and 120 seconds.' using errcode = '22023'; end if;
      v_online_interval := v_int;
    elsif v_key = 'trip_update_interval_seconds' then
      if v_int < 2 or v_int > 60 then raise exception 'Trip update interval must be between 2 and 60 seconds.' using errcode = '22023'; end if;
      v_trip_interval := v_int;
    elsif v_key = 'default_radius_m' then
      if v_int < 500 or v_int > 50000 then raise exception 'Default radius must be between 500 and 50,000 metres.' using errcode = '22023'; end if;
      v_default_radius := v_int;
    elsif v_key = 'max_radius_m' then
      if v_int < 1000 or v_int > 100000 then raise exception 'Maximum radius must be between 1,000 and 100,000 metres.' using errcode = '22023'; end if;
      v_max_radius := v_int;
    elsif v_key = 'max_intermediate_stops' then
      if v_int < 0 or v_int > 20 then raise exception 'Maximum intermediate stops must be between 0 and 20.' using errcode = '22023'; end if;
      v_max_stops := v_int;
    elsif v_key = 'location_retention_days' then
      if v_int < 1 or v_int > 365 then raise exception 'Location retention must be between 1 and 365 days.' using errcode = '22023'; end if;
      v_retention := v_int;
    elsif v_key = 'passenger_location_hours' then
      if v_int < 1 or v_int > 168 then raise exception 'Passenger location retention must be between 1 and 168 hours.' using errcode = '22023'; end if;
      v_passenger_hours := v_int;
    elsif v_key = 'otp_ttl_seconds' then
      if v_int < 60 or v_int > 900 then raise exception 'OTP validity must be between 60 and 900 seconds.' using errcode = '22023'; end if;
      v_otp_ttl := v_int;
    elsif v_key = 'otp_max_attempts' then
      if v_int < 3 or v_int > 10 then raise exception 'OTP attempts must be between 3 and 10.' using errcode = '22023'; end if;
      v_otp_attempts := v_int;
    elsif v_key = 'otp_max_per_hour' then
      if v_int < 1 or v_int > 20 then raise exception 'OTP hourly limit must be between 1 and 20.' using errcode = '22023'; end if;
      v_otp_hour := v_int;
    elsif v_key = 'session_days' then
      if v_int < 1 or v_int > 90 then raise exception 'Session length must be between 1 and 90 days.' using errcode = '22023'; end if;
      v_session_days := v_int;
    end if;

    v_changed := v_changed || jsonb_build_object(v_key, v_int);
  end loop;

  if v_max_radius < v_default_radius then
    raise exception 'Maximum radius cannot be smaller than the default radius.' using errcode = '22023';
  end if;

  update public.transport_settings
     set stale_after_seconds = v_stale,
         location_stale_seconds = v_loc_stale,
         online_update_interval_seconds = v_online_interval,
         trip_update_interval_seconds = v_trip_interval,
         default_radius_m = v_default_radius,
         max_radius_m = v_max_radius,
         max_intermediate_stops = v_max_stops,
         location_retention_days = v_retention,
         passenger_location_hours = v_passenger_hours,
         otp_ttl_seconds = v_otp_ttl,
         otp_max_attempts = v_otp_attempts,
         otp_max_per_hour = v_otp_hour,
         session_days = v_session_days,
         updated_at = now()
   where id;

  insert into public.transport_admin_audit_logs (admin_id, action, target_type, details)
  values (v_uid, 'transport.settings.updated', 'settings', jsonb_build_object('changed', v_changed));

  return jsonb_build_object('ok', true, 'settings', public.transport_settings_json());
end;
$$;

create or replace function public.transport_admin_purge_expired_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := coalesce(auth.role(), '');
  v_settings public.transport_settings%rowtype;
  v_history integer;
  v_passenger integer;
  v_otp integer;
  v_sessions integer;
begin
  if v_uid is null then
    if v_role <> 'service_role' then
      raise exception 'Only marketplace founders can purge transport data.' using errcode = '42501';
    end if;
  else
    if not public.is_founder() then
      raise exception 'Only marketplace founders can purge transport data.' using errcode = '42501';
    end if;
  end if;

  select * into v_settings from public.transport_settings where id;

  delete from public.transport_driver_location_history h
  where h.recorded_at < now() - make_interval(days => coalesce(v_settings.location_retention_days, 30));
  get diagnostics v_history = row_count;

  delete from public.transport_passenger_locations pl
  where pl.updated_at < now() - make_interval(hours => coalesce(v_settings.passenger_location_hours, 24));
  get diagnostics v_passenger = row_count;

  delete from public.transport_otp_codes c
  where c.created_at < now() - interval '1 day';
  get diagnostics v_otp = row_count;

  delete from public.transport_driver_sessions s
  where s.expires_at < now() - interval '1 day'
     or (s.revoked_at is not null and s.revoked_at < now() - interval '1 day');
  get diagnostics v_sessions = row_count;

  if v_uid is not null then
    insert into public.transport_admin_audit_logs (admin_id, action, target_type, details)
    values (
      v_uid, 'transport.data.purged', 'maintenance',
      jsonb_build_object(
        'location_history_deleted', v_history,
        'passenger_locations_deleted', v_passenger,
        'otp_codes_deleted', v_otp,
        'sessions_deleted', v_sessions
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'location_history_deleted', v_history,
    'passenger_locations_deleted', v_passenger,
    'otp_codes_deleted', v_otp,
    'sessions_deleted', v_sessions
  );
end;
$$;

create or replace function public.transport_admin_audit_logs(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 300);
begin
  if v_uid is null then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  if not public.is_founder() then
    raise exception 'Only marketplace founders can manage transport.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'logs', coalesce((
      select jsonb_agg(x) from (
        select jsonb_build_object(
          'id', a.id,
          'admin_id', a.admin_id,
          'admin_name', coalesce(p.full_name, p.email, 'Founder'),
          'action', a.action,
          'target_type', a.target_type,
          'target_id', a.target_id,
          'details', a.details,
          'created_at', a.created_at
        ) as x
        from public.transport_admin_audit_logs a
        left join public.profiles p on p.id = a.admin_id
        order by a.created_at desc
        limit v_limit
      ) recent
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 16. Function privileges
-- ---------------------------------------------------------------------------

-- Internal helpers: never callable by clients.
revoke all on function public.transport_settings_json() from public, anon, authenticated;
revoke all on function public.transport_resolve_driver(text) from public, anon, authenticated;
revoke all on function public.transport_force_driver_offline(uuid) from public, anon, authenticated;
revoke all on function public.transport_expire_stale_availability() from public, anon, authenticated;
revoke all on function public.transport_upsert_driver_location(uuid, double precision, double precision, double precision, double precision, double precision, timestamptz, boolean, uuid) from public, anon, authenticated;
revoke all on function public.transport_trip_payload(uuid, text) from public, anon, authenticated;

grant execute on function public.transport_resolve_driver(text) to service_role;
grant execute on function public.transport_force_driver_offline(uuid) to service_role;
grant execute on function public.transport_expire_stale_availability() to service_role;
grant execute on function public.transport_upsert_driver_location(uuid, double precision, double precision, double precision, double precision, double precision, timestamptz, boolean, uuid) to service_role;
grant execute on function public.transport_trip_payload(uuid, text) to service_role;

-- Safe maintenance callable by clients (only expires already-stale rows).
revoke all on function public.transport_expire_stale_availability() from public;
grant execute on function public.transport_expire_stale_availability() to anon, authenticated, service_role;

-- Public configuration.
revoke all on function public.transport_get_settings() from public;
grant execute on function public.transport_get_settings() to anon, authenticated, service_role;

-- Driver registration and OTP login (anonymous access needed for OTP).
revoke all on function public.transport_register_driver(text, text, text, uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.transport_register_driver(text, text, text, uuid, uuid, text, text, text, text) to authenticated, service_role;

revoke all on function public.transport_otp_request(text, text, text, text) from public;
grant execute on function public.transport_otp_request(text, text, text, text) to anon, authenticated, service_role;

revoke all on function public.transport_otp_verify(text, text, text) from public;
grant execute on function public.transport_otp_verify(text, text, text) to anon, authenticated, service_role;

revoke all on function public.transport_driver_session_logout(text) from public;
grant execute on function public.transport_driver_session_logout(text) to anon, authenticated, service_role;

-- Driver dashboard and location engine.
revoke all on function public.transport_driver_dashboard(text) from public;
grant execute on function public.transport_driver_dashboard(text) to anon, authenticated, service_role;

revoke all on function public.transport_driver_go_online(text, double precision, double precision, double precision, double precision, double precision, timestamptz) from public;
grant execute on function public.transport_driver_go_online(text, double precision, double precision, double precision, double precision, double precision, timestamptz) to anon, authenticated, service_role;

revoke all on function public.transport_driver_go_offline(text) from public;
grant execute on function public.transport_driver_go_offline(text) to anon, authenticated, service_role;

revoke all on function public.transport_driver_publish_location(text, double precision, double precision, double precision, double precision, double precision, timestamptz, boolean) from public;
grant execute on function public.transport_driver_publish_location(text, double precision, double precision, double precision, double precision, double precision, timestamptz, boolean) to anon, authenticated, service_role;

-- Discovery (public) and gated contact (signed-in users only).
revoke all on function public.transport_find_nearby_drivers(double precision, double precision, double precision, text[], uuid, integer) from public;
grant execute on function public.transport_find_nearby_drivers(double precision, double precision, double precision, text[], uuid, integer) to anon, authenticated, service_role;

revoke all on function public.transport_driver_contact(uuid) from public, anon;
grant execute on function public.transport_driver_contact(uuid) to authenticated, service_role;

-- Trips.
revoke all on function public.transport_create_trip(uuid, text, text, text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.transport_create_trip(uuid, text, text, text, jsonb, jsonb, uuid) to authenticated, service_role;

revoke all on function public.transport_driver_accept_trip(text, uuid) from public;
grant execute on function public.transport_driver_accept_trip(text, uuid) to anon, authenticated, service_role;

revoke all on function public.transport_driver_trip_action(text, uuid, text, uuid) from public;
grant execute on function public.transport_driver_trip_action(text, uuid, text, uuid) to anon, authenticated, service_role;

revoke all on function public.transport_cancel_trip(uuid, text, text) from public;
grant execute on function public.transport_cancel_trip(uuid, text, text) to anon, authenticated, service_role;

revoke all on function public.transport_trip_detail(uuid, text) from public;
grant execute on function public.transport_trip_detail(uuid, text) to anon, authenticated, service_role;

revoke all on function public.transport_passenger_trips() from public, anon;
grant execute on function public.transport_passenger_trips() to authenticated, service_role;

revoke all on function public.transport_set_passenger_location_consent(uuid, boolean) from public, anon;
grant execute on function public.transport_set_passenger_location_consent(uuid, boolean) to authenticated, service_role;

revoke all on function public.transport_passenger_share_location(uuid, double precision, double precision, double precision, timestamptz) from public, anon;
grant execute on function public.transport_passenger_share_location(uuid, double precision, double precision, double precision, timestamptz) to authenticated, service_role;

-- Reports.
revoke all on function public.transport_create_report(text, text, uuid, uuid) from public, anon;
grant execute on function public.transport_create_report(text, text, uuid, uuid) to authenticated, service_role;

-- Admin functions: signed-in users only (founder check inside).
revoke all on function public.transport_admin_overview() from public, anon;
grant execute on function public.transport_admin_overview() to authenticated, service_role;

revoke all on function public.transport_admin_list_drivers(text, uuid, uuid, text) from public, anon;
grant execute on function public.transport_admin_list_drivers(text, uuid, uuid, text) to authenticated, service_role;

revoke all on function public.transport_admin_review_driver(uuid, text, text) from public, anon;
grant execute on function public.transport_admin_review_driver(uuid, text, text) to authenticated, service_role;

revoke all on function public.transport_admin_live_map(uuid, uuid, text) from public, anon;
grant execute on function public.transport_admin_live_map(uuid, uuid, text) to authenticated, service_role;

revoke all on function public.transport_admin_trip_history(uuid, uuid, text, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.transport_admin_trip_history(uuid, uuid, text, timestamptz, timestamptz, integer) to authenticated, service_role;

revoke all on function public.transport_admin_location_history(uuid, integer) from public, anon;
grant execute on function public.transport_admin_location_history(uuid, integer) to authenticated, service_role;

revoke all on function public.transport_admin_list_reports(text) from public, anon;
grant execute on function public.transport_admin_list_reports(text) to authenticated, service_role;

revoke all on function public.transport_admin_resolve_report(uuid, text, text) from public, anon;
grant execute on function public.transport_admin_resolve_report(uuid, text, text) to authenticated, service_role;

revoke all on function public.transport_admin_set_category_active(uuid, boolean) from public, anon;
grant execute on function public.transport_admin_set_category_active(uuid, boolean) to authenticated, service_role;

revoke all on function public.transport_admin_update_settings(jsonb) from public, anon;
grant execute on function public.transport_admin_update_settings(jsonb) to authenticated, service_role;

revoke all on function public.transport_admin_purge_expired_data() from public, anon;
grant execute on function public.transport_admin_purge_expired_data() to authenticated, service_role;

revoke all on function public.transport_admin_audit_logs(integer) from public, anon;
grant execute on function public.transport_admin_audit_logs(integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 17. Table privileges and Row Level Security
-- ---------------------------------------------------------------------------

alter table public.transport_settings enable row level security;
alter table public.transport_vehicle_categories enable row level security;
alter table public.transport_driver_profiles enable row level security;
alter table public.transport_vehicles enable row level security;
alter table public.transport_driver_verifications enable row level security;
alter table public.transport_driver_availability enable row level security;
alter table public.transport_driver_locations enable row level security;
alter table public.transport_driver_location_history enable row level security;
alter table public.transport_trips enable row level security;
alter table public.transport_trip_stops enable row level security;
alter table public.transport_trip_events enable row level security;
alter table public.transport_location_consents enable row level security;
alter table public.transport_passenger_locations enable row level security;
alter table public.transport_reports enable row level security;
alter table public.transport_admin_audit_logs enable row level security;
alter table public.transport_otp_codes enable row level security;
alter table public.transport_driver_sessions enable row level security;

-- Strip Supabase default privileges from every transport table.
revoke all on table public.transport_settings from anon, authenticated;
revoke all on table public.transport_vehicle_categories from anon, authenticated;
revoke all on table public.transport_driver_profiles from anon, authenticated;
revoke all on table public.transport_vehicles from anon, authenticated;
revoke all on table public.transport_driver_verifications from anon, authenticated;
revoke all on table public.transport_driver_availability from anon, authenticated;
revoke all on table public.transport_driver_locations from anon, authenticated;
revoke all on table public.transport_driver_location_history from anon, authenticated;
revoke all on table public.transport_trips from anon, authenticated;
revoke all on table public.transport_trip_stops from anon, authenticated;
revoke all on table public.transport_trip_events from anon, authenticated;
revoke all on table public.transport_location_consents from anon, authenticated;
revoke all on table public.transport_passenger_locations from anon, authenticated;
revoke all on table public.transport_reports from anon, authenticated;
revoke all on table public.transport_admin_audit_logs from anon, authenticated;
revoke all on table public.transport_otp_codes from anon, authenticated;
revoke all on table public.transport_driver_sessions from anon, authenticated;

-- Read-only grants; all writes go through the SECURITY DEFINER functions above.
grant select on table public.transport_settings to anon, authenticated;
grant select on table public.transport_vehicle_categories to anon, authenticated;
grant select on table public.transport_driver_profiles to authenticated;
grant select on table public.transport_vehicles to authenticated;
grant select on table public.transport_driver_verifications to authenticated;
grant select on table public.transport_driver_availability to authenticated;
grant select on table public.transport_driver_locations to authenticated;
grant select on table public.transport_driver_location_history to authenticated;
grant select on table public.transport_trips to authenticated;
grant select on table public.transport_trip_stops to authenticated;
grant select on table public.transport_trip_events to authenticated;
grant select on table public.transport_location_consents to authenticated;
grant select on table public.transport_passenger_locations to authenticated;
grant select on table public.transport_reports to authenticated;
grant select on table public.transport_admin_audit_logs to authenticated;

grant all on table public.transport_settings to service_role;
grant all on table public.transport_vehicle_categories to service_role;
grant all on table public.transport_driver_profiles to service_role;
grant all on table public.transport_vehicles to service_role;
grant all on table public.transport_driver_verifications to service_role;
grant all on table public.transport_driver_availability to service_role;
grant all on table public.transport_driver_locations to service_role;
grant all on table public.transport_driver_location_history to service_role;
grant all on table public.transport_trips to service_role;
grant all on table public.transport_trip_stops to service_role;
grant all on table public.transport_trip_events to service_role;
grant all on table public.transport_location_consents to service_role;
grant all on table public.transport_passenger_locations to service_role;
grant all on table public.transport_reports to service_role;
grant all on table public.transport_admin_audit_logs to service_role;
grant all on table public.transport_otp_codes to service_role;
grant all on table public.transport_driver_sessions to service_role;

-- Settings and categories: public read.
drop policy if exists "transport_settings_select_all" on public.transport_settings;
create policy "transport_settings_select_all"
  on public.transport_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "transport_categories_select_all" on public.transport_vehicle_categories;
create policy "transport_categories_select_all"
  on public.transport_vehicle_categories for select
  to anon, authenticated
  using (true);

-- Driver-owned records.
drop policy if exists "transport_driver_profiles_select_own" on public.transport_driver_profiles;
create policy "transport_driver_profiles_select_own"
  on public.transport_driver_profiles for select
  to authenticated
  using (user_id = auth.uid() or public.is_founder());

drop policy if exists "transport_vehicles_select_own" on public.transport_vehicles;
create policy "transport_vehicles_select_own"
  on public.transport_vehicles for select
  to authenticated
  using (
    public.is_founder()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_vehicles.driver_id and d.user_id = auth.uid()
    )
  );

drop policy if exists "transport_verifications_select_own" on public.transport_driver_verifications;
create policy "transport_verifications_select_own"
  on public.transport_driver_verifications for select
  to authenticated
  using (
    public.is_founder()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_driver_verifications.driver_id and d.user_id = auth.uid()
    )
  );

drop policy if exists "transport_availability_select_own" on public.transport_driver_availability;
create policy "transport_availability_select_own"
  on public.transport_driver_availability for select
  to authenticated
  using (
    public.is_founder()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_driver_availability.driver_id and d.user_id = auth.uid()
    )
  );

-- Private live driver location: only the driver themself or the founder can read the
-- raw row. Passengers only ever receive locations through the authorized RPCs.
drop policy if exists "transport_locations_select_own" on public.transport_driver_locations;
create policy "transport_locations_select_own"
  on public.transport_driver_locations for select
  to authenticated
  using (
    public.is_founder()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_driver_locations.driver_id and d.user_id = auth.uid()
    )
  );

-- Location history: founder only (each access is audited through the admin RPC).
drop policy if exists "transport_location_history_select_founder" on public.transport_driver_location_history;
create policy "transport_location_history_select_founder"
  on public.transport_driver_location_history for select
  to authenticated
  using (public.is_founder());

-- Trips: participants and founder.
drop policy if exists "transport_trips_select_participants" on public.transport_trips;
create policy "transport_trips_select_participants"
  on public.transport_trips for select
  to authenticated
  using (
    public.is_founder()
    or passenger_id = auth.uid()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_trips.driver_id and d.user_id = auth.uid()
    )
  );

drop policy if exists "transport_trip_stops_select_participants" on public.transport_trip_stops;
create policy "transport_trip_stops_select_participants"
  on public.transport_trip_stops for select
  to authenticated
  using (
    exists (
      select 1 from public.transport_trips t
      where t.id = transport_trip_stops.trip_id
        and (
          public.is_founder()
          or t.passenger_id = auth.uid()
          or exists (
            select 1 from public.transport_driver_profiles d
            where d.id = t.driver_id and d.user_id = auth.uid()
          )
        )
    )
  );

drop policy if exists "transport_trip_events_select_participants" on public.transport_trip_events;
create policy "transport_trip_events_select_participants"
  on public.transport_trip_events for select
  to authenticated
  using (
    exists (
      select 1 from public.transport_trips t
      where t.id = transport_trip_events.trip_id
        and (
          public.is_founder()
          or t.passenger_id = auth.uid()
          or exists (
            select 1 from public.transport_driver_profiles d
            where d.id = t.driver_id and d.user_id = auth.uid()
          )
        )
    )
  );

drop policy if exists "transport_consents_select_own" on public.transport_location_consents;
create policy "transport_consents_select_own"
  on public.transport_location_consents for select
  to authenticated
  using (
    public.is_founder()
    or passenger_id = auth.uid()
    or exists (
      select 1 from public.transport_driver_profiles d
      where d.id = transport_location_consents.driver_id and d.user_id = auth.uid()
    )
    or (
      transport_location_consents.scope = 'passenger_trip_sharing'
      and exists (
        select 1
        from public.transport_trips t
        join public.transport_driver_profiles d on d.id = t.driver_id
        where t.id = transport_location_consents.trip_id
          and d.user_id = auth.uid()
      )
    )
  );

drop policy if exists "transport_passenger_locations_select" on public.transport_passenger_locations;
create policy "transport_passenger_locations_select"
  on public.transport_passenger_locations for select
  to authenticated
  using (
    public.is_founder()
    or passenger_id = auth.uid()
    or exists (
      select 1
      from public.transport_trips t
      join public.transport_driver_profiles d on d.id = t.driver_id
      where t.id = transport_passenger_locations.trip_id
        and d.user_id = auth.uid()
        and t.status in ('ACCEPTED', 'DRIVER_EN_ROUTE', 'ARRIVED_AT_PICKUP', 'TRIP_STARTED', 'STOP_REACHED')
        and exists (
          select 1 from public.transport_location_consents c
          where c.trip_id = t.id
            and c.scope = 'passenger_trip_sharing'
            and c.granted
        )
    )
  );

drop policy if exists "transport_reports_select_own" on public.transport_reports;
create policy "transport_reports_select_own"
  on public.transport_reports for select
  to authenticated
  using (reporter_id = auth.uid() or public.is_founder());

drop policy if exists "transport_audit_logs_select_founder" on public.transport_admin_audit_logs;
create policy "transport_audit_logs_select_founder"
  on public.transport_admin_audit_logs for select
  to authenticated
  using (public.is_founder());

-- OTP codes and driver sessions have no client policies or grants at all.
drop policy if exists "transport_otp_codes_select_founder" on public.transport_otp_codes;
drop policy if exists "transport_driver_sessions_select_founder" on public.transport_driver_sessions;

-- ---------------------------------------------------------------------------
-- 18. Private storage bucket for driver face and vehicle photographs
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'transport-driver-documents',
  'transport-driver-documents',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage'
      and c.relname = 'objects'
      and c.relrowsecurity
  ) then
    alter table storage.objects enable row level security;
  end if;
end;
$$;

drop policy if exists "transport_driver_docs_owner_insert" on storage.objects;
create policy "transport_driver_docs_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'transport-driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/(face|vehicle)-[a-z0-9-]{1,60}\.(jpg|jpeg|png|webp)$'
    and exists (select 1 from public.profiles p where p.id = auth.uid())
    and not public.account_is_suspended(auth.uid())
  );

drop policy if exists "transport_driver_docs_owner_select" on storage.objects;
create policy "transport_driver_docs_owner_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'transport-driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "transport_driver_docs_founder_select" on storage.objects;
create policy "transport_driver_docs_founder_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'transport-driver-documents'
    and public.is_founder()
  );

drop policy if exists "transport_driver_docs_owner_delete" on storage.objects;
create policy "transport_driver_docs_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'transport-driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- 19. PostGIS spatial upgrade (geography columns, GiST indexes, ST_DWithin search)
-- ---------------------------------------------------------------------------
-- On Supabase PostGIS is installed in the `extensions` schema; locally it may be
-- installed in `public`; where PostGIS is unavailable the haversine search from
-- section 11 stays in place.

do $do$
declare
  v_ext_schema text;
  v_sql text;
begin
  begin
    if exists (select 1 from pg_catalog.pg_namespace where nspname = 'extensions') then
      execute 'create extension if not exists postgis with schema extensions';
    else
      execute 'create extension if not exists postgis';
    end if;
  exception when others then
    raise notice 'CITYMarket transport: PostGIS is unavailable (%). Using haversine distance search.', sqlerrm;
  end;

  select n.nspname into v_ext_schema
  from pg_catalog.pg_extension e
  join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'postgis';

  if v_ext_schema is null then
    raise notice 'CITYMarket transport: PostGIS not installed. Haversine fallback remains active.';
    return;
  end if;

  execute format(
    'alter table public.transport_driver_locations add column if not exists location %I.geography(point, 4326)',
    v_ext_schema
  );
  execute format(
    'alter table public.transport_driver_location_history add column if not exists location %I.geography(point, 4326)',
    v_ext_schema
  );

  v_sql := replace($fn$
    create or replace function public.transport_sync_geography()
    returns trigger
    language plpgsql
    set search_path = ''
    as $body$
    begin
      new.location := @SCHEMA@.st_setsrid(@SCHEMA@.st_makepoint(new.longitude, new.latitude), 4326)::@SCHEMA@.geography;
      return new;
    end;
    $body$;
  $fn$, '@SCHEMA@', quote_ident(v_ext_schema));
  execute v_sql;
  execute 'revoke all on function public.transport_sync_geography() from public, anon, authenticated';

  execute format(
    'update public.transport_driver_locations set location = %I.st_setsrid(%I.st_makepoint(longitude, latitude), 4326)::%I.geography where location is null',
    v_ext_schema, v_ext_schema, v_ext_schema
  );
  execute format(
    'update public.transport_driver_location_history set location = %I.st_setsrid(%I.st_makepoint(longitude, latitude), 4326)::%I.geography where location is null',
    v_ext_schema, v_ext_schema, v_ext_schema
  );

  execute 'drop trigger if exists transport_driver_locations_sync_geography on public.transport_driver_locations';
  execute 'create trigger transport_driver_locations_sync_geography before insert or update of latitude, longitude on public.transport_driver_locations for each row execute function public.transport_sync_geography()';

  execute 'drop trigger if exists transport_driver_location_history_sync_geography on public.transport_driver_location_history';
  execute 'create trigger transport_driver_location_history_sync_geography before insert or update of latitude, longitude on public.transport_driver_location_history for each row execute function public.transport_sync_geography()';

  execute 'create index if not exists transport_driver_locations_location_gix on public.transport_driver_locations using gist (location)';
  execute 'create index if not exists transport_driver_location_history_location_gix on public.transport_driver_location_history using gist (location)';

  v_sql := replace($pgfn$
  create or replace function public.transport_find_nearby_drivers(
    p_lat double precision default null,
    p_lng double precision default null,
    p_radius_m double precision default null,
    p_category_slugs text[] default null,
    p_district_id uuid default null,
    p_limit integer default 50
  )
  returns table (
    driver_id uuid,
    display_name text,
    category_id uuid,
    category_slug text,
    category_name text,
    category_icon text,
    category_colour text,
    registration_number text,
    vehicle_description text,
    district_id uuid,
    district_name text,
    verification_status text,
    latitude double precision,
    longitude double precision,
    distance_m double precision,
    last_location_at timestamptz,
    location_age_seconds integer,
    is_live boolean
  )
  language plpgsql
  security definer
  set search_path = ''
  as $body$
  declare
    v_settings public.transport_settings%rowtype;
    v_radius double precision;
    v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
    v_has_point boolean := p_lat is not null and p_lng is not null
      and p_lat = p_lat and p_lng = p_lng
      and p_lat between -90 and 90 and p_lng between -180 and 180;
    v_origin @SCHEMA@.geography;
  begin
    if p_district_id is null and not v_has_point then
      raise exception 'Provide a location or choose a district to search.' using errcode = '22023';
    end if;

    select * into v_settings from public.transport_settings where id;
    v_radius := least(greatest(coalesce(p_radius_m, v_settings.default_radius_m), 200), v_settings.max_radius_m);

    perform public.transport_expire_stale_availability();

    if v_has_point then
      v_origin := @SCHEMA@.st_setsrid(@SCHEMA@.st_makepoint(p_lng, p_lat), 4326)::@SCHEMA@.geography;
    end if;

    return query
    select
      d.id,
      d.full_name,
      c.id,
      c.slug,
      c.name,
      c.icon,
      c.colour,
      v.registration_number,
      v.description,
      d.district_id,
      dist.name,
      vr.status,
      l.latitude,
      l.longitude,
      dd.dist,
      l.recorded_at,
      greatest(0, floor(extract(epoch from (now() - l.recorded_at))))::integer,
      (l.recorded_at >= now() - make_interval(secs => v_settings.location_stale_seconds))
    from public.transport_driver_profiles d
    join public.transport_vehicles v on v.driver_id = d.id
    join public.transport_vehicle_categories c on c.id = v.category_id and c.is_active
    join public.transport_driver_verifications vr on vr.driver_id = d.id and vr.status = 'approved'
    join public.districts dist on dist.id = d.district_id
    join public.transport_driver_availability a on a.driver_id = d.id and a.is_online
    join public.transport_driver_locations l on l.driver_id = d.id and l.sharing
    cross join lateral (
      select case
        when v_has_point then @SCHEMA@.st_distance(l.location, v_origin)
        else null
      end as dist
    ) dd
    where d.status = 'verified'
      and not public.account_is_suspended(d.user_id)
      and l.location is not null
      and a.last_heartbeat_at is not null
      and a.last_heartbeat_at >= now() - make_interval(secs => v_settings.stale_after_seconds)
      and l.recorded_at >= now() - make_interval(secs => v_settings.location_stale_seconds)
      and (p_category_slugs is null or cardinality(p_category_slugs) = 0 or c.slug = any(p_category_slugs))
      and (p_district_id is null or d.district_id = p_district_id)
      and (not v_has_point or @SCHEMA@.st_dwithin(l.location, v_origin, v_radius))
    order by dd.dist asc nulls last, l.recorded_at desc
    limit v_limit;
  end;
  $body$;
  $pgfn$, '@SCHEMA@', quote_ident(v_ext_schema));
  execute v_sql;

  raise notice 'CITYMarket transport: PostGIS spatial search installed using schema %.', v_ext_schema;
end;
$do$;
