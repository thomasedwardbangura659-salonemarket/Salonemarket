-- CITYMarket Prompt 7: buyer disputes, evidence, seller responses and failed-delivery refund eligibility.
-- Additive development migration. Simulated accounting only; never apply to production without approval.

create table if not exists public.citymarket_buyer_protection_rules (
  rule_key text primary key check (rule_key = 'default'),
  complaint_window_hours integer not null default 48 check (complaint_window_hours between 1 and 720),
  failed_delivery_hours integer not null default 72 check (failed_delivery_hours = 72),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.citymarket_buyer_protection_rules(rule_key, complaint_window_hours, failed_delivery_hours)
values ('default',48,72) on conflict(rule_key) do nothing;
alter table public.citymarket_buyer_protection_rules enable row level security;
revoke all on public.citymarket_buyer_protection_rules from public, anon, authenticated, service_role;

alter table public.orders
  add column if not exists delivery_confirmed_at timestamptz;

create table if not exists public.order_disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  category text not null check (category in ('damaged','incorrect_item','missing_item','misdescribed','suspected_fraud','delivery_problem','incomplete_order','other')),
  buyer_description text not null check (char_length(btrim(buyer_description)) between 10 and 4000),
  status text not null default 'open' check (status in ('open','seller_responded','under_review','resolved_buyer','resolved_seller','refund_approved','return_required','replacement_approved','rejected','closed')),
  opened_at timestamptz not null default now(),
  complaint_deadline timestamptz not null,
  seller_response text check (seller_response is null or char_length(seller_response) <= 4000),
  seller_responded_at timestamptz,
  decision text check (decision is null or decision in ('full_refund','partial_refund','return','replacement','reject','no_action')),
  decision_reason text check (decision_reason is null or char_length(decision_reason) between 10 and 2000),
  decision_amount numeric(14,2) check (decision_amount is null or (decision_amount >= 0 and decision_amount <> 'NaN'::numeric and decision_amount <> 'Infinity'::numeric)),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists order_disputes_status_created_idx on public.order_disputes(status, opened_at desc);
alter table public.order_disputes enable row level security;
revoke all on public.order_disputes from public, anon, authenticated, service_role;

create table if not exists public.order_dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references public.order_disputes(id) on delete restrict,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  evidence_kind text not null check (evidence_kind in ('product_photo','delivery_photo','message','order_record','seller_description','other')),
  storage_bucket text not null check (storage_bucket = 'citymarket-dispute-evidence'),
  storage_path text not null check (char_length(storage_path) between 3 and 500),
  description text check (description is null or char_length(description) <= 500),
  created_at timestamptz not null default now(),
  unique(storage_bucket, storage_path)
);
alter table public.order_dispute_evidence enable row level security;
revoke all on public.order_dispute_evidence from public, anon, authenticated, service_role;

create table if not exists public.order_dispute_messages (
  id bigint generated always as identity primary key,
  dispute_id uuid not null references public.order_disputes(id) on delete restrict,
  author_id uuid not null references auth.users(id) on delete restrict,
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);
alter table public.order_dispute_messages enable row level security;
revoke all on public.order_dispute_messages from public, anon, authenticated, service_role;

create table if not exists public.citymarket_failed_delivery_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  seller_accepted_at timestamptz not null,
  refund_deadline timestamptz not null,
  product_refund_amount numeric(14,2) not null check (product_refund_amount >= 0),
  delivery_refund_amount numeric(14,2) not null check (delivery_refund_amount >= 0),
  platform_retained_amount numeric(14,2) not null check (platform_retained_amount >= 0),
  eligible_refund_amount numeric(14,2) not null check (eligible_refund_amount >= 0),
  recorded_paid_amount numeric(14,2) not null default 0 check (recorded_paid_amount >= 0),
  status text not null default 'eligible' check (status in ('eligible','awaiting_payment_record','approved','processed','cancelled','disputed')),
  is_simulated boolean not null default true check (is_simulated = true),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.citymarket_failed_delivery_refunds enable row level security;
revoke all on public.citymarket_failed_delivery_refunds from public, anon, authenticated, service_role;

-- Read-only policy snapshot for signed-in order participants.
create or replace function public.citymarket_get_buyer_protection_rules()
returns table(complaint_window_hours integer, failed_delivery_hours integer)
language plpgsql security definer stable set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in required.' using errcode='42501'; end if;
  return query select r.complaint_window_hours,r.failed_delivery_hours
    from public.citymarket_buyer_protection_rules r where r.rule_key='default';
