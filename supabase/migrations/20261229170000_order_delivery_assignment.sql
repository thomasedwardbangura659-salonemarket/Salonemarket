-- CITYMarket Prompt 3: controlled seller order and delivery-agent assignment.
-- Additive only. Existing orders, items, checkout and Transport driver tables are preserved.

alter table public.orders
  add column if not exists delivery_agent_id uuid
    references public.seller_delivery_agents(id) on delete restrict,
  add column if not exists delivery_assigned_at timestamptz,
  add column if not exists delivery_ready_at timestamptz,
  add column if not exists delivery_collected_at timestamptz,
  add column if not exists delivery_out_at timestamptz,
  add column if not exists delivered_awaiting_confirmation_at timestamptz;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in (
  'pending','confirmed','processing','shipped','delivered','cancelled',
  'accepted','preparing','awaiting_agent_assignment','assigned',
  'ready_for_collection','collected','out_for_delivery',
  'delivered_awaiting_confirmation','delivery_confirmed','disputed','returned','refunded'
));

alter table public.order_events drop constraint if exists order_events_status_check;
alter table public.order_events add constraint order_events_status_check check (status in (
  'pending','confirmed','processing','shipped','delivered','cancelled',
  'accepted','preparing','awaiting_agent_assignment','assigned',
  'ready_for_collection','collected','out_for_delivery',
  'delivered_awaiting_confirmation','delivery_confirmed','disputed','returned','refunded'
));

create table if not exists public.order_delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  agent_id uuid not null references public.seller_delivery_agents(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'active'
    check (status in ('active','reassigned','completed','cancelled')),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists order_delivery_one_active_assignment
  on public.order_delivery_assignments(order_id) where status = 'active';
create index if not exists order_delivery_agent_active_idx
  on public.order_delivery_assignments(agent_id, assigned_at desc);
create index if not exists order_delivery_seller_idx
  on public.order_delivery_assignments(seller_id, assigned_at desc);

create table if not exists public.order_delivery_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  assignment_id uuid references public.order_delivery_assignments(id) on delete set null,
  agent_id uuid references public.seller_delivery_agents(id) on delete set null,
  actor_type text not null check (actor_type in ('seller','delivery_agent','system')),
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'assigned','reassigned','ready_for_collection','collected',
    'out_for_delivery','delivered_awaiting_confirmation','cancelled'
  )),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists order_delivery_events_order_idx
  on public.order_delivery_events(order_id, created_at asc);

alter table public.order_delivery_assignments enable row level security;
alter table public.order_delivery_events enable row level security;
revoke all on public.order_delivery_assignments from anon, authenticated;
revoke all on public.order_delivery_events from anon, authenticated;
grant select on public.order_delivery_events to authenticated;
grant all on public.order_delivery_assignments to service_role;
grant all on public.order_delivery_events to service_role;

drop policy if exists order_delivery_events_buyer_seller_read on public.order_delivery_events;
create policy order_delivery_events_buyer_seller_read
  on public.order_delivery_events for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_delivery_events.order_id
      and (o.buyer_id = auth.uid() or o.seller_id = auth.uid())
  ));

create or replace function public.order_status_transition_allowed(p_from text, p_to text)
returns boolean language sql immutable set search_path = '' as $$
  select
    (p_from = 'pending' and p_to in ('confirmed','accepted','cancelled'))
    or (p_from = 'confirmed' and p_to in ('processing','awaiting_agent_assignment','cancelled'))
    or (p_from = 'processing' and p_to in ('awaiting_agent_assignment','ready_for_collection','cancelled'))
    or (p_from = 'accepted' and p_to in ('preparing','awaiting_agent_assignment','cancelled'))
    or (p_from = 'preparing' and p_to in ('awaiting_agent_assignment','cancelled'))
    or (p_from = 'awaiting_agent_assignment' and p_to in ('assigned','cancelled'))
    or (p_from = 'assigned' and p_to in ('ready_for_collection','cancelled'))
    or (p_from = 'ready_for_collection' and p_to in ('collected','cancelled'))
    or (p_from = 'collected' and p_to = 'out_for_delivery')
    or (p_from = 'out_for_delivery' and p_to = 'delivered_awaiting_confirmation')
    or (p_from = 'delivered_awaiting_confirmation' and p_to in ('delivery_confirmed','disputed'))
    or (p_from = 'disputed' and p_to in ('returned','refunded','delivery_confirmed'))
    or (p_from = 'returned' and p_to = 'refunded')
    or (p_from = 'shipped' and p_to = 'delivered');
