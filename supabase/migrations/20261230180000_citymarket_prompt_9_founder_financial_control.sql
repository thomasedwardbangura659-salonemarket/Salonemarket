-- CITYMarket Prompt 9: founder-only financial oversight and delivery-agent administration.
-- Additive, simulated-money only. Apply to the isolated payment-test project first.
-- Never apply to production without explicit approval.

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_target_type_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_target_type_check
  check (target_type in (
    'order','account','listing','seller','staff','category','location',
    'advertisement','transport','audit','security','delivery_agent','financial'
  ));

create or replace function public.citymarket_founder_financial_overview()
returns jsonb
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;

  with account_balances as (
    select a.owner_type, a.bucket,
      coalesce(sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
        filter (where t.id is not null),0)::numeric(14,2) as balance
    from public.financial_accounts a
    left join public.financial_ledger_entries e on e.account_id=a.id
    left join public.financial_transactions t on t.id=e.transaction_id and t.status='posted' and t.is_simulated=true
    group by a.id,a.owner_type,a.bucket,a.normal_balance
  ),
  transaction_totals as (
    select
      coalesce(sum(e.amount) filter (where t.transaction_type='simulated_payment' and t.is_simulated=true and e.direction='debit'),0)::numeric(14,2) as simulated_volume,
      count(distinct t.id) filter (where t.transaction_type='refund' and t.is_simulated=true and t.status='posted') as refund_count,
      coalesce(sum(e.amount) filter (where t.transaction_type='refund' and t.is_simulated=true and e.direction='debit' and t.status='posted'),0)::numeric(14,2) as refund_amount,
      count(distinct t.id) filter (where t.transaction_type in ('release_to_available','simulated_payout') and t.is_simulated=true and t.status='posted') as settlement_count,
      coalesce(sum(e.amount) filter (where t.transaction_type in ('release_to_available','simulated_payout') and t.is_simulated=true and e.direction='debit' and t.status='posted'),0)::numeric(14,2) as settlement_amount
    from public.financial_transactions t
    left join public.financial_ledger_entries e on e.transaction_id=t.id
  )
  select jsonb_build_object(
    'currency','SLE',
    'is_simulated',true,
    'simulated_transaction_volume',tt.simulated_volume,
    'pending_seller_proceeds',coalesce((select sum(balance) from account_balances where owner_type='seller' and bucket='pending'),0),
    'pending_agent_earnings',coalesce((select sum(balance) from account_balances where owner_type='delivery_agent' and bucket='pending'),0),
    'citymarket_commissions',coalesce((select sum(balance) from account_balances where owner_type='platform' and bucket='commission'),0),
    'tax_allocations',coalesce((select sum(balance) from account_balances where owner_type='tax' and bucket='tax'),0),
    'disputed_balances',coalesce((select sum(balance) from account_balances where bucket='disputed'),0),
    'refund_count',tt.refund_count,
    'refund_amount',tt.refund_amount,
    'settlement_count',tt.settlement_count,
    'settlement_amount',tt.settlement_amount,
    'ledger_transaction_count',(select count(*) from public.financial_transactions where status='posted' and is_simulated=true),
    'pending_disputes',(select count(*) from public.order_disputes where status not in ('resolved_buyer','resolved_seller','refund_approved','return_required','replacement_approved','rejected','closed'))
  ) into v_result
  from transaction_totals tt;

  return v_result;
end;
$$;
revoke all on function public.citymarket_founder_financial_overview() from public, anon;
grant execute on function public.citymarket_founder_financial_overview() to authenticated;

create or replace function public.citymarket_founder_list_delivery_agents()
returns table (
  agent_id uuid,
  seller_user_id uuid,
  seller_name text,
  full_name text,
  whatsapp_phone text,
  status text,
  created_at timestamptz,
  activated_at timestamptz,
  suspended_at timestamptz,
  deactivated_at timestamptz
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
  select a.id,a.seller_user_id,coalesce(sp.store_name,'Seller account'),
    a.full_name,a.whatsapp_phone,a.status,a.created_at,a.activated_at,
    a.suspended_at,a.deactivated_at
  from public.seller_delivery_agents a
  left join public.seller_profiles sp on sp.user_id=a.seller_user_id
  order by a.created_at desc
  limit 500;
end;
$$;
revoke all on function public.citymarket_founder_list_delivery_agents() from public, anon;
grant execute on function public.citymarket_founder_list_delivery_agents() to authenticated;

create or replace function public.citymarket_founder_set_delivery_agent_status(
  p_agent_id uuid,
  p_status text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent public.seller_delivery_agents%rowtype;
  v_action text;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;
  if p_agent_id is null or p_status not in ('active','suspended')
     or p_reason is null or char_length(btrim(p_reason)) not between 10 and 1000 then
    raise exception 'A valid agent, status and reason are required.' using errcode='22023';
  end if;

  select * into v_agent
  from public.seller_delivery_agents
  where id=p_agent_id
  for update;
  if not found then
    raise exception 'Delivery agent not found.' using errcode='P0002';
  end if;
  if v_agent.status='deactivated' then
    raise exception 'A deactivated delivery agent cannot be reactivated from this screen.' using errcode='22023';
  end if;
  if p_status='active' and v_agent.status<>'suspended' then
    raise exception 'Only a suspended agent can be reactivated.' using errcode='22023';
  end if;
  if p_status='suspended' and v_agent.status not in ('active','pending_activation') then
    raise exception 'Only active or pending agents can be suspended.' using errcode='22023';
  end if;

  update public.seller_delivery_agents
  set status=p_status,
      suspended_at=case when p_status='suspended' then now() else null end,
      activated_at=case when p_status='active' then coalesce(activated_at,now()) else activated_at end
  where id=p_agent_id;

  v_action := case when p_status='suspended' then 'delivery_agent.suspend' else 'delivery_agent.reinstate' end;
  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values(auth.uid(),v_action,'delivery_agent',p_agent_id::text,
    jsonb_build_object('seller_user_id',v_agent.seller_user_id,'previous_status',v_agent.status,
      'new_status',p_status,'reason',btrim(p_reason)));
end;
$$;
revoke all on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) from public, anon;
grant execute on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) to authenticated;

comment on function public.citymarket_founder_financial_overview() is
  'Founder-only, read-only oversight of simulated CITYMarket ledger totals. Never represents real money.';
comment on function public.citymarket_founder_list_delivery_agents() is
  'Founder-only delivery agent directory; excludes encrypted NIN and credential/session tables.';
comment on function public.citymarket_founder_set_delivery_agent_status(uuid,text,text) is
  'Founder-only agent suspension/reactivation with immutable audit entry; does not alter seller ownership or ledger balances.';
