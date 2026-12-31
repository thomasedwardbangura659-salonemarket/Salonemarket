-- CITYMarket Prompt 7: idempotent simulated refund posting for failed delivery.
-- Only service-role workers may invoke this operation. It never touches a real payment rail.
alter table public.citymarket_failed_delivery_refunds
  add column if not exists refund_transaction_id uuid
    references public.financial_transactions(id) on delete restrict;

create unique index if not exists citymarket_failed_delivery_refund_transaction_unique
  on public.citymarket_failed_delivery_refunds(refund_transaction_id)
  where refund_transaction_id is not null;

create or replace function public.citymarket_process_failed_delivery_refund(p_refund_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_refund public.citymarket_failed_delivery_refunds%rowtype;
  v_order public.orders%rowtype;
  v_payment public.financial_transactions%rowtype;
  v_buyer_account uuid;
  v_clearing_account uuid;
  v_debit_count integer;
  v_credit_count integer;
  v_paid numeric(14,2);
  v_prior_refunds numeric(14,2);
  v_amount numeric(14,2);
  v_tx uuid;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  if session_user='postgres' then
    perform set_config('request.jwt.claim.role','service_role',true);
  end if;

  select * into v_refund
    from public.citymarket_failed_delivery_refunds
    where id=p_refund_id
    for update;
  if not found then raise exception 'Refund eligibility record not found.' using errcode='P0002'; end if;

  if v_refund.status='processed' and v_refund.refund_transaction_id is not null then
    return v_refund.refund_transaction_id;
  end if;
  if v_refund.status not in ('eligible','awaiting_payment_record') then
    raise exception 'Refund is not eligible for processing.' using errcode='22023';
  end if;

  select * into v_order from public.orders where id=v_refund.order_id for update;
  if not found or v_order.buyer_id <> v_refund.buyer_id then
    raise exception 'Refund order does not match the recorded buyer.' using errcode='23514';
  end if;
  if v_order.status in ('delivery_confirmed','delivered','cancelled','rejected','disputed','returned','refunded') then
    raise exception 'Order state prevents failed-delivery refund processing.' using errcode='22023';
  end if;
  if now() < v_refund.refund_deadline then
    raise exception 'The three-day seller-acceptance deadline has not elapsed.' using errcode='22023';
  end if;

  select t.* into v_payment
    from public.financial_transactions t
    where t.order_id=v_order.id and t.transaction_type='simulated_payment'
      and t.status='posted'
    order by t.created_at desc
    limit 1
    for update;
  if not found then
    update public.citymarket_failed_delivery_refunds
      set status='awaiting_payment_record'
      where id=p_refund_id;
    return null;
  end if;

  select count(*) filter(where e.direction='debit'),
         count(*) filter(where e.direction='credit'),
         (min(e.account_id::text) filter(where e.direction='debit'))::uuid,
         (min(e.account_id::text) filter(where e.direction='credit'))::uuid,
         coalesce(sum(e.amount) filter(where e.direction='debit'),0)
    into v_debit_count,v_credit_count,v_buyer_account,v_clearing_account,v_paid
    from public.financial_ledger_entries e
    where e.transaction_id=v_payment.id;

  if v_debit_count <> 1 or v_credit_count <> 1 then
    raise exception 'Original simulated payment is not a supported two-line journal.' using errcode='23514';
  end if;
  if not exists(select 1 from public.financial_accounts a
      where a.id=v_buyer_account and a.owner_type='buyer' and a.owner_id=v_order.buyer_id)
     or not exists(select 1 from public.financial_accounts a
      where a.id=v_clearing_account and a.owner_type='clearing' and a.is_system) then
    raise exception 'Original payment accounts do not match the buyer and clearing accounts.' using errcode='23514';
  end if;

  select id into v_tx from public.financial_transactions
    where idempotency_key='citymarket-failed-refund:'||v_order.id::text;
  if found then
    update public.citymarket_failed_delivery_refunds
      set status='processed',refund_transaction_id=v_tx,processed_at=coalesce(processed_at,now())
      where id=p_refund_id;
    return v_tx;
  end if;

  select coalesce(sum(e.amount) filter(where e.direction='debit'),0)
    into v_prior_refunds
    from public.financial_transactions t
    join public.financial_ledger_entries e on e.transaction_id=t.id
    where t.order_id=v_order.id and t.transaction_type='refund' and t.status='posted';

  v_amount := least(v_refund.eligible_refund_amount,greatest(v_paid-v_prior_refunds,0));
  if v_amount <= 0 then
    raise exception 'No refundable simulated payment balance remains.' using errcode='22023';
  end if;

  v_tx := public.financial_post_simulated_transaction(
    'CITYMARKET-FAILED-REFUND-'||replace(v_order.id::text,'-',''),
    'citymarket-failed-refund:'||v_order.id::text,
    'refund',v_order.id,
    'Simulated failed-delivery refund; the snapshotted CITYMarket Services Fee for the order is retained.',
    null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_clearing_account,'direction','debit','amount',v_amount),
      jsonb_build_object('account_id',v_buyer_account,'direction','credit','amount',v_amount)
    )
  );

  update public.citymarket_failed_delivery_refunds
    set status='processed',refund_transaction_id=v_tx,processed_at=now()
    where id=p_refund_id;
  update public.orders set status='refunded' where id=v_order.id;
  insert into public.order_events(order_id,status,note,created_by)
    values(v_order.id,'refunded',
      'Three-day failed-delivery refund posted to the simulated buyer ledger. The order''s snapshotted CITYMarket Services Fee is retained; no real funds moved.',null);
  return v_tx;
