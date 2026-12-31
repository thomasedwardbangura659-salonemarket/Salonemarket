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

create or replace function public.claim_citymarket_seller_whatsapp_notifications(p_limit integer default 10)
returns table(order_id uuid, attempt_count integer)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_limit < 1 or p_limit > 50 then
    raise exception 'Invalid batch size.' using errcode = '22023';
  end if;

  return query
  with candidates as (
    select q.id
    from public.citymarket_whatsapp_notification_outbox q
    where (
      q.status in ('pending', 'failed')
      and q.available_at <= now()
    ) or (
      q.status = 'processing'
      and q.locked_at < now() - interval '10 minutes'
    )
    order by q.created_at
    for update skip locked
    limit p_limit
  )
  update public.citymarket_whatsapp_notification_outbox q
  set status = 'processing',
      attempt_count = q.attempt_count + 1,
      locked_at = now(),
      updated_at = now()
  from candidates c
  where q.id = c.id
  returning q.order_id, q.attempt_count;
end;
$function$;

revoke all on function public.claim_citymarket_seller_whatsapp_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_citymarket_seller_whatsapp_notifications(integer) to service_role;

create or replace function public.finish_citymarket_seller_whatsapp_notification(
  p_order_id uuid,
  p_status text,
  p_provider_message_id text default null,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_status not in ('sent', 'failed') then
    raise exception 'Invalid notification state.' using errcode = '22023';
  end if;

  update public.citymarket_whatsapp_notification_outbox
  set status = p_status,
      provider_message_id = case when p_status = 'sent' then p_provider_message_id else provider_message_id end,
      last_error_code = case when p_status = 'failed' then left(coalesce(p_error_code, 'provider_error'), 80) else null end,
      available_at = case when p_status = 'failed'
        then now() + make_interval(mins => least(60, greatest(1, attempt_count * 5)))
        else available_at end,
      locked_at = null,
      updated_at = now()
  where order_id = p_order_id;
end;
$function$;

revoke all on function public.finish_citymarket_seller_whatsapp_notification(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_citymarket_seller_whatsapp_notification(uuid, text, text, text) to service_role;
