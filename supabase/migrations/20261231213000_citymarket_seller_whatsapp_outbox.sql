-- Durable, additive queue for seller WhatsApp order alerts.
-- Existing orders and customer data are not modified.
create table if not exists public.citymarket_whatsapp_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  provider_message_id text,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists citymarket_whatsapp_outbox_pending_idx
  on public.citymarket_whatsapp_notification_outbox (available_at, created_at)
  where status in ('pending', 'failed');

alter table public.citymarket_whatsapp_notification_outbox enable row level security;
revoke all on public.citymarket_whatsapp_notification_outbox from anon, authenticated;
grant all on public.citymarket_whatsapp_notification_outbox to service_role;

create or replace function public.enqueue_citymarket_seller_whatsapp_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.citymarket_whatsapp_notification_outbox (order_id)
  values (new.id)
  on conflict (order_id) do nothing;
  return new;
end;
$function$;

revoke all on function public.enqueue_citymarket_seller_whatsapp_order() from public, anon, authenticated;

drop trigger if exists citymarket_enqueue_seller_whatsapp_order on public.orders;
create trigger citymarket_enqueue_seller_whatsapp_order
after insert on public.orders
for each row execute function public.enqueue_citymarket_seller_whatsapp_order();
