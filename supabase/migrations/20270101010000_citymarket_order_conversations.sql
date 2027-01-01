-- CITYMarket private buyer/seller order conversations.
-- Review and apply through the normal migration approval process; this file is not run against production here.
create table if not exists public.order_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete restrict,
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists order_conversation_messages_order_created_idx
  on public.order_conversation_messages (order_id, created_at asc);

alter table public.order_conversation_messages enable row level security;

drop policy if exists "Order participants can read conversation messages" on public.order_conversation_messages;
create policy "Order participants can read conversation messages"
on public.order_conversation_messages for select to authenticated
using (
  exists (
    select 1 from public.orders o
    where o.id = order_conversation_messages.order_id
      and (o.buyer_id = (select auth.uid()) or o.seller_id = (select auth.uid()))
  )
);

drop policy if exists "Order participants can send conversation messages" on public.order_conversation_messages;
create policy "Order participants can send conversation messages"
on public.order_conversation_messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and exists (
    select 1 from public.orders o
    where o.id = order_conversation_messages.order_id
      and (o.buyer_id = (select auth.uid()) or o.seller_id = (select auth.uid()))
  )
);

revoke update, delete on public.order_conversation_messages from authenticated, anon;
grant select, insert on public.order_conversation_messages to authenticated;
