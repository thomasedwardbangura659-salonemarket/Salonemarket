-- CITYMarket Prompt 3: durable in-app order notifications.
-- Additive, private to server-side service role; no external messaging provider required.

create table if not exists public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  recipient_user_id uuid,
  recipient_agent_id uuid references public.seller_delivery_agents(id) on delete cascade,
  status text not null,
  title text not null check (char_length(title) between 1 and 120),
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint order_notifications_one_recipient check (
    (recipient_user_id is not null and recipient_agent_id is null)
    or (recipient_user_id is null and recipient_agent_id is not null)
  )
);

create index if not exists order_notifications_user_unread_idx
  on public.order_notifications(recipient_user_id, created_at desc)
  where recipient_user_id is not null and read_at is null;
create index if not exists order_notifications_agent_unread_idx
  on public.order_notifications(recipient_agent_id, created_at desc)
  where recipient_agent_id is not null and read_at is null;

alter table public.order_notifications enable row level security;
revoke all on public.order_notifications from public, anon, authenticated;
grant select, update on public.order_notifications to service_role;

create or replace function public.create_order_status_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_title text;
  v_message text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found then return new; end if;

  v_title := case new.status
    when 'confirmed' then 'Order accepted'
    when 'rejected' then 'Order rejected'
    when 'preparing' then 'Order being prepared'
    when 'awaiting_agent_assignment' then 'Preparing for delivery'
    when 'assigned' then 'Delivery agent assigned'
    when 'ready_for_collection' then 'Order ready for collection'
    when 'collected' then 'Order collected'
    when 'out_for_delivery' then 'Order out for delivery'
    when 'delivered_awaiting_confirmation' then 'Delivery arrived'
    when 'delivery_confirmed' then 'Delivery confirmed'
    when 'cancelled' then 'Order cancelled'
    when 'disputed' then 'Order disputed'
    when 'returned' then 'Order returned'
    when 'refunded' then 'Order refunded'
    else 'Order updated'
  end;
  v_message := coalesce(nullif(btrim(new.note), ''), 'Your order status is now ' || replace(new.status, '_', ' ') || '.');

  if v_order.buyer_id is not null and v_order.buyer_id is distinct from new.created_by then
    insert into public.order_notifications(order_id,recipient_user_id,status,title,message)
    values (v_order.id,v_order.buyer_id,new.status,v_title,v_message);
  end if;

  if v_order.seller_id is not null and v_order.seller_id is distinct from new.created_by then
    insert into public.order_notifications(order_id,recipient_user_id,status,title,message)
    values (v_order.id,v_order.seller_id,new.status,v_title,v_message);
  end if;

  if v_order.delivery_agent_id is not null and new.status in (
    'assigned','ready_for_collection','collected','out_for_delivery','delivered_awaiting_confirmation'
  ) then
    insert into public.order_notifications(order_id,recipient_agent_id,status,title,message)
    values (v_order.id,v_order.delivery_agent_id,new.status,v_title,v_message);
  end if;

  return new;
end;
$$;

drop trigger if exists order_status_notifications on public.order_events;
create trigger order_status_notifications
  after insert on public.order_events
  for each row execute function public.create_order_status_notifications();

revoke all on function public.create_order_status_notifications() from public, anon, authenticated;
