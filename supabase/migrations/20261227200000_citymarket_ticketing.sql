-- CTMarket Tickets: additive schema for event and transport ticketing.
-- This migration is intentionally separate from marketplace tables. It does not
-- alter or delete existing customer, seller, listing, order or transport records.
--
-- Apply only after reviewing and testing in a non-production Supabase project.

create table if not exists public.ticket_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  project_type text not null check (project_type in ('event', 'transport')),
  project_name text not null check (char_length(btrim(project_name)) between 2 and 160),
  details jsonb not null default '{}'::jsonb,
  design_key text not null default 'vip-classic',
  background_color text not null default '#ffffff'
    check (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  has_back_design boolean not null default false,
  requested_quantity integer not null check (requested_quantity between 1 and 2000),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ticket_projects_owner_created_idx
  on public.ticket_projects(owner_id, created_at desc);
create index if not exists ticket_projects_type_idx
  on public.ticket_projects(owner_id, project_type);

drop trigger if exists ticket_projects_set_updated_at on public.ticket_projects;
create trigger ticket_projects_set_updated_at
  before update on public.ticket_projects
  for each row execute function public.set_updated_at();

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.ticket_projects(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  ticket_number text not null unique,
  qr_token uuid not null unique default gen_random_uuid(),
  status text not null default 'issued'
    check (status in ('issued', 'used', 'expired', 'cancelled')),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  constraint tickets_used_at_consistency check (
    (status = 'used' and used_at is not null)
    or (status <> 'used')
  ),
  constraint tickets_cancelled_at_consistency check (
    (status = 'cancelled' and cancelled_at is not null)
    or (status <> 'cancelled')
  )
);

create index if not exists tickets_project_status_idx
  on public.tickets(project_id, status);
create index if not exists tickets_owner_created_idx
  on public.tickets(owner_id, created_at desc);

create table if not exists public.ticket_registrations (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null unique references public.tickets(id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text not null check (char_length(btrim(phone)) between 5 and 30),
  registered_at timestamptz not null default now()
);

create index if not exists ticket_registrations_registered_at_idx
  on public.ticket_registrations(registered_at desc);

create table if not exists public.ticket_scans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  ticket_id uuid references public.tickets(id) on delete restrict,
  scan_result text not null check (
    scan_result in ('valid', 'already_used', 'expired', 'cancelled', 'not_registered', 'invalid', 'not_owner', 'project_paused')
  ),
  scanned_at timestamptz not null default now()
);

create index if not exists ticket_scans_owner_time_idx
  on public.ticket_scans(owner_id, scanned_at desc);
create index if not exists ticket_scans_ticket_time_idx
  on public.ticket_scans(ticket_id, scanned_at desc);

alter table public.ticket_projects enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_registrations enable row level security;
alter table public.ticket_scans enable row level security;

-- Owners can read only their own project, ticket, registration and scan data.
drop policy if exists ticket_projects_owner_select on public.ticket_projects;
create policy ticket_projects_owner_select on public.ticket_projects
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists tickets_owner_select on public.tickets;
create policy tickets_owner_select on public.tickets
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists ticket_registrations_owner_select on public.ticket_registrations;
create policy ticket_registrations_owner_select on public.ticket_registrations
  for select to authenticated using (
    exists (
      select 1 from public.tickets t
      where t.id = ticket_registrations.ticket_id
        and t.owner_id = (select auth.uid())
    )
  );

drop policy if exists ticket_scans_owner_select on public.ticket_scans;
create policy ticket_scans_owner_select on public.ticket_scans
  for select to authenticated using (owner_id = (select auth.uid()));

-- No direct client writes. Creation, registration and scanning go through
-- narrowly scoped functions below. This prevents clients changing ticket state.
revoke all on public.ticket_projects from anon, authenticated;
revoke all on public.tickets from anon, authenticated;
revoke all on public.ticket_registrations from anon, authenticated;
revoke all on public.ticket_scans from anon, authenticated;
grant select on public.ticket_projects, public.tickets,
  public.ticket_registrations, public.ticket_scans to authenticated;

-- Generate a batch and return the one-time QR tokens to the authenticated owner.
-- The raw token is only exposed in this response and is not publicly queryable.
create or replace function public.create_ticket_batch(
  p_project_type text,
  p_project_name text,
  p_details jsonb,
  p_quantity integer,
  p_expires_at timestamptz,
  p_design_key text default 'vip-classic',
  p_background_color text default '#ffffff',
  p_has_back_design boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_project_id uuid;
  v_tickets jsonb;
begin
  if v_owner is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;
  if p_project_type not in ('event', 'transport') then
    raise exception 'Choose event or transport tickets.';
  end if;
  if p_project_name is null or char_length(btrim(p_project_name)) not between 2 and 160 then
    raise exception 'Enter a valid event or transport name.';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 2000 then
    raise exception 'Ticket quantity must be between 1 and 2000.';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'Expiry must be a future date and time.';
  end if;
  if p_background_color is null or p_background_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Choose a valid background colour.';
  end if;
  if p_project_type = 'event' and (
    nullif(btrim(coalesce(p_details ->> 'event_date', '')), '') is null
    or nullif(btrim(coalesce(p_details ->> 'event_time', '')), '') is null
    or nullif(btrim(coalesce(p_details ->> 'venue', '')), '') is null
  ) then
    raise exception 'Event date, time and venue are required.';
  end if;
  if p_project_type = 'transport' and (
    nullif(btrim(coalesce(p_details ->> 'service_name', '')), '') is null
    or nullif(btrim(coalesce(p_details ->> 'vehicle_number', '')), '') is null
    or nullif(btrim(coalesce(p_details ->> 'destination', '')), '') is null
  ) then
    raise exception 'Transport service name, vehicle number and destination are required.';
  end if;

  if coalesce(char_length(p_design_key), 0) > 80 then
    raise exception 'Invalid ticket design.';
  end if;

  insert into public.ticket_projects (
    owner_id, project_type, project_name, details, design_key,
    background_color, has_back_design, requested_quantity, expires_at
  )
  values (
    v_owner, p_project_type, btrim(p_project_name),
    coalesce(p_details, '{}'::jsonb), coalesce(nullif(p_design_key, ''), 'vip-classic'),
    p_background_color, coalesce(p_has_back_design, false), p_quantity, p_expires_at
  )
  returning id into v_project_id;

  with inserted as (
    insert into public.tickets (project_id, owner_id, ticket_number)
    select
      v_project_id,
      v_owner,
      'CT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
    from generate_series(1, p_quantity)
    returning id, ticket_number, qr_token
  )
  select jsonb_agg(
    jsonb_build_object(
      'id', id,
      'ticket_number', ticket_number,
      'qr_token', qr_token
    ) order by ticket_number
  )
  into v_tickets
  from inserted;

  return jsonb_build_object(
    'project_id', v_project_id,
    'project_name', btrim(p_project_name),
    'quantity', p_quantity,
    'tickets', coalesce(v_tickets, '[]'::jsonb)
  );
end;
$$;

-- Minimal public ticket preview: exposes no organiser contact or ticket-holder PII.
create or replace function public.get_ticket_public_info(p_qr_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket record;
begin
  if p_qr_token is null then
    return jsonb_build_object('found', false);
  end if;

  select
    t.ticket_number,
    t.status,
    p.project_name,
    p.project_type,
    p.expires_at,
    p.status as project_status,
    exists (
      select 1 from public.ticket_registrations r
      where r.ticket_id = t.id
    ) as is_registered
  into v_ticket
  from public.tickets t
  join public.ticket_projects p on p.id = t.project_id
  where t.qr_token = p_qr_token;

  if not found then
    return jsonb_build_object('found', false);
  end if;

  return jsonb_build_object(
    'found', true,
    'ticket_number', v_ticket.ticket_number,
    'project_name', v_ticket.project_name,
    'project_type', v_ticket.project_type,
    'expires_at', v_ticket.expires_at,
    'ticket_status', case
      when v_ticket.status = 'used' then 'used'
      when v_ticket.status = 'cancelled' then 'cancelled'
      when v_ticket.project_status = 'paused' then 'paused'
      when v_ticket.status = 'issued' and v_ticket.expires_at <= now() then 'expired'
      else v_ticket.status
    end,
    'project_status', v_ticket.project_status,
    'is_registered', v_ticket.is_registered
  );
end;
$$;

-- Public ticket-holder registration. A valid unguessable QR token is required.
-- The ticket holder cannot update or delete the resulting registration.
create or replace function public.register_ticket(
  p_qr_token uuid,
  p_full_name text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket record;
  v_registration_id uuid;
begin
  if p_qr_token is null then
    raise exception 'This ticket link is invalid.';
  end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 120 then
    raise exception 'Enter your full name.';
  end if;
  if p_phone is null or char_length(btrim(p_phone)) not between 5 and 30 then
    raise exception 'Enter a valid phone number.';
  end if;

  select t.id, t.ticket_number, t.status, p.project_name, p.project_type, p.details, p.expires_at, p.status as project_status
  into v_ticket
  from public.tickets t
  join public.ticket_projects p on p.id = t.project_id
  where t.qr_token = p_qr_token
  for update of t;

  if not found then
    raise exception 'This ticket could not be found.';
  end if;
  if v_ticket.project_status <> 'active' then
    raise exception 'This ticket batch is currently unavailable.';
  end if;
  if v_ticket.status = 'cancelled' then
    raise exception 'This ticket has been cancelled.';
  end if;
  if v_ticket.status <> 'issued' then
    raise exception 'This ticket is no longer available for registration.';
  end if;
  if v_ticket.expires_at <= now() or v_ticket.status = 'expired' then
    raise exception 'This ticket has expired.';
  end if;

  insert into public.ticket_registrations(ticket_id, full_name, phone)
  values (v_ticket.id, btrim(p_full_name), btrim(p_phone))
  on conflict (ticket_id) do nothing
  returning id into v_registration_id;

  if v_registration_id is null then
    raise exception 'This ticket has already been registered. Registration cannot be changed.';
  end if;

  return jsonb_build_object(
    'registration_id', v_registration_id,
    'ticket_number', v_ticket.ticket_number,
    'project_name', v_ticket.project_name,
    'project_type', v_ticket.project_type,
    'registered', true
  );
end;
$$;

-- Owner-only scanner. The row lock and conditional state transition ensure that
-- concurrent scans cannot both approve the same ticket.
create or replace function public.scan_ticket(p_qr_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_ticket record;
  v_result text;
  v_scanned_at timestamptz := now();
begin
  if v_owner is null then
    raise exception 'Sign in is required to scan tickets.' using errcode = '42501';
  end if;

  select
    t.id, t.owner_id, t.ticket_number, t.status, t.used_at,
    p.project_name, p.project_type, p.expires_at, p.status as project_status,
    r.full_name, r.phone, owner_profile.full_name as organiser_name
  into v_ticket
  from public.tickets t
  join public.ticket_projects p on p.id = t.project_id
  left join public.ticket_registrations r on r.ticket_id = t.id
  left join public.profiles owner_profile on owner_profile.id = t.owner_id
  where t.qr_token = p_qr_token
  for update of t;

  if not found then
    insert into public.ticket_scans(owner_id, ticket_id, scan_result)
    values (v_owner, null, 'invalid');
    return jsonb_build_object('result', 'invalid');
  end if;

  if v_ticket.owner_id <> v_owner then
    insert into public.ticket_scans(owner_id, ticket_id, scan_result)
    values (v_owner, v_ticket.id, 'not_owner');
    return jsonb_build_object('result', 'invalid');
  elsif v_ticket.status = 'cancelled' or v_ticket.project_status = 'cancelled' then
    v_result := 'cancelled';
  elsif v_ticket.status = 'used' then
    v_result := 'already_used';
  elsif v_ticket.project_status = 'paused' then
    v_result := 'project_paused';
  elsif v_ticket.expires_at <= v_scanned_at or v_ticket.status = 'expired' then
    update public.tickets set status = 'expired' where id = v_ticket.id and status = 'issued';
    v_result := 'expired';
  elsif v_ticket.full_name is null then
    v_result := 'not_registered';
  elsif v_ticket.status = 'issued' then
    update public.tickets
      set status = 'used', used_at = v_scanned_at
      where id = v_ticket.id and status = 'issued';
    v_result := 'valid';
  else
    v_result := 'invalid';
  end if;

  insert into public.ticket_scans(owner_id, ticket_id, scan_result, scanned_at)
  values (v_owner, v_ticket.id, v_result, v_scanned_at);

  return jsonb_build_object(
    'result', v_result,
    'ticket_number', v_ticket.ticket_number,
    'project_name', v_ticket.project_name,
    'project_type', v_ticket.project_type,
    'ticket_holder', v_ticket.full_name,
    'ticket_holder_phone', v_ticket.phone,
    'organiser_name', v_ticket.organiser_name,
    'expiry', v_ticket.expires_at,
    'used_at', case when v_result = 'valid' then v_scanned_at else v_ticket.used_at end
  );
end;
$$;

revoke all on function public.create_ticket_batch(text, text, jsonb, integer, timestamptz, text, text, boolean)
  from public, anon;
grant execute on function public.create_ticket_batch(text, text, jsonb, integer, timestamptz, text, text, boolean)
  to authenticated;

revoke all on function public.get_ticket_public_info(uuid) from public;
grant execute on function public.get_ticket_public_info(uuid) to anon, authenticated;

revoke all on function public.register_ticket(uuid, text, text) from public;
grant execute on function public.register_ticket(uuid, text, text) to anon, authenticated;

revoke all on function public.scan_ticket(uuid) from public, anon;
grant execute on function public.scan_ticket(uuid) to authenticated;

comment on table public.ticket_projects is
  'CTMarket Tickets event or transport batches. Separate from marketplace listings and orders.';
comment on table public.tickets is
  'Individually numbered tickets with unique QR tokens and one-way usage state.';
comment on table public.ticket_registrations is
  'Advance attendee/passenger registration. Client roles have read-only owner-scoped access.';
comment on table public.ticket_scans is
  'Append-only scanner result history, scoped to the scanning account.';
