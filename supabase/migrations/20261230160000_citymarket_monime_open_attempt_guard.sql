-- Prevent concurrent browser retries from opening multiple unfinished Monime attempts.
-- Test integration only; no production deployment or money movement.
create unique index if not exists payment_provider_attempts_one_open_monime_order_idx
  on public.payment_provider_attempts(order_id, buyer_id)
  where provider_code = 'monime'
    and environment = 'test'
    and status in ('created', 'pending', 'unknown');
