-- CITYMarket Prompt 7/9/10 refund alignment.
-- New orders use a 5% CITYMarket Services Fee; immutable per-order snapshots
-- remain authoritative for historical orders.
create or replace function public.admin_resolve_order_dispute(
  p_dispute_id uuid,p_decision text,p_reason text,p_amount numeric default 0
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_dispute public.order_disputes%rowtype;
  v_order public.orders%rowtype;
  v_platform_fee numeric(14,2);
  v_max_refund numeric(14,2);
begin
  if auth.uid() is null or not public.has_admin_permission('order_management') then
    raise exception 'Order-management permission required.' using errcode='42501';
  end if;
  select * into v_dispute from public.order_disputes where id=p_dispute_id for update;
  if not found then raise exception 'Dispute not found.' using errcode='P0002'; end if;
  if v_dispute.status in ('resolved_buyer','resolved_seller','refund_approved','return_required','replacement_approved','rejected','closed') then
    raise exception 'Dispute has already been resolved.' using errcode='23505';
  end if;
  select * into v_order from public.orders where id=v_dispute.order_id for update;
  if not found then raise exception 'Dispute order not found.' using errcode='P0002'; end if;

  v_platform_fee := coalesce(
    (select a.platform_amount from public.order_delivery_fee_allocations a where a.order_id=v_order.id),
    round(v_order.delivery_fee*0.05,2)
  );
  v_max_refund := greatest(0,v_order.total-v_platform_fee);

  if p_decision not in ('full_refund','partial_refund','return','replacement','reject','no_action')
     or p_reason is null or char_length(btrim(p_reason)) not between 10 and 2000
     or p_amount is null or p_amount < 0 or p_amount > v_max_refund
     or p_amount <> round(p_amount,2) then
    raise exception 'Invalid dispute decision or refund amount; only the snapshotted CITYMarket Services Fee is non-refundable.' using errcode='22023';
  end if;
  if p_decision='full_refund' and p_amount <> v_max_refund then
    raise exception 'A full refund must equal the refundable order amount after the snapshotted CITYMarket Services Fee.' using errcode='22023';
  end if;
  if p_decision='partial_refund' and (p_amount=0 or p_amount>=v_max_refund) then
    raise exception 'A partial refund must be greater than zero and less than the refundable order amount.' using errcode='22023';
  end if;
  if p_decision not in ('full_refund','partial_refund') and p_amount <> 0 then
    raise exception 'Only refund decisions may include a refund amount.' using errcode='22023';
  end if;

  update public.order_disputes set decision=p_decision,decision_reason=btrim(p_reason),
    decision_amount=p_amount,decided_by=auth.uid(),decided_at=now(),updated_at=now(),
    status=case p_decision when 'full_refund' then 'refund_approved'
      when 'partial_refund' then 'refund_approved' when 'return' then 'return_required'
      when 'replacement' then 'replacement_approved' when 'reject' then 'rejected'
      else 'closed' end
  where id=p_dispute_id;

  -- A refund approval remains disputed until the idempotent ledger refund posts.
  if p_decision='return' then
    update public.orders set status='returned' where id=v_order.id;
  elsif p_decision in ('reject','no_action') then
    update public.orders set status='delivery_confirmed' where id=v_order.id;
  end if;
  insert into public.order_events(order_id,status,note,created_by)
    values(v_order.id,case when p_decision='return' then 'returned'
      when p_decision in ('reject','no_action') then 'delivery_confirmed' else 'disputed' end,
      'Dispute decision: '||p_decision||'. '||btrim(p_reason),auth.uid());
  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
    values(auth.uid(),'order.dispute_decision','order',v_order.id::text,
      jsonb_build_object('dispute_id',p_dispute_id,'decision',p_decision,'amount',p_amount,'reason',btrim(p_reason)));
end;
$$;
revoke all on function public.admin_resolve_order_dispute(uuid,text,text,numeric) from public,anon;
grant execute on function public.admin_resolve_order_dispute(uuid,text,text,numeric) to authenticated;

create or replace function public.citymarket_record_failed_delivery_refunds()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer := 0;
  r record;
  v_platform numeric(14,2);
  v_delivery_refund numeric(14,2);
  v_paid numeric(14,2);
  v_product_refund numeric(14,2);
  v_refundable_delivery numeric(14,2);
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  for r in
    select o.* from public.orders o
    where o.accepted_at is not null
      and now() >= o.accepted_at + interval '72 hours'
      and o.status not in ('delivery_confirmed','delivered','cancelled','rejected','refunded','disputed','returned')
      and not exists(select 1 from public.citymarket_failed_delivery_refunds f where f.order_id=o.id)
    for update skip locked
  loop
    select coalesce(a.platform_amount,round(r.delivery_fee*0.05,2)),
      greatest(0,r.delivery_fee-coalesce(a.platform_amount,round(r.delivery_fee*0.05,2)))
      into v_platform,v_delivery_refund
      from (select 1) x left join public.order_delivery_fee_allocations a on a.order_id=r.id;

    select coalesce(sum(e.amount) filter(where e.direction='debit'),0)::numeric(14,2)
      into v_paid
      from public.financial_transactions t
      join public.financial_ledger_entries e on e.transaction_id=t.id
      where t.order_id=r.id and t.transaction_type='simulated_payment' and t.status='posted';

    if v_paid > 0 then
      v_product_refund := least(v_paid,r.subtotal);
      v_refundable_delivery := least(greatest(v_paid-v_product_refund,0),v_delivery_refund);
    else
      v_product_refund := r.subtotal;
      v_refundable_delivery := v_delivery_refund;
    end if;

    insert into public.citymarket_failed_delivery_refunds(
      order_id,buyer_id,seller_accepted_at,refund_deadline,product_refund_amount,
      delivery_refund_amount,platform_retained_amount,eligible_refund_amount,recorded_paid_amount,status
    ) values(r.id,r.buyer_id,r.accepted_at,r.accepted_at+interval '72 hours',
      v_product_refund,v_refundable_delivery,
      case when v_paid=0 then v_platform
        when v_paid > r.subtotal then least(v_platform,greatest(v_paid-r.subtotal-v_refundable_delivery,0))
        else 0 end,
      v_product_refund+v_refundable_delivery,v_paid,
      case when v_paid>0 then 'eligible' else 'awaiting_payment_record' end);
    v_count := v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.citymarket_record_failed_delivery_refunds() from public,anon,authenticated;
grant execute on function public.citymarket_record_failed_delivery_refunds() to service_role;
