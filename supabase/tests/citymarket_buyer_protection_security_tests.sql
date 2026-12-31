-- CITYMarket Prompt 7 buyer-protection schema and access-control regression checks.
-- Runs in the disposable PGlite database only.
begin;
create table public._buyer_protection_test_results(label text not null);
do $$
declare v_count integer;
begin
  if not exists(select 1 from public.citymarket_buyer_protection_rules
    where rule_key='default' and complaint_window_hours=48 and failed_delivery_hours=72) then
    raise exception 'Default buyer-protection windows are incorrect.';
  end if;
  insert into public._buyer_protection_test_results values('default 48-hour complaint and 72-hour failed-delivery windows');

  if not (select relrowsecurity from pg_class where oid='public.order_disputes'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.order_dispute_evidence'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.order_dispute_messages'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.citymarket_failed_delivery_refunds'::regclass) then
    raise exception 'RLS is not enabled on all buyer-protection tables.';
  end if;
  insert into public._buyer_protection_test_results values('RLS enabled on dispute, evidence, message and refund tables');

  if has_table_privilege('anon','public.order_disputes','SELECT')
     or has_table_privilege('anon','public.order_dispute_evidence','SELECT')
     or has_table_privilege('anon','public.order_dispute_messages','SELECT')
     or has_table_privilege('anon','public.citymarket_failed_delivery_refunds','SELECT') then
    raise exception 'Anonymous users can read private buyer-protection records.';
  end if;
  insert into public._buyer_protection_test_results values('anonymous users cannot read private buyer-protection records');

  if has_table_privilege('authenticated','public.order_disputes','INSERT')
     or has_table_privilege('authenticated','public.order_disputes','UPDATE')
     or has_table_privilege('authenticated','public.order_disputes','DELETE')
     or has_table_privilege('authenticated','public.order_dispute_evidence','INSERT')
     or has_table_privilege('authenticated','public.order_dispute_messages','INSERT') then
    raise exception 'Direct client writes are granted on buyer-protection tables.';
  end if;
  insert into public._buyer_protection_test_results values('direct client writes blocked; RPC-only mutations');

  if not has_function_privilege('authenticated','public.buyer_open_order_dispute(uuid,text,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.seller_respond_order_dispute(uuid,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.admin_resolve_order_dispute(uuid,text,text,numeric)','EXECUTE')
     or has_function_privilege('anon','public.admin_resolve_order_dispute(uuid,text,text,numeric)','EXECUTE') then
    raise exception 'Buyer-protection RPC grants are incorrect.';
  end if;
  insert into public._buyer_protection_test_results values('RPC grants scoped to authenticated sessions');

  if has_function_privilege('authenticated','public.citymarket_record_failed_delivery_refunds()','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_record_failed_delivery_refunds()','EXECUTE')
     or has_function_privilege('authenticated','public.citymarket_process_failed_delivery_refund(uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_process_failed_delivery_refund(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.citymarket_process_due_failed_delivery_refunds()','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_process_due_failed_delivery_refunds()','EXECUTE')
     or has_function_privilege('authenticated','public.citymarket_run_failed_delivery_refund_cycle()','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_run_failed_delivery_refund_cycle()','EXECUTE') then
    raise exception 'Failed-delivery worker/refund processor grants are incorrect.';
  end if;
  insert into public._buyer_protection_test_results values('deadline and idempotent refund processors restricted to service role');

  if not exists(select 1 from information_schema.columns
      where table_schema='public' and table_name='citymarket_failed_delivery_refunds'
        and column_name='refund_transaction_id') then
    raise exception 'Refund transaction link is missing.';
  end if;
  insert into public._buyer_protection_test_results values('processed refund linked to immutable ledger transaction');

  if not exists(select 1 from pg_indexes
      where schemaname='public' and indexname='citymarket_failed_delivery_refund_transaction_unique') then
    raise exception 'Unique refund transaction index is missing.';
  end if;
  insert into public._buyer_protection_test_results values('refund transaction link is unique');

  if (select complaint_window_hours from public.citymarket_buyer_protection_rules where rule_key='default') <> 48 then
    raise exception 'Complaint window default changed unexpectedly.';
  end if;
  insert into public._buyer_protection_test_results values('two-day complaint window is the initial default');

  if (select failed_delivery_hours from public.citymarket_buyer_protection_rules where rule_key='default') <> 72 then
    raise exception 'Failed-delivery deadline is not three days.';
  end if;
  insert into public._buyer_protection_test_results values('three-day deadline is fixed at 72 hours');

  if has_function_privilege('authenticated','public.citymarket_process_approved_dispute_refund(uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_process_approved_dispute_refund(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.citymarket_process_due_dispute_refunds()','EXECUTE')
     or not has_function_privilege('service_role','public.citymarket_process_due_dispute_refunds()','EXECUTE') then
    raise exception 'Dispute refund processors are not restricted to service role.';
  end if;
  insert into public._buyer_protection_test_results values('approved dispute refund processors restricted to service role');

  if not exists(select 1 from information_schema.columns
      where table_schema='public' and table_name='order_disputes'
        and column_name='refund_transaction_id') then
    raise exception 'Dispute refund ledger link is missing.';
  end if;
  insert into public._buyer_protection_test_results values('dispute refund linked to immutable ledger transaction');

  if not exists(select 1 from storage.buckets
      where id='citymarket-dispute-evidence' and public=false
        and file_size_limit=10485760) then
    raise exception 'Private dispute evidence bucket is missing or incorrectly configured.';
  end if;
  insert into public._buyer_protection_test_results values('dispute evidence bucket is private with a 10 MB upload limit');

  if not exists(select 1 from pg_policies
      where schemaname='storage' and tablename='objects'
        and policyname='citymarket_dispute_evidence_participant_read')
     or not exists(select 1 from pg_policies
      where schemaname='storage' and tablename='objects'
        and policyname='citymarket_dispute_evidence_participant_insert') then
    raise exception 'Dispute evidence participant Storage policies are missing.';
  end if;
  insert into public._buyer_protection_test_results values('private evidence Storage policies exist for participant read and upload');

  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    if to_regclass('cron.job') is null then
      raise exception 'pg_cron is available but its job catalogue is missing.';
    end if;
    if not exists(select 1 from cron.job where jobname='citymarket-failed-delivery-refunds') then
      raise exception 'CITYMarket 15-minute failed-delivery refund schedule is missing.';
    end if;
    insert into public._buyer_protection_test_results values('15-minute failed-delivery refund schedule installed when pg_cron is available');
  else
    insert into public._buyer_protection_test_results values('optional pg_cron absence explicitly detected for isolated runtime');
  end if;

  select count(*) into v_count from public._buyer_protection_test_results;
  if v_count <> 15 then raise exception 'Expected 15 buyer-protection checks, got %.',v_count; end if;
end $$;
select count(*)::integer as passed_checks from public._buyer_protection_test_results;
rollback;
