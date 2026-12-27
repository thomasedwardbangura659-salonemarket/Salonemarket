-- CITYMarket ticket owner and worker task security regression checks.
-- Executed only inside the ephemeral PGlite database; all changes roll back.

begin;
create temporary table _ticket_owner_test_results(label text not null);

do $$
declare
  v_table text;
  v_fn regprocedure;
  v_cfg text[];
begin
  foreach v_table in array array['platform_tasks'] loop
    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = v_table
        and c.relkind = 'r' and c.relrowsecurity
    ) then
      raise exception 'FAIL: RLS missing on public.%', v_table;
    end if;
    insert into _ticket_owner_test_results values ('RLS enabled: ' || v_table);
  end loop;

  if has_table_privilege('anon', 'public.platform_tasks', 'select')
     or has_table_privilege('authenticated', 'public.platform_tasks', 'insert')
     or has_table_privilege('authenticated', 'public.platform_tasks', 'update')
     or has_table_privilege('authenticated', 'public.platform_tasks', 'delete') then
    raise exception 'FAIL: direct worker task table access is too broad';
  end if;
  if not has_table_privilege('authenticated', 'public.platform_tasks', 'select') then
    raise exception 'FAIL: authenticated workers cannot read their assigned tasks';
  end if;
  insert into _ticket_owner_test_results values ('worker task table is read-only to clients');

  foreach v_fn in array array[
    'public.prevent_duplicate_ticket_project()'::regprocedure,
      'public.admin_list_ticket_projects()'::regprocedure,
    'public.admin_get_ticket_batch_print_data(uuid)'::regprocedure,
    'public.admin_get_ticket_batch_details(uuid)'::regprocedure,
    'public.cancel_ticket(uuid,text)'::regprocedure,
    'public.admin_set_ticket_project_status(uuid,text,text)'::regprocedure,
    'public.admin_create_platform_task(text,text,uuid,text,timestamp with time zone)'::regprocedure,
    'public.admin_update_platform_task(uuid,text,text,uuid,text,text,timestamp with time zone)'::regprocedure,
    'public.worker_update_platform_task(uuid,text,text)'::regprocedure
  ] loop
    select p.proconfig into v_cfg from pg_proc p where p.oid = v_fn;
    if not coalesce(v_cfg @> array['search_path=""'], false) then
      raise exception 'FAIL: RPC % lacks fixed empty search_path', v_fn;
    end if;
    if not (select prosecdef from pg_proc where oid = v_fn) then
      raise exception 'FAIL: RPC % must be SECURITY DEFINER', v_fn;
    end if;
    insert into _ticket_owner_test_results values ('secure definer and fixed search_path: ' || v_fn::text);
  end loop;

  if exists (
    select 1
    from pg_proc p,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid in (
      'public.prevent_duplicate_ticket_project()'::regprocedure,
      'public.admin_list_ticket_projects()'::regprocedure,
      'public.admin_get_ticket_batch_print_data(uuid)'::regprocedure,
      'public.admin_get_ticket_batch_details(uuid)'::regprocedure,
      'public.cancel_ticket(uuid,text)'::regprocedure,
      'public.admin_set_ticket_project_status(uuid,text,text)'::regprocedure,
      'public.admin_create_platform_task(text,text,uuid,text,timestamp with time zone)'::regprocedure,
      'public.admin_update_platform_task(uuid,text,text,uuid,text,text,timestamp with time zone)'::regprocedure,
      'public.worker_update_platform_task(uuid,text,text)'::regprocedure
    )
      and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'FAIL: privileged ticket admin RPCs retain PUBLIC execute grants';
  end if;
  if has_function_privilege('anon', 'public.prevent_duplicate_ticket_project()', 'execute')
     or has_function_privilege('anon', 'public.admin_list_ticket_projects()', 'execute')
     or has_function_privilege('anon', 'public.admin_get_ticket_batch_print_data(uuid)', 'execute')
     or has_function_privilege('anon', 'public.admin_get_ticket_batch_details(uuid)', 'execute')
     or has_function_privilege('anon', 'public.cancel_ticket(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.admin_set_ticket_project_status(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.admin_create_platform_task(text,text,uuid,text,timestamp with time zone)', 'execute')
     or has_function_privilege('anon', 'public.admin_update_platform_task(uuid,text,text,uuid,text,text,timestamp with time zone)', 'execute')
     or has_function_privilege('anon', 'public.worker_update_platform_task(uuid,text,text)', 'execute') then
    raise exception 'FAIL: anonymous users can execute private ticket administration RPCs';
  end if;
  insert into _ticket_owner_test_results values ('private ticket administration RPCs are not public');

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.ticket_projects'::regclass
      and tgname = 'ticket_projects_prevent_duplicate_name'
      and not tgisinternal
  ) then
    raise exception 'FAIL: duplicate ticket batch name guard trigger is missing';
  end if;
  insert into _ticket_owner_test_results values ('active ticket batch duplicate-name guard exists');

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.platform_tasks'::regclass
      and conname = 'platform_tasks_status_check'
  ) then
    raise exception 'FAIL: task status constraint missing';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.platform_tasks'::regclass
      and conname = 'platform_tasks_priority_check'
  ) then
    raise exception 'FAIL: task priority constraint missing';
  end if;
  insert into _ticket_owner_test_results values ('task status and priority values constrained');
end;
$$;

select count(*)::integer as passed_checks from _ticket_owner_test_results;
rollback;