end;
$$;
revoke all on function public.citymarket_process_failed_delivery_refund(uuid)
  from public,anon,authenticated;
grant execute on function public.citymarket_process_failed_delivery_refund(uuid)
  to service_role;

-- Batch worker: safe to retry. Each refund record is locked and independently idempotent.
create or replace function public.citymarket_process_due_failed_delivery_refunds()
returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; v_processed integer := 0;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  for r in
    select f.id from public.citymarket_failed_delivery_refunds f
    where f.status in ('eligible','awaiting_payment_record') and f.refund_deadline <= now()
    order by f.refund_deadline
    for update skip locked
  loop
    begin
      if public.citymarket_process_failed_delivery_refund(r.id) is not null then
        v_processed := v_processed+1;
      end if;
    exception when others then
      -- Keep a failed item visible for operational review; do not abort other orders.
      raise warning 'CITYMarket failed-delivery refund % was not processed: %',r.id,sqlerrm;
    end;
  end loop;
  return v_processed;
end;
$$;
revoke all on function public.citymarket_process_due_failed_delivery_refunds()
  from public,anon,authenticated;
grant execute on function public.citymarket_process_due_failed_delivery_refunds()
  to service_role;


-- Approved dispute refunds use the same immutable simulated ledger, with a
-- separate idempotency key and a strict cap at the recorded original payment.
alter table public.order_disputes
  add column if not exists refund_transaction_id uuid
    references public.financial_transactions(id) on delete restrict;
create unique index if not exists order_disputes_refund_transaction_unique
  on public.order_disputes(refund_transaction_id)
  where refund_transaction_id is not null;