end;
$$;
revoke all on function public.citymarket_get_buyer_protection_rules() from public, anon;
grant execute on function public.citymarket_get_buyer_protection_rules() to authenticated;

-- Founder-only configuration; the failed-delivery deadline is intentionally fixed at 72 hours.
create or replace function public.citymarket_update_complaint_window(p_hours integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder permission required.' using errcode='42501';
  end if;
  if p_hours is null or p_hours not between 1 and 720 then
    raise exception 'Complaint window must be between 1 and 720 hours.' using errcode='22023';
  end if;
  update public.citymarket_buyer_protection_rules
    set complaint_window_hours=p_hours,updated_by=auth.uid(),updated_at=now()
    where rule_key='default';
end;
$$;
revoke all on function public.citymarket_update_complaint_window(integer) from public, anon;
grant execute on function public.citymarket_update_complaint_window(integer) to authenticated;

-- Buyer opens one complaint per order within the configured post-confirmation window.
create or replace function public.buyer_open_order_dispute(
  p_order_id uuid,p_category text,p_description text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_hours integer;
  v_confirmed_at timestamptz;
  v_dispute uuid;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Sign in with an active buyer account.' using errcode='42501';
  end if;
  select * into v_order from public.orders where id=p_order_id and buyer_id=v_uid for update;
  if not found then raise exception 'Order not found.' using errcode='P0002'; end if;
  if v_order.status not in ('delivery_confirmed','disputed') then
    raise exception 'A complaint can be opened after delivery confirmation.' using errcode='22023';
  end if;
  select complaint_window_hours into v_hours from public.citymarket_buyer_protection_rules where rule_key='default';
  v_confirmed_at := coalesce(v_order.delivery_confirmed_at,
    (select max(e.created_at) from public.order_events e where e.order_id=v_order.id and e.status='delivery_confirmed'));
  if v_confirmed_at is null or now() > v_confirmed_at + make_interval(hours => v_hours) then
    raise exception 'The buyer complaint window has expired.' using errcode='22023';
  end if;
  if p_category not in ('damaged','incorrect_item','missing_item','misdescribed','suspected_fraud','delivery_problem','incomplete_order','other')
     or p_description is null or char_length(btrim(p_description)) not between 10 and 4000 then
    raise exception 'Provide a valid complaint category and description.' using errcode='22023';
  end if;
  insert into public.order_disputes(order_id,buyer_id,seller_id,category,buyer_description,complaint_deadline)
  values(v_order.id,v_uid,v_order.seller_id,p_category,btrim(p_description),v_confirmed_at+make_interval(hours => v_hours))
  returning id into v_dispute;
  update public.orders set status='disputed' where id=v_order.id;
  insert into public.order_events(order_id,status,note,created_by)
    values(v_order.id,'disputed','Buyer opened a protection dispute; simulated settlement is blocked pending authorised resolution.',v_uid);
  return v_dispute;
end;
$$;
revoke all on function public.buyer_open_order_dispute(uuid,text,text) from public, anon;
grant execute on function public.buyer_open_order_dispute(uuid,text,text) to authenticated;

create or replace function public.seller_respond_order_dispute(p_dispute_id uuid,p_response text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_dispute public.order_disputes%rowtype;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then raise exception 'Not authorised.' using errcode='42501'; end if;
  select * into v_dispute from public.order_disputes where id=p_dispute_id and seller_id=v_uid for update;
  if not found then raise exception 'Dispute not found.' using errcode='P0002'; end if;
  if v_dispute.status not in ('open','seller_responded','under_review') then
    raise exception 'This dispute no longer accepts seller responses.' using errcode='22023';
  end if;
  if p_response is null or char_length(btrim(p_response)) not between 10 and 4000 then
    raise exception 'Provide a seller response between 10 and 4,000 characters.' using errcode='22023';
  end if;
  update public.order_disputes set seller_response=btrim(p_response),seller_responded_at=now(),
    status='seller_responded',updated_at=now() where id=p_dispute_id;
  insert into public.order_dispute_messages(dispute_id,author_id,message)
    values(p_dispute_id,v_uid,btrim(p_response));
end;
$$;
revoke all on function public.seller_respond_order_dispute(uuid,text) from public, anon;
grant execute on function public.seller_respond_order_dispute(uuid,text) to authenticated;

create or replace function public.order_dispute_add_message(p_dispute_id uuid,p_message text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_dispute public.order_disputes%rowtype; v_id bigint;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then raise exception 'Not authorised.' using errcode='42501'; end if;
  select * into v_dispute from public.order_disputes where id=p_dispute_id for update;
  if not found or v_uid not in (v_dispute.buyer_id,v_dispute.seller_id) then
    raise exception 'Dispute not found.' using errcode='P0002';
  end if;
  if v_dispute.status in ('resolved_buyer','resolved_seller','refund_approved','return_required','replacement_approved','rejected','closed') then
    raise exception 'This dispute is closed to new messages.' using errcode='22023';
  end if;
  if p_message is null or char_length(btrim(p_message)) not between 1 and 4000 then
    raise exception 'Message must be between 1 and 4,000 characters.' using errcode='22023';
  end if;
  insert into public.order_dispute_messages(dispute_id,author_id,message)
    values(p_dispute_id,v_uid,btrim(p_message)) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.order_dispute_add_message(uuid,text) from public, anon;
grant execute on function public.order_dispute_add_message(uuid,text) to authenticated;

-- Evidence is metadata-only here; private Storage upload/download policies are a separate integration step.
create or replace function public.order_dispute_add_evidence(
  p_dispute_id uuid,p_evidence_kind text,p_storage_path text,p_description text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_dispute public.order_disputes%rowtype; v_id uuid;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then raise exception 'Not authorised.' using errcode='42501'; end if;
  select * into v_dispute from public.order_disputes where id=p_dispute_id for update;
  if not found or (v_uid not in (v_dispute.buyer_id,v_dispute.seller_id)
      and not public.has_admin_permission('order_management')) then
    raise exception 'Dispute not found.' using errcode='P0002';
  end if;
  if v_dispute.status in ('resolved_buyer','resolved_seller','refund_approved','return_required','replacement_approved','rejected','closed')
     or p_evidence_kind not in ('product_photo','delivery_photo','message','order_record','seller_description','other')
     or p_storage_path is null or char_length(p_storage_path) not between 3 and 500
     or p_storage_path !~ ('^'||p_dispute_id::text||'/[A-Za-z0-9._/-]+$')
     or position('..' in p_storage_path)>0 then
    raise exception 'Invalid or closed dispute evidence.' using errcode='22023';
  end if;
  insert into public.order_dispute_evidence(dispute_id,uploaded_by,evidence_kind,storage_bucket,storage_path,description)
    values(p_dispute_id,v_uid,p_evidence_kind,'citymarket-dispute-evidence',p_storage_path,nullif(btrim(p_description),'')) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.order_dispute_add_evidence(uuid,text,text,text) from public, anon;
grant execute on function public.order_dispute_add_evidence(uuid,text,text,text) to authenticated;

-- Authorised order-management admin records a final, reasoned outcome.
create or replace function public.admin_resolve_order_dispute(
  p_dispute_id uuid,p_decision text,p_reason text,p_amount numeric default 0
) returns void language plpgsql security definer set search_path = ''
as $$
declare v_dispute public.order_disputes%rowtype; v_order public.orders%rowtype;
  v_platform_fee numeric(14,2); v_max_refund numeric(14,2);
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
  v_platform_fee := coalesce(
    (select a.platform_amount from public.order_delivery_fee_allocations a where a.order_id=v_order.id),
    round(v_order.delivery_fee*0.10,2)
  );
  v_max_refund := greatest(0,v_order.total-v_platform_fee);
  if p_decision not in ('full_refund','partial_refund','return','replacement','reject','no_action')
     or p_reason is null or char_length(btrim(p_reason)) not between 10 and 2000
     or p_amount is null or p_amount < 0 or p_amount > v_max_refund
     or p_amount <> round(p_amount,2) then
    raise exception 'Invalid dispute decision or refund amount; the CITYMarket 10%% delivery service fee is not refundable.' using errcode='22023';
  end if;
  if p_decision='full_refund' and p_amount <> v_max_refund then
    raise exception 'A full refund must equal the refundable order amount after the 10%% CITYMarket delivery service fee.' using errcode='22023';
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
  -- Approval is not a completed refund. Refund-approved cases remain disputed
  -- until the service-role worker posts the idempotent simulated ledger refund.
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
revoke all on function public.admin_resolve_order_dispute(uuid,text,text,numeric) from public, anon;
grant execute on function public.admin_resolve_order_dispute(uuid,text,text,numeric) to authenticated;

-- Deadline worker: service-role only. It records eligibility once and never fabricates a payment.
create or replace function public.citymarket_record_failed_delivery_refunds()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_count integer := 0; r record; v_platform numeric(14,2); v_delivery_refund numeric(14,2);
  v_paid numeric(14,2); v_product_refund numeric(14,2); v_refundable_delivery numeric(14,2);
begin
  if coalesce(current_setting('request.jwt.claim.role',true),auth.role(),'') <> 'service_role' then raise exception 'Not authorised.' using errcode='42501'; end if;
  for r in
    select o.* from public.orders o
    where o.accepted_at is not null
      and now() >= o.accepted_at + interval '72 hours'
      and o.status not in ('delivery_confirmed','delivered','cancelled','rejected','refunded','disputed','returned')
      and not exists(select 1 from public.citymarket_failed_delivery_refunds f where f.order_id=o.id)
    for update skip locked
  loop
    select coalesce(a.platform_amount,round(r.delivery_fee*0.10,2)),
      greatest(0,r.delivery_fee-coalesce(a.platform_amount,round(r.delivery_fee*0.10,2)))
      into v_platform,v_delivery_refund
      from (select 1) x left join public.order_delivery_fee_allocations a on a.order_id=r.id;
    select coalesce(sum(e.amount) filter(where e.direction='debit'),0)::numeric(14,2)
      into v_paid
      from public.financial_transactions t
      join public.financial_ledger_entries e on e.transaction_id=t.id
      where t.order_id=r.id and t.transaction_type='simulated_payment' and t.status='posted';
    -- Never record a refund greater than the amount evidenced by the original
    -- simulated payment. Apply paid value to the product first, then refundable
    -- delivery-fee allocation; CITYMarket's 10% share is excluded.
    if v_paid > 0 then
      v_product_refund := least(v_paid,r.subtotal);
      v_refundable_delivery := least(greatest(v_paid-v_product_refund,0),v_delivery_refund);
    else
      -- Record the maximum policy amount while waiting for a payment record.
      -- The posting function will cap this amount to the actual paid balance.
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
    -- Eligibility is not the same as a completed refund. Keep the order status
    -- unchanged until an authorised, payment-backed refund operation is implemented.
    v_count := v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.citymarket_record_failed_delivery_refunds() from public, anon, authenticated;
grant execute on function public.citymarket_record_failed_delivery_refunds() to service_role;

-- Participant-scoped read policies; writes remain RPC-only.
grant select on public.order_disputes, public.order_dispute_evidence,
  public.order_dispute_messages, public.citymarket_failed_delivery_refunds
  to authenticated;
create policy order_disputes_participant_read on public.order_disputes for select to authenticated
  using (buyer_id=auth.uid() or seller_id=auth.uid() or public.has_admin_permission('order_management'));
create policy order_dispute_evidence_participant_read on public.order_dispute_evidence for select to authenticated
  using (exists(select 1 from public.order_disputes d where d.id=dispute_id
    and (d.buyer_id=auth.uid() or d.seller_id=auth.uid() or public.has_admin_permission('order_management'))));
create policy order_dispute_messages_participant_read on public.order_dispute_messages for select to authenticated
  using (exists(select 1 from public.order_disputes d where d.id=dispute_id
    and (d.buyer_id=auth.uid() or d.seller_id=auth.uid() or public.has_admin_permission('order_management'))));
create policy citymarket_failed_delivery_refunds_buyer_admin_read on public.citymarket_failed_delivery_refunds for select to authenticated
  using (buyer_id=auth.uid() or public.has_admin_permission('order_management'));

comment on table public.order_disputes is 'CITYMarket buyer-protection dispute cases. Order status disputed prevents normal workflow progression.';
comment on table public.order_dispute_evidence is 'Private dispute evidence metadata. Storage bucket access must be restricted separately before uploads are enabled.';
comment on table public.citymarket_failed_delivery_refunds is 'Simulated failed-delivery refund eligibility. No actual payment or cash movement occurs.';

-- Capture the buyer's actual acceptance timestamp once. Agent arrival is not
-- delivery acceptance; this timestamp starts the 48-hour complaint window.
create or replace function public.citymarket_capture_delivery_confirmation_time()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status='delivery_confirmed' and old.status is distinct from new.status
     and new.delivery_confirmed_at is null then
    new.delivery_confirmed_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.citymarket_capture_delivery_confirmation_time() from public,anon,authenticated;
drop trigger if exists citymarket_capture_delivery_confirmation_time on public.orders;
create trigger citymarket_capture_delivery_confirmation_time
before update of status on public.orders
for each row execute function public.citymarket_capture_delivery_confirmation_time();
