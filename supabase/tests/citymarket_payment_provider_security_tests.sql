-- CITYMarket Prompt 8 payment architecture schema and access checks.
-- Runs only in the disposable PGlite database.
set request.jwt.claim.role = 'service_role';

do $$
declare
  v_count integer;
  v_failed boolean := false;
begin
  if not (select relrowsecurity from pg_class where oid='public.citymarket_payment_intents'::regclass) then
    raise exception 'Payment intents must have RLS enabled.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.citymarket_payment_provider_events'::regclass) then
    raise exception 'Provider events must have RLS enabled.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.citymarket_payment_reconciliation_items'::regclass) then
    raise exception 'Reconciliation items must have RLS enabled.';
  end if;
  if has_table_privilege('anon','public.citymarket_payment_intents','select')
     or has_table_privilege('authenticated','public.citymarket_payment_intents','select')
     or has_table_privilege('authenticated','public.citymarket_payment_provider_events','select')
     or has_table_privilege('authenticated','public.citymarket_payment_reconciliation_items','select') then
    raise exception 'Public or authenticated roles must not read payment provider records.';
  end if;
  if not has_table_privilege('service_role','public.citymarket_payment_intents','insert')
     or not has_table_privilege('service_role','public.citymarket_payment_intents','update') then
    raise exception 'Service role must be able to create and transition test payment intents.';
  end if;
  if has_table_privilege('service_role','public.citymarket_payment_intents','delete') then
    raise exception 'Service role must not delete payment intents.';
  end if;
  if has_table_privilege('service_role','public.citymarket_payment_provider_events','delete')
     or has_table_privilege('service_role','public.citymarket_payment_reconciliation_items','update') then
    raise exception 'Provider event receipts and reconciliation evidence must not be deleted or rewritten.';
  end if;
  select count(*) into v_count from pg_constraint
    where conrelid='public.citymarket_payment_intents'::regclass
      and pg_get_constraintdef(oid) ilike '%environment = ''test''%';
  if v_count <> 1 then raise exception 'Payment intents must enforce test-only environment.'; end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.citymarket_payment_intents'::regclass
      and tgname='citymarket_payment_intents_guard' and not tgisinternal) then
    raise exception 'Payment intent state and identity guard trigger is missing.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.citymarket_payment_intents'::regclass
      and tgname='citymarket_payment_intents_validate_insert' and not tgisinternal) then
    raise exception 'Payment intent order ownership and amount validation trigger is missing.';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public'
      and indexname='citymarket_payment_intents_one_open_per_order') then
    raise exception 'One-active-or-successful-payment-per-order index is missing.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.citymarket_payment_provider_events'::regclass
      and tgname='citymarket_payment_provider_events_guard' and not tgisinternal) then
    raise exception 'Provider event immutability guard trigger is missing.';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public'
      and indexname='citymarket_payment_provider_events_intent_idx') then
    raise exception 'Provider event lookup index is missing.';
  end if;
end;
$$;

select 10::integer as passed_checks;
