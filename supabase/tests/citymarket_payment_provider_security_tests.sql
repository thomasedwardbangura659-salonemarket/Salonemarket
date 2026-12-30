do $$
declare
  v_count integer := 0;
  v_definition text;
begin
  if to_regclass('public.payment_provider_attempts') is null
     or to_regclass('public.payment_provider_webhook_events') is null
     or to_regclass('public.payment_provider_refund_requests') is null then
    raise exception 'Prompt 8 payment provider tables are missing';
  end if;
  v_count := v_count + 1;

  if not (select relrowsecurity from pg_class where oid='public.payment_provider_attempts'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.payment_provider_webhook_events'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.payment_provider_refund_requests'::regclass) then
    raise exception 'Prompt 8 provider tables must have RLS enabled';
  end if;
  v_count := v_count + 1;

  if has_table_privilege('anon','public.payment_provider_attempts','SELECT')
     or has_table_privilege('authenticated','public.payment_provider_attempts','SELECT')
     or has_table_privilege('anon','public.payment_provider_webhook_events','INSERT')
     or has_table_privilege('authenticated','public.payment_provider_refund_requests','UPDATE') then
    raise exception 'Untrusted roles have provider payment table privileges';
  end if;
  v_count := v_count + 1;

  if not has_table_privilege('service_role','public.payment_provider_attempts','INSERT')
     or not has_table_privilege('service_role','public.payment_provider_webhook_events','INSERT')
     or not has_table_privilege('service_role','public.payment_provider_refund_requests','INSERT') then
    raise exception 'Trusted service role is missing provider workflow privileges';
  end if;
  v_count := v_count + 1;

  select pg_get_constraintdef(oid) into v_definition
    from pg_constraint
    where conrelid='public.payment_provider_attempts'::regclass
      and conname='payment_provider_attempts_environment_check';
  if v_definition is null or position('test' in v_definition)=0 then
    raise exception 'Payment attempts must be restricted to test environment';
  end if;
  v_count := v_count + 1;

  select pg_get_constraintdef(oid) into v_definition
    from pg_constraint
    where conrelid='public.payment_provider_webhook_events'::regclass
      and conname='payment_provider_webhook_events_signature_verified_check';
  if v_definition is null or position('true' in v_definition)=0 then
    raise exception 'Webhook inbox must reject unverified events';
  end if;
  v_count := v_count + 1;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.payment_provider_webhook_events'::regclass
      and contype='u'
      and pg_get_constraintdef(oid) like '%provider_code, environment, provider_event_id%'
  ) then
    raise exception 'Webhook delivery deduplication constraint is missing';
  end if;
  v_count := v_count + 1;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.payment_provider_attempts'::regclass
      and contype='u'
      and pg_get_constraintdef(oid) like '%idempotency_key%'
  ) then
    raise exception 'Payment attempt idempotency constraint is missing';
  end if;
  v_count := v_count + 1;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.payment_provider_refund_requests'::regclass
      and contype='f'
      and pg_get_constraintdef(oid) like '%payment_provider_attempts%'
  ) then
    raise exception 'Refund requests must reference an original payment attempt';
  end if;
  v_count := v_count + 1;

  if exists (
    select 1 from information_schema.columns
    where table_schema='public'
      and table_name in ('payment_provider_attempts','payment_provider_webhook_events','payment_provider_refund_requests')
      and (column_name ilike '%secret%' or column_name ilike '%api_key%' or column_name ilike '%access_token%')
  ) then
    raise exception 'Provider secrets must not be stored in payment tables';
  end if;
  v_count := v_count + 1;

  if to_regclass('public.payment_provider_attempts_one_open_monime_order_idx') is null then
    raise exception 'Only one unfinished Monime test attempt per buyer/order must be enforced';
  end if;
  v_count := v_count + 1;

  select pg_get_constraintdef(oid) into v_definition
    from pg_constraint
    where conrelid='public.payment_provider_webhook_events'::regclass
      and conname='payment_provider_webhook_events_environment_check';
  if v_definition is null or position('test' in v_definition)=0 then
    raise exception 'Webhook events must be restricted to test environment';
  end if;
  select pg_get_constraintdef(oid) into v_definition
    from pg_constraint
    where conrelid='public.payment_provider_refund_requests'::regclass
      and conname='payment_provider_refund_requests_environment_check';
  if v_definition is null or position('test' in v_definition)=0 then
    raise exception 'Refund requests must be restricted to test environment';
  end if;
  v_count := v_count + 1;

  if not exists (
    select 1
    from pg_index i
    where i.indexrelid='public.payment_provider_attempts_one_open_monime_order_idx'::regclass
      and i.indisunique
      and position('monime' in pg_get_expr(i.indpred, i.indrelid)) > 0
      and position('test' in pg_get_expr(i.indpred, i.indrelid)) > 0
  ) then
    raise exception 'Open Monime attempt guard must be a unique test-only partial index';
  end if;
  v_count := v_count + 1;

  select pg_get_constraintdef(oid) into v_definition
    from pg_constraint
    where conrelid='public.payment_provider_webhook_events'::regclass
      and conname='payment_provider_webhook_events_processing_status_check';
  if v_definition is null or position('processing' in v_definition)=0 then
    raise exception 'Webhook inbox must support the atomic processing claim state';
  end if;
  v_count := v_count + 1;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public'
      and table_name='payment_provider_webhook_events'
      and column_name='processing_started_at'
      and data_type='timestamp with time zone'
  ) then
    raise exception 'Webhook inbox must track processing claim time for stale-worker recovery';
  end if;
  v_count := v_count + 1;

  -- Exercise recovery of a webhook claim abandoned by a crashed worker.
  declare
    v_event_id uuid;
    v_rows integer;
  begin
    insert into public.payment_provider_webhook_events (
      provider_code, environment, provider_event_id, event_type,
      signature_verified, payload, processing_status, processing_started_at
    ) values (
      'monime', 'test', 'recovery-test-' || gen_random_uuid()::text,
      'checkout_session.completed', true, '{}'::jsonb, 'processing',
      now() - interval '10 minutes'
    ) returning id into v_event_id;

    update public.payment_provider_webhook_events
      set processing_status='processing', processing_started_at=now()
      where id=v_event_id
        and processing_status='processing'
        and (processing_started_at < now() - interval '5 minutes'
             or processing_started_at is null);
    get diagnostics v_rows = row_count;
    delete from public.payment_provider_webhook_events where id=v_event_id;
    if v_rows <> 1 then
      raise exception 'A stale webhook processing claim could not be recovered';
    end if;
  end;
  v_count := v_count + 1;

  raise notice 'Prompt 8 provider security checks passed: %', v_count;
end $$;

select 16 as passed_checks;
