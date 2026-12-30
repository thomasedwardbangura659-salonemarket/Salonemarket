-- Recover webhook events left in processing after a worker crash or timeout.
-- A processing claim older than five minutes may be atomically reclaimed.
alter table public.payment_provider_webhook_events
  add column if not exists processing_started_at timestamptz;

create index if not exists payment_provider_webhook_events_processing_started_idx
  on public.payment_provider_webhook_events(processing_started_at)
  where processing_status = 'processing';
