-- CITYMarket Prompt 9 founder finance and delivery-agent access regression checks.
-- Runs only in the disposable PGlite database created by run-sql-tests.mjs.

do $$
declare
  v_founder uuid := '90000000-0000-4000-8000-000000000009';
  v_staff uuid := '90000000-0000-4000-8000-000000000010';
  v_result jsonb;
  v_failed boolean;
begin
  insert into auth.users(id,email) values
    (v_founder,'prompt9-founder@example.invalid'),
    (v_staff,'prompt9-staff@example.invalid');
  insert into public.staff_roles(user_id,role,created_by)
  values(v_founder,'founder',v_founder);

  if not (select relrowsecurity from pg_class where oid='public.seller_delivery_agents'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.financial_accounts'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.financial_transactions'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.financial_ledger_entries'::regclass) then
    raise exception 'Prompt 9 protected tables must retain RLS.';
  end if;

  if has_table_privilege('anon','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.financial_accounts','select')
     or has_table_privilege('authenticated','public.financial_transactions','select')
     or has_table_privilege('authenticated','public.financial_ledger_entries','select') then
    raise exception 'App roles have direct access to founder-only delivery or financial tables.';
  end if;

  if has_function_privilege('anon','public.citymarket_founder_financial_overview()','execute')
     or has_function_privilege('anon','public.citymarket_founder_list_delivery_agents()','execute')
     or has_function_privilege('anon','public.citymarket_founder_set_delivery_agent_status(uuid,text,text)','execute') then
    raise exception 'Anonymous role can execute a founder-only RPC.';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated')::text,false);
  v_failed := false;
  begin
    perform public.citymarket_founder_financial_overview();
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'Non-founder staff accessed financial overview.'; end if;

  v_failed := false;
  begin
    perform * from public.citymarket_founder_list_delivery_agents();
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'Non-founder staff accessed delivery-agent directory.'; end if;

  v_failed := false;
  begin
    perform public.citymarket_founder_set_delivery_agent_status(
      '90000000-0000-4000-8000-000000000099','suspended','Test access denial reason'
    );
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'Non-founder staff changed delivery-agent status.'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_founder,'role','authenticated')::text,false);
  v_result := public.citymarket_founder_financial_overview();
  if coalesce((v_result->>'is_simulated')::boolean,false) is not true
     or v_result->>'currency' <> 'SLE' then
    raise exception 'Founder financial overview did not identify simulated SLE values.';
  end if;
  if (select count(*) from public.citymarket_founder_list_delivery_agents()) <> 1 then
    raise exception 'Founder delivery-agent directory did not return the existing isolated fixture.';
  end if;

  v_failed := false;
  begin
    perform public.citymarket_founder_set_delivery_agent_status(
      '90000000-0000-4000-8000-000000000099','suspended','Test missing agent handling'
    );
  exception when no_data_found then v_failed := true;
  end;
  if not v_failed then raise exception 'Founder status action did not reject a missing agent.'; end if;
end;
$$;

select 12::integer as passed_checks;
