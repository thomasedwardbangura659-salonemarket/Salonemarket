-- CITYMarket Prompt 9: founder oversight for simulated finance and delivery agents.
-- Additive development migration only. Never apply to production without explicit approval.
-- This migration exposes read-only financial summaries and founder-only agent status controls.
insert into public.admin_permissions(code,label,description,sort_order)
values
  ('financial_monitoring','Financial monitoring (read-only)','View simulated financial summaries and reconciliation status. Cannot alter balances, approve refunds or release funds.',130),
  ('delivery_agent_oversight','Delivery agent oversight','View delivery agent records and suspend or reactivate agent access.',140)
on conflict(code) do update set label=excluded.label,description=excluded.description,sort_order=excluded.sort_order;

create or replace function public.citymarket_founder_financial_overview()
returns jsonb
language plpgsql
security definer
stable
set search_path = ''
as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;

  select jsonb_build_object(
    'environment','simulated_only',
    'currency','SLE',
    'accounts',jsonb_build_object(
      'buyers',(select count(*) from public.profiles where account_type='customer'),
      'sellers',(select count(*) from public.seller_profiles),
      'delivery_agents',(select count(*) from public.seller_delivery_agents),
      'active_agents',(select count(*) from public.seller_delivery_agents where status='active'),
      'suspended_agents',(select count(*) from public.seller_delivery_agents where status='suspended')
    ),
    'orders',jsonb_build_object(
      'total',(select count(*) from public.orders),
      'disputed',(select count(*) from public.orders where status='disputed'),
      'delivered',(select count(*) from public.orders where status in ('delivered','delivery_confirmed'))
    ),
    'finance',jsonb_build_object(
      'simulated_transaction_volume',coalesce((
        select sum(e.amount) from public.financial_transactions t
        join public.financial_ledger_entries e on e.transaction_id=t.id
        join public.financial_accounts a on a.id=e.account_id
        where t.transaction_type='simulated_payment' and t.status='posted'
          and t.is_simulated and a.owner_type='buyer' and e.direction='debit'
      ),0),
      'pending_seller_proceeds',coalesce((
        select sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        from public.financial_accounts a join public.financial_ledger_entries e on e.account_id=a.id
        join public.financial_transactions t on t.id=e.transaction_id
        where a.owner_type='seller' and a.bucket='pending' and t.status='posted' and t.is_simulated
      ),0),
      'pending_agent_earnings',coalesce((
        select sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        from public.financial_accounts a join public.financial_ledger_entries e on e.account_id=a.id
        join public.financial_transactions t on t.id=e.transaction_id
        where a.owner_type='delivery_agent' and a.bucket='pending' and t.status='posted' and t.is_simulated
      ),0),
      'platform_commissions',coalesce((
        select sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        from public.financial_accounts a join public.financial_ledger_entries e on e.account_id=a.id
        join public.financial_transactions t on t.id=e.transaction_id
        where a.owner_type='platform' and a.bucket='commission' and t.status='posted' and t.is_simulated
      ),0),
      'provisional_tax_allocations',coalesce((
        select sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        from public.financial_accounts a join public.financial_ledger_entries e on e.account_id=a.id
        join public.financial_transactions t on t.id=e.transaction_id
        where a.owner_type='tax' and a.bucket='tax' and t.status='posted' and t.is_simulated
      ),0),
      'disputed_balances',coalesce((
        select sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        from public.financial_accounts a join public.financial_ledger_entries e on e.account_id=a.id
        join public.financial_transactions t on t.id=e.transaction_id
        where a.bucket='disputed' and t.status='posted' and t.is_simulated
      ),0),
      'refund_transactions',(select count(*) from public.financial_transactions where transaction_type='refund' and is_simulated),
      'simulated_refund_value',coalesce((
        select sum(e.amount) from public.financial_transactions t
        join public.financial_ledger_entries e on e.transaction_id=t.id
        where t.transaction_type='refund' and t.status='posted' and t.is_simulated and e.direction='debit'
      ),0),
      'simulated_settlement_transactions',(select count(*) from public.financial_transactions where transaction_type='simulated_payout' and is_simulated)
    ),
    'delivery_allocations',jsonb_build_object(
      'orders',(select count(*) from public.order_delivery_fee_allocations where is_simulated),
      'agent_amount',coalesce((select sum(agent_amount) from public.order_delivery_fee_allocations where is_simulated),0),
      'platform_amount',coalesce((select sum(platform_amount) from public.order_delivery_fee_allocations where is_simulated),0),
      'provisional_tax_amount',coalesce((select sum(provisional_tax_amount) from public.order_delivery_fee_allocations where is_simulated),0),
      'unallocated_amount',coalesce((select sum(unallocated_amount) from public.order_delivery_fee_allocations where is_simulated),0)
    ),
    'disputes',jsonb_build_object(
      'total',(select count(*) from public.order_disputes),
      'open',(select count(*) from public.order_disputes where status in ('open','seller_responded','under_review'))
    ),
    'provider_test_records',(select count(*) from public.citymarket_payment_intents where environment='test')
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.citymarket_founder_financial_overview() from public,anon,authenticated;
grant execute on function public.citymarket_founder_financial_overview() to authenticated;

create or replace function public.citymarket_founder_list_delivery_agents()
returns table(
  agent_id uuid,
  seller_user_id uuid,
  seller_name text,
  full_name text,
  whatsapp_phone text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;
  return query
    select a.id,a.seller_user_id,coalesce(sp.store_name,p.full_name,'Seller'),
      a.full_name,a.whatsapp_phone,a.status,a.created_at
    from public.seller_delivery_agents a
    left join public.seller_profiles sp on sp.user_id=a.seller_user_id
    left join public.profiles p on p.id=a.seller_user_id
    order by a.created_at desc
    limit 500;
end;
$$;
revoke all on function public.citymarket_founder_list_delivery_agents() from public,anon,authenticated;
grant execute on function public.citymarket_founder_list_delivery_agents() to authenticated;

create or replace function public.citymarket_founder_set_delivery_agent_status(
  p_agent_id uuid,
  p_new_status text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_agent public.seller_delivery_agents%rowtype;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;
  if p_agent_id is null or p_new_status is null or p_new_status not in ('active','suspended')
     or p_reason is null or char_length(btrim(p_reason)) not between 10 and 500 then
    raise exception 'A valid agent, active/suspended status and reason are required.' using errcode='22023';
  end if;
  select * into v_agent from public.seller_delivery_agents where id=p_agent_id for update;
  if not found then raise exception 'Delivery agent not found.' using errcode='P0002'; end if;
  if v_agent.status = p_new_status then
    raise exception 'Delivery agent already has that status.' using errcode='22023';
  end if;
  if v_agent.status not in ('active','suspended') then
    raise exception 'Only active or suspended agents can be changed by this control.' using errcode='22023';
  end if;
  update public.seller_delivery_agents
    set status=p_new_status,
        suspended_at=case when p_new_status='suspended' then now() else null end,
        updated_at=now()
    where id=p_agent_id;
  if p_new_status='suspended' then
    update public.seller_delivery_agent_sessions
      set revoked_at=coalesce(revoked_at,now())
      where agent_id=p_agent_id and revoked_at is null;
  end if;
  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values(
    auth.uid(),
    case when p_new_status='suspended' then 'delivery_agent.suspend' else 'delivery_agent.reinstate' end,
    'account',
    p_agent_id::text,
    jsonb_build_object('seller_user_id',v_agent.seller_user_id,'previous_status',v_agent.status,
      'new_status',p_new_status,'reason',btrim(p_reason))
  );
end;
$$;
revoke all on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) from public,anon;
grant execute on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) to authenticated;

comment on function public.citymarket_founder_financial_overview() is
  'Founder-only read-only dashboard. Every reported amount is simulated SLE ledger data, not real funds.';
comment on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) is
  'Founder-only agent access control; suspending an agent revokes all active agent sessions and writes an audit event.';
