-- CITYMarket Prompt 3: order fulfilment and seller-owned delivery assignment.
-- Additive only. Apply to a disposable test database first; never run automatically in production.

alter table public.orders
  add column if not exists delivery_agent_id uuid
    references public.seller_delivery_agents(id) on delete restrict,
  add column if not exists accepted_at timestamptz,
  add column if not exists assigned_at timestamptz,
  add column if not exists collected_at timestamptz,
  add column if not exists dispatched_at timestamptz,
  add column if not exists delivered_at timestamptz;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in (
  'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled',
  'rejected', 'preparing', 'awaiting_agent_assignment', 'assigned', 'ready_for_collection',
  'collected', 'out_for_delivery', 'delivered_awaiting_confirmation',
  'delivery_confirmed', 'disputed', 'returned', 'refunded'
));

alter table public.order_events drop constraint if exists order_events_status_check;
alter table public.order_events add constraint order_events_status_check check (status in (
  'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled',
  'rejected', 'preparing', 'awaiting_agent_assignment', 'assigned', 'ready_for_collection',
  'collected', 'out_for_delivery', 'delivered_awaiting_confirmation',
  'delivery_confirmed', 'disputed', 'returned', 'refunded'
));

create index if not exists orders_delivery_agent_idx
  on public.orders (delivery_agent_id, created_at desc)
  where delivery_agent_id is not null;

create index if not exists orders_seller_status_idx
  on public.orders (seller_id, status, created_at desc);

-- Seller accepts/rejects and prepares orders. Every change is locked, scoped,
-- validated, and appended to the existing order event history.
create or replace function public.seller_order_action(
  p_order_id uuid,
  p_action text,
  p_note text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_next text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Not authorised to manage orders.' using errcode = '42501';
  end if;
  if p_action not in ('accept', 'reject', 'prepare', 'ready_for_assignment') then
    raise exception 'Invalid order action.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Order note is too long.' using errcode = '22023';
  end if;

  select * into v_order from public.orders
  where id = p_order_id and seller_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;

  if p_action = 'accept' and v_order.status = 'pending' then
    v_next := 'confirmed';
  elsif p_action = 'reject' and v_order.status = 'pending' then
    v_next := 'rejected';
  elsif p_action = 'prepare' and v_order.status = 'confirmed' then
    v_next := 'preparing';
  elsif p_action = 'ready_for_assignment' and v_order.status = 'preparing' then
    v_next := 'awaiting_agent_assignment';
  else
    raise exception 'This action is not allowed for the current order status.' using errcode = '22023';
  end if;

  if p_action = 'reject' then
    if v_note is null then raise exception 'Provide a reason for rejecting this order.' using errcode = '22023'; end if;
    perform public.order_restock_items(v_order.id);
  end if;

  update public.orders
  set status = v_next,
      accepted_at = case when p_action = 'accept' then now() else accepted_at end
  where id = v_order.id;

  insert into public.order_events(order_id, status, note, created_by)
  values (v_order.id, v_next, coalesce(v_note,
    case p_action when 'accept' then 'Order accepted by seller.'
      when 'prepare' then 'Seller started preparing the order.' else null end), v_uid);
end;
$$;

revoke all on function public.seller_order_action(uuid,text,text) from public, anon;
grant execute on function public.seller_order_action(uuid,text,text) to authenticated;

-- Assignment can only target an active agent registered by this order's seller.
create or replace function public.seller_assign_delivery_agent(
  p_order_id uuid,
  p_agent_id uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Not authorised to assign deliveries.' using errcode = '42501';
  end if;

  select * into v_order from public.orders
  where id = p_order_id and seller_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;

  if v_order.status not in ('awaiting_agent_assignment', 'assigned', 'ready_for_collection') then
    raise exception 'This order is not ready for agent assignment.' using errcode = '22023';
  end if;

  -- Lock the agent row so concurrent seller requests cannot reserve the
  -- same agent for two different active deliveries.
  perform 1 from public.seller_delivery_agents a
  where a.id = p_agent_id and a.seller_user_id = v_uid and a.status = 'active'
  for update;
  if not found then
    raise exception 'Choose an active delivery agent registered by your store.' using errcode = '42501';
  end if;

  -- One agent handles one active delivery at a time. Reassignment of this
  -- same order is allowed; a second active order is not.
  if exists (
    select 1 from public.orders o
    where o.delivery_agent_id = p_agent_id
      and o.id <> v_order.id
      and o.status in (
        'assigned', 'ready_for_collection', 'collected',
        'out_for_delivery', 'delivered_awaiting_confirmation'
      )
  ) then
    raise exception 'This delivery agent already has an active delivery.' using errcode = '42501';
  end if;

  update public.orders set delivery_agent_id = p_agent_id,
    status = 'assigned', assigned_at = now()
  where id = v_order.id;

  insert into public.order_events(order_id,status,note,created_by)
  values (v_order.id,'assigned','Delivery assigned to a seller-registered agent.',v_uid);
end;
$$;

revoke all on function public.seller_assign_delivery_agent(uuid,uuid) from public, anon;
grant execute on function public.seller_assign_delivery_agent(uuid,uuid) to authenticated;

-- Agent status changes are invoked only by the server after validating the
-- private delivery-agent session. The agent/order relationship is rechecked here.
create or replace function public.delivery_agent_update_order(
  p_agent_id uuid,
  p_order_id uuid,
  p_status text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_agent public.seller_delivery_agents%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select * into v_agent from public.seller_delivery_agents
  where id = p_agent_id and status = 'active' for update;
  if not found then raise exception 'Active delivery agent not found.' using errcode = 'P0002'; end if;

  select * into v_order from public.orders
  where id = p_order_id and delivery_agent_id = p_agent_id
    and seller_id = v_agent.seller_user_id for update;
  if not found then raise exception 'Assignment not found.' using errcode = 'P0002'; end if;

  if (v_order.status = 'assigned' and p_status = 'ready_for_collection')
     or (v_order.status = 'ready_for_collection' and p_status = 'collected')
     or (v_order.status = 'collected' and p_status = 'out_for_delivery')
     or (v_order.status = 'out_for_delivery' and p_status = 'delivered_awaiting_confirmation') then
    update public.orders set status = p_status,
      collected_at = case when p_status = 'collected' then now() else collected_at end,
      dispatched_at = case when p_status = 'out_for_delivery' then now() else dispatched_at end,
      delivered_at = case when p_status = 'delivered_awaiting_confirmation' then now() else delivered_at end
    where id = v_order.id;
    insert into public.order_events(order_id,status,note,created_by)
    values (v_order.id,p_status,'Delivery agent updated the delivery progress.',null);
  else
    raise exception 'This delivery status transition is not allowed.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.delivery_agent_update_order(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.delivery_agent_update_order(uuid,uuid,text) to service_role;

-- Existing order RLS remains participant-scoped. Delivery agents use the
-- server-validated private session API and never receive direct table access.
comment on column public.orders.delivery_agent_id is
  'Seller-owned delivery agent assigned to this order; assignment is enforced by seller_assign_delivery_agent.';
