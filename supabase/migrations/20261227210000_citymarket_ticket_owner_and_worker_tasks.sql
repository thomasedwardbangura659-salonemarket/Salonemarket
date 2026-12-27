-- CITYMarket Tickets: founder-wide oversight and delegated worker tasks.
-- Additive only: no existing marketplace or ticket-holder records are deleted.

alter table public.ticket_projects
  add column if not exists status text not null default 'active'
  check (status in ('active', 'paused', 'cancelled'));


-- Reject normalized duplicate names for the same organiser and ticket type
-- while a prior batch is active and not yet expired. Cancelled/expired batches
-- do not block a future edition of the same event or route.
create or replace function public.prevent_duplicate_ticket_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $duplicate$
declare
  v_name_key text;
begin
  v_name_key := lower(regexp_replace(btrim(coalesce(new.project_name, '')), '[^a-zA-Z0-9]+', '', 'g'));
  if v_name_key = '' then
    raise exception 'Enter a valid ticket batch name.';
  end if;

  if exists (
    select 1
    from public.ticket_projects p
    where p.owner_id = new.owner_id
      and p.project_type = new.project_type
      and p.status in ('active', 'paused')
      and p.expires_at > now()
      and lower(regexp_replace(btrim(p.project_name), '[^a-zA-Z0-9]+', '', 'g')) = v_name_key
  ) then
    raise exception 'You already have an active ticket batch with this name. Use a different name or finish the existing batch.';
  end if;

  return new;
end;
$duplicate$;

revoke all on function public.prevent_duplicate_ticket_project() from public, anon, authenticated;
drop trigger if exists ticket_projects_prevent_duplicate_name on public.ticket_projects;
create trigger ticket_projects_prevent_duplicate_name
  before insert on public.ticket_projects
  for each row execute function public.prevent_duplicate_ticket_project();

create index if not exists ticket_projects_status_created_idx
  on public.ticket_projects(status, created_at desc);