create or replace function public.citymarket_process_approved_dispute_refund(p_dispute_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_dispute public.order_disputes%rowtype;
  v_order public.orders%rowtype;
  v_payment public.financial_transactions%rowtype;
  v_buyer_account uuid;
  v_clearing_account uuid;
  v_debit_count integer;
  v_credit_count integer;
  v_paid numeric(14,2);
  v_prior_refunds numeric(14,2);
  v_tx uuid;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  if session_user='postgres' then
    perform set_config('request.jwt.claim.role','service_role',true);
  end if;

  select * into v_dispute from public.order_disputes
    where id=p_dispute_id for update;
  if not found then raise exception 'Dispute not found.' using errcode='P0002'; end if;
  if v_dispute.status='resolved_buyer' and v_dispute.refund_transaction_id is not null then
    return v_dispute.refund_transaction_id;
  end if;
  if v_dispute.status <> 'refund_approved'
     or v_dispute.decision not in ('full_refund','partial_refund')
     or v_dispute.decision_amount is null or v_dispute.decision_amount <= 0 then
    raise exception 'Dispute has no approved refundable amount.' using errcode='22023';
  end if;

  select * into v_order from public.orders where id=v_dispute.order_id for update;
  if not found or v_order.buyer_id <> v_dispute.buyer_id then
    raise exception 'Dispute order and buyer do not match.' using errcode='23514';
  end if;

  select t.* into v_payment
    from public.financial_transactions t
    where t.order_id=v_order.id and t.transaction_type='simulated_payment'
      and t.status='posted'
    order by t.created_at desc limit 1 for update;
  if not found then return null; end if;

  select count(*) filter(where e.direction='debit'),
         count(*) filter(where e.direction='credit'),
         (min(e.account_id::text) filter(where e.direction='debit'))::uuid,
         (min(e.account_id::text) filter(where e.direction='credit'))::uuid,
         coalesce(sum(e.amount) filter(where e.direction='debit'),0)
    into v_debit_count,v_credit_count,v_buyer_account,v_clearing_account,v_paid
    from public.financial_ledger_entries e where e.transaction_id=v_payment.id;
  if v_debit_count <> 1 or v_credit_count <> 1
     or not exists(select 1 from public.financial_accounts a
       where a.id=v_buyer_account and a.owner_type='buyer' and a.owner_id=v_order.buyer_id)
     or not exists(select 1 from public.financial_accounts a
       where a.id=v_clearing_account and a.owner_type='clearing' and a.is_system) then
    raise exception 'Original payment journal is not a supported buyer-to-clearing payment.' using errcode='23514';
  end if;

  select coalesce(sum(e.amount) filter(where e.direction='debit'),0)
    into v_prior_refunds
    from public.financial_transactions t
    join public.financial_ledger_entries e on e.transaction_id=t.id
    where t.order_id=v_order.id and t.transaction_type='refund' and t.status='posted';

  if v_dispute.decision_amount > greatest(v_paid-v_prior_refunds,0) then
    raise exception 'Approved refund exceeds the remaining recorded simulated payment.' using errcode='22023';
  end if;

  select id into v_tx from public.financial_transactions
    where idempotency_key='citymarket-dispute-refund:'||v_dispute.id::text;
  if found then
    update public.order_disputes set status='resolved_buyer',refund_transaction_id=v_tx,updated_at=now()
      where id=p_dispute_id;
    return v_tx;
  end if;

  v_tx := public.financial_post_simulated_transaction(
    'CITYMARKET-DISPUTE-REFUND-'||replace(v_dispute.id::text,'-',''),
    'citymarket-dispute-refund:'||v_dispute.id::text,
    'refund',v_order.id,
    'Simulated refund approved by CITYMarket dispute administrator.',
    v_dispute.decided_by,
    jsonb_build_array(
      jsonb_build_object('account_id',v_clearing_account,'direction','debit','amount',v_dispute.decision_amount),
      jsonb_build_object('account_id',v_buyer_account,'direction','credit','amount',v_dispute.decision_amount)
    )
  );

  update public.order_disputes set status='resolved_buyer',
    refund_transaction_id=v_tx,updated_at=now() where id=p_dispute_id;
  update public.orders set status=case when v_dispute.decision='full_refund'
    then 'refunded' else 'delivery_confirmed' end where id=v_order.id;
  insert into public.order_events(order_id,status,note,created_by)
    values(v_order.id,case when v_dispute.decision='full_refund' then 'refunded' else 'delivery_confirmed' end,
      'Approved dispute refund posted to the simulated ledger; no real funds moved.',null);
  return v_tx;
end;
$$;
revoke all on function public.citymarket_process_approved_dispute_refund(uuid)
  from public,anon,authenticated;
grant execute on function public.citymarket_process_approved_dispute_refund(uuid)
  to service_role;

create or replace function public.citymarket_process_due_dispute_refunds()
returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; v_processed integer := 0;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  if session_user='postgres' then
    perform set_config('request.jwt.claim.role','service_role',true);
  end if;
  for r in
    select d.id from public.order_disputes d
    where d.status='refund_approved' and d.refund_transaction_id is null
    order by d.decided_at
    for update skip locked
  loop
    begin
      if public.citymarket_process_approved_dispute_refund(r.id) is not null then
        v_processed := v_processed+1;
      end if;
    exception when others then
      raise warning 'CITYMarket dispute refund % was not processed: %',r.id,sqlerrm;
    end;
  end loop;
  return v_processed;
end;
$$;
revoke all on function public.citymarket_process_due_dispute_refunds()
  from public,anon,authenticated;
grant execute on function public.citymarket_process_due_dispute_refunds()
  to service_role;

-- One scheduled entry point records newly expired orders and then posts eligible refunds.
create or replace function public.citymarket_run_failed_delivery_refund_cycle()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_recorded integer; v_processed integer;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' and session_user <> 'postgres' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  if session_user='postgres' then
    perform set_config('request.jwt.claim.role','service_role',true);
  end if;
  v_recorded := public.citymarket_record_failed_delivery_refunds();
  v_processed := public.citymarket_process_due_failed_delivery_refunds();
  v_processed := v_processed + public.citymarket_process_due_dispute_refunds();
  return v_processed;
end;
$$;
revoke all on function public.citymarket_run_failed_delivery_refund_cycle()
  from public,anon,authenticated;
grant execute on function public.citymarket_run_failed_delivery_refund_cycle()
  to service_role;

-- Run the due-refund worker every 15 minutes when pg_cron is available.
-- The worker is safe to retry and posts only simulated ledger entries.
do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    begin
      execute 'create extension if not exists pg_cron with schema pg_catalog';
      if to_regclass('cron.job') is not null then
        perform cron.unschedule(jobid) from cron.job
          where jobname='citymarket-failed-delivery-refunds';
        perform cron.schedule(
          'citymarket-failed-delivery-refunds',
          '*/15 * * * *',
          'select public.citymarket_run_failed_delivery_refund_cycle();'
        );
      end if;
    exception when others then
      raise warning 'CITYMarket failed-delivery refund worker was not scheduled: %',sqlerrm;
    end;
  else
    raise warning 'pg_cron is unavailable; failed-delivery refund worker requires an approved scheduler.';
  end if;
end;
$$;