$$;

create or replace function public.seller_update_order_status(
  p_order_id uuid, p_status text, p_note text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note,'')), '');
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Sign in with an active seller account.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('confirmed','processing','accepted','preparing','awaiting_agent_assignment','ready_for_collection','cancelled') then
    raise exception 'This status must be changed through the delivery assignment workflow.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note,'')) > 500 then
    raise exception 'Keep the status note under 500 characters.' using errcode = '22023';
  end if;
  select * into v_order from public.orders
    where id = p_order_id and seller_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  if not public.order_status_transition_allowed(v_order.status,p_status) then
    raise exception 'This order cannot move from % to %.',v_order.status,p_status using errcode = '22023';
  end if;
  if p_status = 'cancelled' and v_note is null then
    raise exception 'Add a cancellation reason.' using errcode = '22023';
  end if;
  update public.orders set status = p_status,
    delivery_ready_at = case when p_status='ready_for_collection' then now() else delivery_ready_at end
    where id = p_order_id;
  if p_status = 'cancelled' then
    perform public.order_restock_items(p_order_id);
    update public.order_delivery_assignments set status='cancelled',ended_at=now()
      where order_id=p_order_id and status='active';
  end if;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,p_status,coalesce(v_note,'Seller updated the order.'),v_uid);
end;
$$;
revoke all on function public.seller_update_order_status(uuid,text,text) from public,anon;
grant execute on function public.seller_update_order_status(uuid,text,text) to authenticated,service_role;

create or replace function public.seller_assign_delivery_agent(p_order_id uuid,p_agent_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_agent public.seller_delivery_agents%rowtype;
  v_assignment uuid;
  v_active_count integer := 0;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Sign in with an active seller account.' using errcode='42501';
  end if;
  select * into v_order from public.orders where id=p_order_id and seller_id=v_uid for update;
  if not found then raise exception 'Order not found.' using errcode='P0002'; end if;
  if v_order.status not in ('confirmed','processing','accepted','preparing','awaiting_agent_assignment','assigned') then
    raise exception 'This order is not ready for agent assignment.' using errcode='22023';
  end if;
  select * into v_agent from public.seller_delivery_agents
    where id=p_agent_id and seller_user_id=v_uid for update;
  if not found or v_agent.status <> 'active' then
    raise exception 'Choose an active delivery agent registered by your store.' using errcode='42501';
  end if;
  update public.order_delivery_assignments set status='reassigned',ended_at=now()
    where order_id=p_order_id and status='active';
  get diagnostics v_active_count = row_count;
  insert into public.order_delivery_assignments(order_id,seller_id,agent_id,assigned_by)
    values(p_order_id,v_uid,p_agent_id,v_uid) returning id into v_assignment;
  update public.orders set delivery_agent_id=p_agent_id,delivery_assigned_at=now(),status='assigned'
    where id=p_order_id;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,'assigned','Delivery agent assigned.',v_uid);
  insert into public.order_delivery_events(order_id,assignment_id,agent_id,actor_type,actor_user_id,event_type,note)
    values(p_order_id,v_assignment,p_agent_id,'seller',v_uid,
      case when v_active_count > 0 then 'reassigned' else 'assigned' end,'Seller assigned a delivery agent.');
  return v_assignment;
end;
$$;
revoke all on function public.seller_assign_delivery_agent(uuid,uuid) from public,anon;
grant execute on function public.seller_assign_delivery_agent(uuid,uuid) to authenticated,service_role;


-- Immediately revoke agent sessions when a seller suspends or deactivates an agent.
create or replace function public.revoke_seller_delivery_agent_sessions_on_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'active' and new.status in ('suspended','deactivated') then
    update public.seller_delivery_agent_sessions
      set revoked_at = coalesce(revoked_at, now())
      where agent_id = new.id and revoked_at is null;
  end if;
  return new;