create table if not exists public.platform_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text not null default '' check (char_length(description) <= 3000),
  assigned_to uuid not null references auth.users(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'assigned'
    check (status in ('assigned', 'in_progress', 'blocked', 'completed')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  worker_update text not null default '' check (char_length(worker_update) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists platform_tasks_assignee_idx
  on public.platform_tasks(assigned_to, status, due_at);
create index if not exists platform_tasks_created_idx
  on public.platform_tasks(created_at desc);

drop trigger if exists platform_tasks_set_updated_at on public.platform_tasks;
create trigger platform_tasks_set_updated_at
  before update on public.platform_tasks
  for each row execute function public.set_updated_at();

alter table public.platform_tasks enable row level security;
drop policy if exists platform_tasks_assignee_select on public.platform_tasks;
create policy platform_tasks_assignee_select
  on public.platform_tasks for select to authenticated
  using (
    public.is_founder()
    or (
      assigned_to = (select auth.uid())
      and public.current_staff_roles() && array['admin', 'staff', 'support']::text[]
      and not public.account_is_suspended((select auth.uid()))
    )
  );

revoke all on public.platform_tasks from anon, authenticated;
grant select on public.platform_tasks to authenticated;

-- Founder-only overview across every organiser's ticket batches.
create or replace function public.admin_list_ticket_projects()
returns table (
  project_id uuid,
  owner_id uuid,
  owner_email text,
  owner_name text,
  project_type text,
  project_name text,
  requested_quantity integer,
  expires_at timestamptz,
  project_status text,
  created_at timestamptz,
  issued_count bigint,
  registered_count bigint,
  used_count bigint,
  cancelled_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.owner_id,
    coalesce(pr.email, ''),
    coalesce(pr.full_name, ''),
    p.project_type,
    p.project_name,
    p.requested_quantity,
    p.expires_at,
    p.status,
    p.created_at,
    count(t.id) filter (where t.status = 'issued'),
    count(r.id),
    count(t.id) filter (where t.status = 'used'),
    count(t.id) filter (where t.status = 'cancelled')
  from public.ticket_projects p
  left join public.profiles pr on pr.id = p.owner_id
  left join public.tickets t on t.project_id = p.id
  left join public.ticket_registrations r on r.ticket_id = t.id
  group by p.id, pr.email, pr.full_name
  order by p.created_at desc;
end;
$$;

-- Founder can pause, resume or cancel an entire batch. Used tickets are never
-- changed retroactively; all remaining issued tickets are cancelled together.
create or replace function public.admin_set_ticket_project_status(
  p_project_id uuid,
  p_status text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_status not in ('active', 'paused', 'cancelled') then
    raise exception 'Invalid ticket project status.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Reason is too long.' using errcode = '22023';
  end if;

  update public.ticket_projects
  set status = p_status,
      updated_at = now()
  where id = p_project_id;

  if not found then
    raise exception 'Ticket batch not found.' using errcode = 'P0002';
  end if;

  if p_status = 'cancelled' then
    update public.tickets
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = nullif(btrim(coalesce(p_reason, '')), '')
    where project_id = p_project_id
      and status in ('issued', 'expired');
  elsif p_status = 'active' then
    -- Resuming a batch never resurrects tickets that have expired or been cancelled.
    update public.tickets
    set status = 'expired'
    where project_id = p_project_id
      and status = 'issued'
      and exists (
        select 1 from public.ticket_projects p
        where p.id = p_project_id and p.expires_at <= now()
      );
  end if;
end;
$$;

-- Founder creates and assigns work only to existing CITYMarket staff accounts.
create or replace function public.admin_create_platform_task(
  p_title text,
  p_description text,
  p_assigned_to uuid,
  p_priority text default 'normal',
  p_due_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task_id uuid;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 160 then
    raise exception 'Enter a task title.' using errcode = '22023';
  end if;
  if p_description is not null and char_length(p_description) > 3000 then
    raise exception 'Task description is too long.' using errcode = '22023';
  end if;
  if p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose a valid task priority.' using errcode = '22023';
  end if;
  if p_assigned_to is null or not exists (
    select 1 from public.staff_roles sr
    where sr.user_id = p_assigned_to
      and sr.role in ('admin', 'staff', 'support')
  ) or public.account_suspended_flag(p_assigned_to) then
    raise exception 'Tasks can only be assigned to an appointed staff member.' using errcode = '22023';
  end if;

  insert into public.platform_tasks (
    title, description, assigned_to, created_by, priority, due_at
  ) values (
    btrim(p_title), coalesce(p_description, ''), p_assigned_to,
    auth.uid(), p_priority, p_due_at
  ) returning id into v_task_id;

  return v_task_id;
end;
$$;

-- Founder can reassign or update task metadata/status at any time.
create or replace function public.admin_update_platform_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_assigned_to uuid,
  p_status text,
  p_priority text,
  p_due_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 160
     or char_length(coalesce(p_description, '')) > 3000
     or p_status not in ('assigned', 'in_progress', 'blocked', 'completed')
     or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Invalid task details.' using errcode = '22023';
  end if;
  if p_assigned_to is null or not exists (
    select 1 from public.staff_roles sr
    where sr.user_id = p_assigned_to
      and sr.role in ('admin', 'staff', 'support')
  ) or public.account_suspended_flag(p_assigned_to) then
    raise exception 'Tasks can only be assigned to an appointed staff member.' using errcode = '22023';
  end if;

  update public.platform_tasks
  set title = btrim(p_title),
      description = coalesce(p_description, ''),
      assigned_to = p_assigned_to,
      status = p_status,
      priority = p_priority,
      due_at = p_due_at,
      completed_at = case when p_status = 'completed' then coalesce(completed_at, now()) else null end
  where id = p_task_id;

  if not found then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
end;
$$;

-- A worker can update progress only on a task assigned to their own account.
create or replace function public.worker_update_platform_task(
  p_task_id uuid,
  p_status text,
  p_update text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;
  if p_status not in ('in_progress', 'blocked', 'completed') then
    raise exception 'Choose a valid task status.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_update, '')) > 2000 then
    raise exception 'Progress update is too long.' using errcode = '22023';
  end if;

  update public.platform_tasks
  set status = p_status,
      worker_update = coalesce(p_update, ''),
      completed_at = case when p_status = 'completed' then now() else null end
  where id = p_task_id
    and assigned_to = auth.uid()
    and exists (
      select 1 from public.staff_roles sr
      where sr.user_id = auth.uid()
        and sr.role in ('admin', 'staff', 'support')
    )
    and not public.account_suspended_flag(auth.uid());

  if not found then
    raise exception 'Task not found or not assigned to your account.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.admin_list_ticket_projects() from public, anon;
revoke all on function public.admin_set_ticket_project_status(uuid, text, text) from public, anon;
revoke all on function public.admin_create_platform_task(text, text, uuid, text, timestamptz) from public, anon;
revoke all on function public.admin_update_platform_task(uuid, text, text, uuid, text, text, timestamptz) from public, anon;
revoke all on function public.worker_update_platform_task(uuid, text, text) from public, anon;

grant execute on function public.admin_list_ticket_projects() to authenticated, service_role;
grant execute on function public.admin_set_ticket_project_status(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_create_platform_task(text, text, uuid, text, timestamptz) to authenticated, service_role;
grant execute on function public.admin_update_platform_task(uuid, text, text, uuid, text, text, timestamptz) to authenticated, service_role;
grant execute on function public.worker_update_platform_task(uuid, text, text) to authenticated, service_role;

-- Founder can retrieve the private QR tokens for any batch to create a controlled
-- owner-side print/PDF copy. This function never exposes the tokens publicly.
create or replace function public.admin_get_ticket_batch_print_data(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project record;
  v_tickets jsonb;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select p.id, p.owner_id, p.project_type, p.project_name, p.details,
         p.design_key, p.background_color, p.has_back_design,
         p.requested_quantity, p.expires_at, p.status
  into v_project
  from public.ticket_projects p
  where p.id = p_project_id;

  if not found then
    raise exception 'Ticket batch not found.' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'ticket_number', t.ticket_number,
    'qr_token', t.qr_token,
    'status', t.status
  ) order by t.ticket_number), '[]'::jsonb)
  into v_tickets
  from public.tickets t
  where t.project_id = p_project_id;

  return jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_project.id,
      'owner_id', v_project.owner_id,
      'project_type', v_project.project_type,
      'project_name', v_project.project_name,
      'details', v_project.details,
      'design_key', v_project.design_key,
      'background_color', v_project.background_color,
      'has_back_design', v_project.has_back_design,
      'requested_quantity', v_project.requested_quantity,
      'expires_at', v_project.expires_at,
      'status', v_project.status
    ),
    'tickets', v_tickets
  );
end;
$$;

revoke all on function public.admin_get_ticket_batch_print_data(uuid) from public, anon;
grant execute on function public.admin_get_ticket_batch_print_data(uuid) to authenticated, service_role;

-- Ticket owner or founder can cancel an individual ticket. Used tickets are
-- immutable so admission history cannot be rewritten after acceptance.
create or replace function public.cancel_ticket(
  p_ticket_id uuid,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket record;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Cancellation reason is too long.' using errcode = '22023';
  end if;

  select t.owner_id, t.status
  into v_ticket
  from public.tickets t
  where t.id = p_ticket_id
  for update;

  if not found then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  if v_ticket.owner_id <> auth.uid() and not public.is_founder() then
    raise exception 'You can only cancel tickets you manage.' using errcode = '42501';
  end if;
  if v_ticket.status = 'used' then
    raise exception 'A used ticket cannot be cancelled or altered.';
  end if;
  if v_ticket.status = 'cancelled' then
    raise exception 'This ticket is already cancelled.';
  end if;

  update public.tickets
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = nullif(btrim(coalesce(p_reason, '')), '')
  where id = p_ticket_id;
end;
$$;

-- Founder-only ticket and registration detail view for platform-wide support.
create or replace function public.admin_get_ticket_batch_details(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project jsonb;
  v_tickets jsonb;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', p.id, 'owner_id', p.owner_id, 'project_type', p.project_type,
    'project_name', p.project_name, 'details', p.details,
    'design_key', p.design_key, 'background_color', p.background_color,
    'has_back_design', p.has_back_design, 'requested_quantity', p.requested_quantity,
    'expires_at', p.expires_at, 'status', p.status, 'created_at', p.created_at
  )
  into v_project
  from public.ticket_projects p
  where p.id = p_project_id;

  if v_project is null then
    raise exception 'Ticket batch not found.' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'ticket_number', t.ticket_number,
    'status', t.status,
    'created_at', t.created_at,
    'used_at', t.used_at,
    'cancelled_at', t.cancelled_at,
    'cancellation_reason', t.cancellation_reason,
    'registrant_name', r.full_name,
    'registrant_phone', r.phone,
    'registered_at', r.registered_at,
    'scan_count', (select count(*) from public.ticket_scans s where s.ticket_id = t.id),
    'last_scanned_at', (select max(s.scanned_at) from public.ticket_scans s where s.ticket_id = t.id)
  ) order by t.ticket_number), '[]'::jsonb)
  into v_tickets
  from public.tickets t
  left join public.ticket_registrations r on r.ticket_id = t.id
  where t.project_id = p_project_id;

  return jsonb_build_object('project', v_project, 'tickets', v_tickets);
end;
$$;

revoke all on function public.cancel_ticket(uuid, text) from public, anon;
revoke all on function public.admin_get_ticket_batch_details(uuid) from public, anon;
grant execute on function public.cancel_ticket(uuid, text) to authenticated, service_role;
grant execute on function public.admin_get_ticket_batch_details(uuid) to authenticated, service_role;
