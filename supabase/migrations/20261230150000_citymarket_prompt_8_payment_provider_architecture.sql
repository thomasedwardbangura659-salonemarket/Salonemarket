-- CITYMarket Prompt 8: provider-neutral external payment attempt and webhook inbox.
-- Additive only. Test environment only; no secrets or real-money credentials are stored.
-- Do not apply to production without explicit approval and a reviewed deployment plan.

create table if not exists public.payment_provider_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  provider_code text not null check (provider_code in (
    'orange_money','afrimoney','monime','tenkipay','smartpay','simulator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  merchant_reference text not null unique
    check (char_length(btrim(merchant_reference)) between 8 and 191),
  provider_reference text,
  idempotency_key text not null unique
    check (char_length(btrim(idempotency_key)) between 8 and 191),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'SLE' check (currency = 'SLE'),
  status text not null default 'created' check (status in (
    'created','pending','succeeded','failed','cancelled','expired',
    'refunded','partially_refunded','unknown'
  )),
  checkout_url text,
  provider_status text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider_code, environment, provider_reference)
);

create index if not exists payment_provider_attempts_order_idx
  on public.payment_provider_attempts(order_id, created_at desc);
create index if not exists payment_provider_attempts_status_idx
  on public.payment_provider_attempts(status, created_at)
  where status in ('created','pending','unknown');

create table if not exists public.payment_provider_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_code text not null check (provider_code in (
    'orange_money','afrimoney','monime','tenkipay','smartpay','simulator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  provider_event_id text not null
    check (char_length(btrim(provider_event_id)) between 1 and 191),
  event_type text not null check (char_length(btrim(event_type)) between 1 and 120),
  provider_reference text,
  merchant_reference text,
  signature_verified boolean not null default false check (signature_verified = true),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received' check (processing_status in (
    'received','processing','processed','ignored','failed'
  )),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique(provider_code, environment, provider_event_id)
);

create index if not exists payment_provider_webhook_events_pending_idx
  on public.payment_provider_webhook_events(received_at)
  where processing_status in ('received','failed');

create table if not exists public.payment_provider_refund_requests (
  id uuid primary key default gen_random_uuid(),
  payment_attempt_id uuid not null references public.payment_provider_attempts(id) on delete restrict,
  provider_code text not null check (provider_code in (
    'orange_money','afrimoney','monime','tenkipay','smartpay','simulator'
  )),
  environment text not null default 'test' check (environment = 'test'),
  merchant_refund_reference text not null unique
    check (char_length(btrim(merchant_refund_reference)) between 8 and 191),
  provider_refund_reference text,
  idempotency_key text not null unique
    check (char_length(btrim(idempotency_key)) between 8 and 191),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'SLE' check (currency = 'SLE'),
  status text not null default 'requested' check (status in (
    'requested','pending','succeeded','failed','unknown'
  )),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider_code, environment, provider_refund_reference)
);

alter table public.payment_provider_attempts enable row level security;
alter table public.payment_provider_webhook_events enable row level security;
alter table public.payment_provider_refund_requests enable row level security;

revoke all on public.payment_provider_attempts from public, anon, authenticated;
revoke all on public.payment_provider_webhook_events from public, anon, authenticated;
revoke all on public.payment_provider_refund_requests from public, anon, authenticated;

grant select, insert, update on public.payment_provider_attempts to service_role;
grant select, insert, update on public.payment_provider_webhook_events to service_role;
grant select, insert, update on public.payment_provider_refund_requests to service_role;

comment on table public.payment_provider_attempts is
  'Provider payment attempts. Test environment only; provider secrets are never stored here.';
comment on table public.payment_provider_webhook_events is
  'Webhook inbox. Insert only after provider-specific signature verification; event ID is deduplicated.';
comment on table public.payment_provider_refund_requests is
  'External refund request tracking linked to the original payment attempt; no money movement by this schema.';
