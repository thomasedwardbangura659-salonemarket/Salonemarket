-- CITYMarket Tickets: founder-wide oversight and delegated worker tasks.
-- Additive only: no existing marketplace or ticket-holder records are deleted.

alter table public.ticket_projects
  add column if not exists status text not null default 'active'
  check (status in ('active', 'paused', 'cancelled'));

create index if not exists ticket_projects_status_created_idx
  on public.ticket_projects(status, created_at desc);

create table if not exists public.ticket_work_tasks (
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

create index if not exists ticket_work_tasks_assignee_idx
  on public.ticket_work_tasks(assigned_to, status, due_at);
create index if not exists ticket_work_tasks_created_idx
  on public.ticket_work_tasks(created_at desc);

drop trigger if exists ticket_work_tasks_set_updated_at on public.ticket_work_tasks;
create trigger ticket_work_tasks_set_updated_at
  before update on public.ticket_work_tasks
  for each row execute function public.set_updated_at();

alter table public.ticket_work_tasks enable row level security;
drop policy if exists ticket_work_tasks_assignee_select on public.ticket_work_tasks;
create policy ticket_work_tasks_assignee_select
  on public.ticket_work_tasks for select to authenticated
  using (
    public.is_founder()
    or (
      assigned_to = (select auth.uid())
      and exists (
        select 1 from public.staff_roles sr
        where sr.user_id = (select auth.uid())
          and sr.role in ('admin', 'staff', 'support')
      )
    )
  );

revoke all on public.ticket_work_tasks from anon, authenticated;
grant select on public.ticket_work_tasks to authenticated;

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
create or replace function public.admin_create_ticket_task(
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
  ) then
    raise exception 'Tasks can only be assigned to an appointed staff member.' using errcode = '22023';
  end if;

  insert into public.ticket_work_tasks (
    title, description, assigned_to, created_by, priority, due_at
  ) values (
    btrim(p_title), coalesce(p_description, ''), p_assigned_to,
    auth.uid(), p_priority, p_due_at
  ) returning id into v_task_id;

  return v_task_id;
end;
$$;

-- Founder can reassign or update task metadata/status at any time.
create or replace function public.admin_update_ticket_task(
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
  ) then
    raise exception 'Tasks can only be assigned to an appointed staff member.' using errcode = '22023';
  end if;

  update public.ticket_work_tasks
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
create or replace function public.worker_update_ticket_task(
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

  update public.ticket_work_tasks
  set status = p_status,
      worker_update = coalesce(p_update, ''),
      completed_at = case when p_status = 'completed' then now() else null end
  where id = p_task_id
    and assigned_to = auth.uid()
    and exists (
      select 1 from public.staff_roles sr
      where sr.user_id = auth.uid()
        and sr.role in ('admin', 'staff', 'support')
    );

  if not found then
    raise exception 'Task not found or not assigned to your account.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.admin_list_ticket_projects() from public, anon;
revoke all on function public.admin_set_ticket_project_status(uuid, text, text) from public, anon;
revoke all on function public.admin_create_ticket_task(text, text, uuid, text, timestamptz) from public, anon;
revoke all on function public.admin_update_ticket_task(uuid, text, text, uuid, text, text, timestamptz) from public, anon;
revoke all on function public.worker_update_ticket_task(uuid, text, text) from public, anon;

grant execute on function public.admin_list_ticket_projects() to authenticated, service_role;
grant execute on function public.admin_set_ticket_project_status(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_create_ticket_task(text, text, uuid, text, timestamptz) to authenticated, service_role;
grant execute on function public.admin_update_ticket_task(uuid, text, text, uuid, text, text, timestamptz) to authenticated, service_role;
grant execute on function public.worker_update_ticket_task(uuid, text, text) to authenticated, service_role;