end;
$$;
revoke all on function public.revoke_seller_delivery_agent_sessions_on_status_change() from public,anon,authenticated;
drop trigger if exists seller_delivery_agent_revoke_sessions on public.seller_delivery_agents;
create trigger seller_delivery_agent_revoke_sessions
  after update of status on public.seller_delivery_agents
  for each row when (old.status is distinct from new.status)
  execute function public.revoke_seller_delivery_agent_sessions_on_status_change();

create or replace function public.agent_update_order_delivery_status(
  p_agent_id uuid,p_order_id uuid,p_status text,p_note text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_assignment public.order_delivery_assignments%rowtype;
  v_agent_status text;
  v_note text := nullif(btrim(coalesce(p_note,'')), '');
begin
  if p_agent_id is null then raise exception 'Agent session required.' using errcode='42501'; end if;
  if p_status is null or p_status not in ('collected','out_for_delivery','delivered_awaiting_confirmation') then
    raise exception 'Invalid delivery status.' using errcode='22023';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Order not found.' using errcode='P0002'; end if;
  select a.status into v_agent_status from public.seller_delivery_agents a where a.id=p_agent_id for update;
  if v_agent_status is distinct from 'active' then raise exception 'Delivery agent account is not active.' using errcode='42501'; end if;
  select * into v_assignment from public.order_delivery_assignments
    where order_id=p_order_id and agent_id=p_agent_id and status='active' for update;
  if not found then raise exception 'This order is not assigned to your account.' using errcode='42501'; end if;
  if not public.order_status_transition_allowed(v_order.status,p_status) then
    raise exception 'This delivery cannot move from % to %.',v_order.status,p_status using errcode='22023';
  end if;
  update public.orders set status=p_status,
    delivery_collected_at=case when p_status='collected' then now() else delivery_collected_at end,
    delivery_out_at=case when p_status='out_for_delivery' then now() else delivery_out_at end,
    delivered_awaiting_confirmation_at=case when p_status='delivered_awaiting_confirmation' then now() else delivered_awaiting_confirmation_at end
    where id=p_order_id;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,p_status,coalesce(v_note,'Delivery agent updated the delivery.'),null);
  insert into public.order_delivery_events(order_id,assignment_id,agent_id,actor_type,event_type,note)
    values(p_order_id,v_assignment.id,p_agent_id,'delivery_agent',p_status,v_note);
end;
$$;
revoke all on function public.agent_update_order_delivery_status(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.agent_update_order_delivery_status(uuid,uuid,text,text) to service_role;

-- Existing checkout continues to create pending orders and preserve its stock/idempotency logic.
-- No delivery pricing, distance calculation, wallet, payment or settlement is introduced here.

-- Durable in-app order notifications for buyer and seller accounts.
create table if not exists public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  body text not null check (char_length(btrim(body)) between 2 and 500),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists order_notifications_user_created_idx
  on public.order_notifications(user_id,created_at desc);
alter table public.order_notifications enable row level security;
revoke all on public.order_notifications from anon,authenticated;
grant select on public.order_notifications to authenticated;
grant all on public.order_notifications to service_role;
drop policy if exists order_notifications_select_own on public.order_notifications;
create policy order_notifications_select_own on public.order_notifications
  for select to authenticated using (user_id=auth.uid());

create or replace function public.notify_order_parties_on_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_label text;
  v_body text;
begin
  select * into v_order from public.orders where id=new.order_id;
  if not found then return new; end if;
  v_label := replace(initcap(replace(new.status,'_',' ')),'Awaiting Agent','Awaiting Delivery Agent');
  v_body := coalesce(nullif(new.note,''),'Your CITYMarket order has an update.');
  insert into public.order_notifications(user_id,order_id,status,title,body)
    values
      (v_order.buyer_id,v_order.id,new.status,'Order update: '||v_label,v_body),
      (v_order.seller_id,v_order.id,new.status,'Order update: '||v_label,v_body);
  return new;
end;
$$;
revoke all on function public.notify_order_parties_on_event() from public,anon,authenticated;
drop trigger if exists order_events_notify_parties on public.order_events;
create trigger order_events_notify_parties after insert on public.order_events
  for each row execute function public.notify_order_parties_on_event();

