-- Align dispute refund eligibility with the current immutable delivery allocation snapshot.
-- CITYMarket Services Fee is 5% for new orders; preserve historical per-order snapshots.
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

  -- Prefer the immutable snapshot. The 5% fallback is for legacy/test orders
  -- created before a snapshot exists; never rewrite an existing allocation.
  v_platform_fee := coalesce(
    (select a.platform_amount
       from public.order_delivery_fee_allocations a
      where a.order_id=v_order.id),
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
end;
$$;
revoke all on function public.admin_resolve_order_dispute(uuid,text,text,numeric) from public,anon;
grant execute on function public.admin_resolve_order_dispute(uuid,text,text,numeric) to authenticated;
