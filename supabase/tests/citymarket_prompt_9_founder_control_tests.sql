-- CITYMarket Prompt 9 founder administration and financial oversight checks.
-- Executed only in disposable PGlite security test database.
do $$
begin
  if not exists(select 1 from public.admin_permissions where code='financial_monitoring') then
    raise exception 'Prompt 9 financial monitoring permission is missing.';
  end if;
  if not exists(select 1 from public.admin_permissions where code='delivery_agent_oversight') then
    raise exception 'Prompt 9 delivery agent oversight permission is missing.';
  end if;
  if not has_function_privilege('authenticated','public.citymarket_founder_financial_overview()','EXECUTE') then
    raise exception 'Authenticated role must be able to call the founder-gated overview RPC.';
  end if;
  if has_function_privilege('anon','public.citymarket_founder_financial_overview()','EXECUTE') then
    raise exception 'Anonymous role must not call founder financial overview.';
  end if;
  if not has_function_privilege('authenticated','public.citymarket_founder_list_delivery_agents()','EXECUTE') then
    raise exception 'Authenticated role must be able to call the founder-gated agent list RPC.';
  end if;
  if has_function_privilege('anon','public.citymarket_founder_list_delivery_agents()','EXECUTE') then
    raise exception 'Anonymous role must not call founder agent list RPC.';
  end if;
  if not has_function_privilege('authenticated','public.citymarket_founder_set_delivery_agent_status(uuid,text,text)','EXECUTE') then
    raise exception 'Authenticated role must be able to call the founder-gated agent status RPC.';
  end if;
  if has_function_privilege('anon','public.citymarket_founder_set_delivery_agent_status(uuid,text,text)','EXECUTE') then
    raise exception 'Anonymous role must not call founder agent status RPC.';
  end if;
end;
$$;
select 8::integer as passed_checks;
