-- CITYMarket Prompt 6 delivery pricing and allocation regression checks.
-- Runs only in the disposable PGlite database created by run-sql-tests.mjs.
set request.jwt.claim.role = 'service_role';

do $$
declare
  v_row record;
  v_total numeric(14,2);
  v_failed boolean := false;
begin
  select * into v_row from public.citymarket_calculate_delivery_allocation(100.00);
  if v_row.agent_percent <> 70 or v_row.agent_amount <> 70
     or v_row.platform_percent <> 10 or v_row.platform_amount <> 10
     or v_row.tax_percent <> 5 or v_row.provisional_tax_amount <> 5
     or v_row.unallocated_percent <> 15 or v_row.unallocated_amount <> 15 then
    raise exception 'SLE 100 delivery allocation does not match the Prompt 6 rule.';
  end if;

  select * into v_row from public.citymarket_calculate_delivery_allocation(17.35);
  v_total := v_row.agent_amount + v_row.platform_amount
    + v_row.provisional_tax_amount + v_row.unallocated_amount;
  if v_total <> 17.35 then
    raise exception 'Rounded allocations do not reconcile exactly to the delivery fee.';
  end if;

  select * into v_row from public.citymarket_calculate_delivery_allocation(0);
  if v_row.agent_amount <> 0 or v_row.platform_amount <> 0
     or v_row.provisional_tax_amount <> 0 or v_row.unallocated_amount <> 0 then
    raise exception 'Zero delivery fee must allocate zero to every bucket.';
  end if;

  perform public.citymarket_update_delivery_tax_percent(7.50);
  select * into v_row from public.citymarket_calculate_delivery_allocation(100);
  if v_row.tax_percent <> 7.50 or v_row.provisional_tax_amount <> 7.50
     or v_row.unallocated_percent <> 12.50 or v_row.unallocated_amount <> 12.50 then
    raise exception 'Configurable provisional tax percentage did not recalculate the residual.';
  end if;
  perform public.citymarket_update_delivery_tax_percent(5.00);

  v_failed := false;
  begin
    perform * from public.citymarket_calculate_delivery_allocation(-1);
  exception when others then v_failed := true;
  end;
  if not v_failed then raise exception 'Negative delivery fee was accepted.'; end if;

  if not has_function_privilege('service_role','public.citymarket_calculate_delivery_allocation(numeric)','execute')
     or has_function_privilege('authenticated','public.citymarket_calculate_delivery_allocation(numeric)','execute')
     or has_function_privilege('anon','public.citymarket_calculate_delivery_allocation(numeric)','execute') then
    raise exception 'Allocation calculation RPC grants are unsafe.';
  end if;

  if not has_function_privilege('authenticated','public.seller_set_delivery_fee(numeric)','execute')
     or has_function_privilege('anon','public.seller_set_delivery_fee(numeric)','execute')
     or not has_function_privilege('authenticated','public.seller_get_delivery_fee()','execute')
     or has_function_privilege('anon','public.seller_get_delivery_fee()','execute')
     or not has_function_privilege('authenticated','public.citymarket_get_delivery_allocation_rules()','execute')
     or has_function_privilege('anon','public.citymarket_get_delivery_allocation_rules()','execute')
     or not has_function_privilege('authenticated','public.checkout_get_delivery_fee(uuid)','execute')
     or has_function_privilege('anon','public.checkout_get_delivery_fee(uuid)','execute') then
    raise exception 'Seller pricing or buyer quote RPC grants are unsafe.';
  end if;

  if not (select relrowsecurity from pg_class where oid='public.seller_delivery_pricing'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.citymarket_delivery_allocation_rules'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.order_delivery_fee_allocations'::regclass)
     or has_table_privilege('authenticated','public.seller_delivery_pricing','select')
     or has_table_privilege('authenticated','public.order_delivery_fee_allocations','select') then
    raise exception 'Delivery pricing or allocation tables are not private.';
  end if;

  if not exists(select 1 from pg_trigger where tgname='orders_apply_seller_delivery_fee' and not tgisinternal)
     or not exists(select 1 from pg_trigger where tgname='orders_snapshot_delivery_fee_allocation' and not tgisinternal) then
    raise exception 'Order delivery fee snapshot triggers are missing.';
  end if;

  if not has_function_privilege('authenticated',
    'public.place_order_with_delivery_fee(jsonb,text,text,uuid,uuid,text,text,uuid,numeric)','execute')
     or has_function_privilege('anon',
    'public.place_order_with_delivery_fee(jsonb,text,text,uuid,uuid,text,text,uuid,numeric)','execute') then
    raise exception 'Quote-bound checkout RPC grants are unsafe.';
  end if;
end;
$$;

select 9::integer as passed_checks;
