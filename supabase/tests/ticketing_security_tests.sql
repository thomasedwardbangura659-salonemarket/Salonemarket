-- CTMarket Tickets security regression checks.
-- Runs only in the ephemeral PGlite test database; no production data is touched.

begin;

create temporary table _ticket_test_results (label text not null);

do $$
declare
  v_table text;
  v_oid oid;
  v_cfg text[];
begin
  foreach v_table in array array[
    'ticket_projects', 'tickets', 'ticket_registrations', 'ticket_scans'
  ] loop
    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = v_table
        and c.relkind = 'r' and c.relrowsecurity
    ) then
      raise exception 'FAIL: RLS is not enabled on public.%', v_table;
    end if;
    insert into _ticket_test_results values ('RLS enabled: ' || v_table);
  end loop;

  if has_table_privilege('anon', 'public.tickets', 'select')
     or has_table_privilege('anon', 'public.tickets', 'insert')
     or has_table_privilege('authenticated', 'public.tickets', 'insert')
     or has_table_privilege('authenticated', 'public.tickets', 'update')
     or has_table_privilege('authenticated', 'public.tickets', 'delete') then
    raise exception 'FAIL: direct ticket table access is too broad';
  end if;
  insert into _ticket_test_results values ('ticket table writes and anonymous reads denied');

  if not has_table_privilege('authenticated', 'public.tickets', 'select')
     or not has_table_privilege('authenticated', 'public.ticket_projects', 'select')
     or not has_table_privilege('authenticated', 'public.ticket_registrations', 'select')
     or not has_table_privilege('authenticated', 'public.ticket_scans', 'select') then
    raise exception 'FAIL: authenticated owner dashboard read grants are missing';
  end if;
  insert into _ticket_test_results values ('authenticated read grants exist');

  foreach v_oid in array array[
    'public.create_ticket_batch(text,text,jsonb,integer,timestamp with time zone,text,text,boolean)'::regprocedure::oid,
    'public.get_ticket_public_info(uuid)'::regprocedure::oid,
    'public.register_ticket(uuid,text,text)'::regprocedure::oid,
    'public.scan_ticket(uuid)'::regprocedure::oid
  ] loop
    select p.proconfig into v_cfg from pg_proc p where p.oid = v_oid;
    if not coalesce(v_cfg @> array['search_path=""'], false) then
      raise exception 'FAIL: ticket security-definer function % lacks fixed empty search_path', v_oid::regprocedure;
    end if;
    if not (select prosecdef from pg_proc where oid = v_oid) then
      raise exception 'FAIL: ticket RPC % must be SECURITY DEFINER', v_oid::regprocedure;
    end if;
    insert into _ticket_test_results values ('fixed search_path and SECURITY DEFINER: ' || v_oid::regprocedure::text);
  end loop;

  if exists (
    select 1
    from pg_proc p,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid in (
      'public.create_ticket_batch(text,text,jsonb,integer,timestamp with time zone,text,text,boolean)'::regprocedure,
      'public.get_ticket_public_info(uuid)'::regprocedure,
      'public.register_ticket(uuid,text,text)'::regprocedure,
      'public.scan_ticket(uuid)'::regprocedure
    )
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'FAIL: ticket RPCs must not retain PUBLIC execute grants';
  end if;
  if has_function_privilege('anon', 'public.create_ticket_batch(text,text,jsonb,integer,timestamp with time zone,text,text,boolean)', 'execute')
     or has_function_privilege('anon', 'public.scan_ticket(uuid)', 'execute') then
    raise exception 'FAIL: anonymous ticket creation or scanning is allowed';
  end if;
  if not has_function_privilege('authenticated', 'public.create_ticket_batch(text,text,jsonb,integer,timestamp with time zone,text,text,boolean)', 'execute')
     or not has_function_privilege('anon', 'public.get_ticket_public_info(uuid)', 'execute')
     or not has_function_privilege('anon', 'public.register_ticket(uuid,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.scan_ticket(uuid)', 'execute') then
    raise exception 'FAIL: required ticket RPC execute grants are missing';
  end if;
  insert into _ticket_test_results values ('ticket RPC execute grants are correctly scoped');

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ticket_registrations'::regclass
      and contype = 'u'
      and conkey = array[(select attnum from pg_attribute where attrelid = 'public.ticket_registrations'::regclass and attname = 'ticket_id')]::smallint[]
  ) then
    raise exception 'FAIL: each ticket must have at most one registration';
  end if;
  insert into _ticket_test_results values ('one permanent registration per ticket enforced');

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tickets'::regclass
      and conname = 'tickets_used_at_consistency'
  ) then
    raise exception 'FAIL: used ticket timestamp consistency constraint missing';
  end if;
  insert into _ticket_test_results values ('used ticket state consistency enforced');

  if not exists (
    select 1 from storage.buckets
    where id = 'citymarket-ticket-artwork'
      and public = false
      and file_size_limit = 5242880
      and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'FAIL: ticket artwork bucket must be private and restricted to supported images up to 5 MB';
  end if;
  insert into _ticket_test_results values ('private ticket artwork bucket and upload restrictions enforced');

  foreach v_table in array array[
    'citymarket_ticket_artwork_select',
    'citymarket_ticket_artwork_insert',
    'citymarket_ticket_artwork_update'
  ] loop
    if not exists (
      select 1 from pg_policies
      where schemaname = 'storage'
        and tablename = 'objects'
        and policyname = v_table
    ) then
      raise exception 'FAIL: ticket artwork storage policy % is missing', v_table;
    end if;
    insert into _ticket_test_results values ('artwork storage policy exists: ' || v_table);
  end loop;

  if not has_function_privilege('authenticated', 'public.set_ticket_artwork(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.set_ticket_artwork(uuid,text)', 'execute') then
    raise exception 'FAIL: ticket artwork RPC execute grants are not correctly scoped';
  end if;
  select p.proconfig into v_cfg
  from pg_proc p
  where p.oid = 'public.set_ticket_artwork(uuid,text)'::regprocedure;
  if not coalesce(v_cfg @> array['search_path=""'], false)
     or not (select prosecdef from pg_proc where oid = 'public.set_ticket_artwork(uuid,text)'::regprocedure) then
    raise exception 'FAIL: ticket artwork RPC must be SECURITY DEFINER with fixed empty search_path';
  end if;
  insert into _ticket_test_results values ('ticket artwork RPC is secured and authenticated-only');

end;
$$;


select count(*)::integer as passed_checks from _ticket_test_results;

rollback;
