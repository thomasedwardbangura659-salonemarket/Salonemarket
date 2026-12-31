-- CITYMarket Prompt 8: provider-neutral payment architecture (TEST ONLY).
-- Additive schema only. This migration is for disposable CI/development databases.
-- It does not create a live payment route, connect a provider, move funds or touch production.
-- Every intent is explicitly test-mode and simulated. Live payments are not representable
-- by this schema until a separately reviewed and authorised migration is approved.

create table if not exists public.citymarket_payment_intents (
  id uuid primary key default gen_random_uuid(),
  internal_reference text not null unique
    check (char_length(btrim(internal_reference)) between 12 and 120),
  order_id uuid not null references public.orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  provider text not null check (provider in (
    'simulator','monime','orange_money','afrimoney','bank','aggregator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  integration_mode text not null check (integration_mode in ('simulated','sandbox')),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 99999999999999),
  currency text not null default 'SLE' check (currency = 'SLE'),
  idempotency_key text not null unique
    check (char_length(btrim(idempotency_key)) between 12 and 160),
  provider_transaction_reference text,
  provider_checkout_url text
    check (provider_checkout_url is null or provider_checkout_url ~ '^https://'),
  status text not null default 'created' check (status in (
    'created','pending','requires_action','processing','succeeded',
    'failed','cancelled','expired','refund_pending','refunded','manual_review'
  )),
  provider_status text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint citymarket_payment_mode_matches_provider check (
    (provider = 'simulator' and integration_mode = 'simulated')
    or (provider <> 'simulator' and integration_mode = 'sandbox')
  ),
  constraint citymarket_payment_provider_ref_length check (
    provider_transaction_reference is null
    or char_length(provider_transaction_reference) between 1 and 180
  )
);

create index if not exists citymarket_payment_intents_order_idx
  on public.citymarket_payment_intents(order_id, created_at desc);
create index if not exists citymarket_payment_intents_buyer_idx
  on public.citymarket_payment_intents(buyer_id, created_at desc);
create unique index if not exists citymarket_payment_intents_provider_ref_unique
  on public.citymarket_payment_intents(provider, provider_transaction_reference)
  where provider_transaction_reference is not null;
create unique index if not exists citymarket_payment_intents_one_open_per_order
  on public.citymarket_payment_intents(order_id)
  where status in ('created','pending','requires_action','processing','succeeded','refund_pending','manual_review');

create table if not exists public.citymarket_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid references public.citymarket_payment_intents(id) on delete restrict,
  provider text not null check (provider in (
    'simulator','monime','orange_money','afrimoney','bank','aggregator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  external_event_id text not null
    check (char_length(btrim(external_event_id)) between 1 and 180),
  event_type text not null check (char_length(btrim(event_type)) between 1 and 120),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  signature_verified boolean not null default false,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed','manual_review')),
  processing_note text check (processing_note is null or char_length(processing_note) <= 500),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique(provider, environment, external_event_id)
);

create index if not exists citymarket_payment_provider_events_intent_idx
  on public.citymarket_payment_provider_events(payment_intent_id, received_at desc);

create table if not exists public.citymarket_payment_reconciliation_items (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid references public.citymarket_payment_intents(id) on delete restrict,
  provider text not null check (provider in (
    'simulator','monime','orange_money','afrimoney','bank','aggregator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  provider_transaction_reference text,
  internal_reference text,
  expected_amount_minor bigint check (expected_amount_minor is null or expected_amount_minor >= 0),
  provider_amount_minor bigint check (provider_amount_minor is null or provider_amount_minor >= 0),
  currency text not null default 'SLE' check (currency = 'SLE'),
  result text not null check (result in (
    'matched','missing_internal','missing_provider','amount_mismatch',
    'currency_mismatch','duplicate','manual_review'
  )),
  evidence_sha256 text check (evidence_sha256 is null or evidence_sha256 ~ '^[0-9a-f]{64}$'),
  note text check (note is null or char_length(note) <= 500),
  reconciled_at timestamptz not null default now()
);

alter table public.citymarket_payment_intents enable row level security;
alter table public.citymarket_payment_provider_events enable row level security;
alter table public.citymarket_payment_reconciliation_items enable row level security;

revoke all on public.citymarket_payment_intents from public, anon, authenticated;
revoke all on public.citymarket_payment_provider_events from public, anon, authenticated;
revoke all on public.citymarket_payment_reconciliation_items from public, anon, authenticated;

grant select, insert, update on public.citymarket_payment_intents to service_role;
grant select, insert, update on public.citymarket_payment_provider_events to service_role;
grant select, insert on public.citymarket_payment_reconciliation_items to service_role;
revoke delete, truncate, references, trigger on public.citymarket_payment_intents from service_role;
revoke update, delete, truncate, references, trigger on public.citymarket_payment_reconciliation_items from service_role;

revoke delete, truncate, references, trigger on public.citymarket_payment_provider_events from service_role;

create or replace function public.citymarket_payment_intent_validate_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
begin
  if new.environment <> 'test' or new.status <> 'created'
     or new.provider_transaction_reference is not null
     or new.provider_checkout_url is not null
     or new.completed_at is not null then
    raise exception 'New payment intents must start in the isolated test state.'
      using errcode = '22023';
  end if;
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.buyer_id <> new.buyer_id then
    raise exception 'Payment intent buyer does not own the referenced order.'
      using errcode = '42501';
  end if;
  if v_order.currency <> new.currency
     or round(v_order.total * 100)::bigint <> new.amount_minor then
    raise exception 'Payment intent amount or currency does not match the persisted order.'
      using errcode = '23514';
  end if;
  if v_order.status in ('cancelled','rejected','disputed','returned','refunded') then
    raise exception 'Order state does not permit payment initiation.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.citymarket_payment_intent_validate_insert() from public, anon, authenticated;
drop trigger if exists citymarket_payment_intents_validate_insert on public.citymarket_payment_intents;
create trigger citymarket_payment_intents_validate_insert
  before insert on public.citymarket_payment_intents
  for each row execute function public.citymarket_payment_intent_validate_insert();

create or replace function public.citymarket_payment_intent_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payment intent records are retained for audit; deletion is forbidden.'
      using errcode = '55000';
  end if;
  if row(old.id,old.internal_reference,old.order_id,old.buyer_id,old.provider,
         old.environment,old.integration_mode,old.amount_minor,old.currency,
         old.idempotency_key,old.created_at)
     is distinct from
     row(new.id,new.internal_reference,new.order_id,new.buyer_id,new.provider,
         new.environment,new.integration_mode,new.amount_minor,new.currency,
         new.idempotency_key,new.created_at) then
    raise exception 'Payment intent identity and amount are immutable.'
      using errcode = '55000';
  end if;
  if old.status <> new.status and not (
    (old.status = 'created' and new.status in ('pending','cancelled','failed','manual_review'))
    or (old.status = 'pending' and new.status in ('requires_action','processing','succeeded','failed','cancelled','expired','manual_review'))
    or (old.status = 'requires_action' and new.status in ('processing','succeeded','failed','cancelled','expired','manual_review'))
    or (old.status = 'processing' and new.status in ('succeeded','failed','cancelled','manual_review'))
    or (old.status = 'succeeded' and new.status in ('refund_pending','refunded','manual_review'))
    or (old.status = 'refund_pending' and new.status in ('refunded','manual_review'))
  ) then
    raise exception 'Invalid payment intent state transition.'
      using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.citymarket_payment_intent_guard() from public, anon, authenticated;
drop trigger if exists citymarket_payment_intents_guard on public.citymarket_payment_intents;
create trigger citymarket_payment_intents_guard
  before update or delete on public.citymarket_payment_intents
  for each row execute function public.citymarket_payment_intent_guard();

create or replace function public.citymarket_payment_event_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Provider event receipts cannot be deleted.'
      using errcode = '55000';
  end if;
  if row(old.id,old.payment_intent_id,old.provider,old.environment,old.external_event_id,
         old.event_type,old.payload_sha256,old.received_at)
     is distinct from
     row(new.id,new.payment_intent_id,new.provider,new.environment,new.external_event_id,
         new.event_type,new.payload_sha256,new.received_at) then
    raise exception 'Provider event identity and payload digest are immutable.'
      using errcode = '55000';
  end if;
  if old.processing_status <> new.processing_status and not (
    old.processing_status = 'received'
    and new.processing_status in ('processed','ignored','failed','manual_review')
  ) then
    raise exception 'Invalid provider event processing transition.'
      using errcode = '55000';
  end if;
  if old.signature_verified and not new.signature_verified then
    raise exception 'A verified provider signature cannot be downgraded.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function public.citymarket_payment_event_immutable() from public, anon, authenticated;
drop trigger if exists citymarket_payment_provider_events_guard on public.citymarket_payment_provider_events;
create trigger citymarket_payment_provider_events_guard
  before update or delete on public.citymarket_payment_provider_events
  for each row execute function public.citymarket_payment_event_immutable();

comment on table public.citymarket_payment_intents is
  'CITYMarket Prompt 8 test-only payment intents. All rows must use test environment; no live money.';
comment on table public.citymarket_payment_provider_events is
  'Minimal provider webhook receipts; store a digest, not raw payloads or credentials.';
comment on table public.citymarket_payment_reconciliation_items is
  'Append-only test reconciliation evidence; never proof of real settlement.';
