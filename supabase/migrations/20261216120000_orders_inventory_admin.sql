-- Salone Market — orders, inventory, buyer protection and admin oversight
-- Phase 3 additive migration. Adds:
--   * listing_inventory (seller-managed stock, decremented atomically at checkout)
--   * orders / order_items / order_events (single-seller orders with snapshots)
--   * account_suspensions (founder-controlled account restrictions)
--   * admin_audit_log (founder-only immutable-ish trail written by RPCs)
--   * place_order, seller_set_inventory, order status RPCs and admin RPCs
-- All client writes go through SECURITY DEFINER functions that re-check
-- ownership, founder status and row state inside PostgreSQL. Clients never
-- receive INSERT/UPDATE/DELETE grants on orders, items, events, inventory or
-- audit tables.

-- ---------------------------------------------------------------------------
-- 1. Inventory
-- ---------------------------------------------------------------------------

create table if not exists public.listing_inventory (
  listing_id uuid primary key references public.listings (id) on delete cascade,
  stock_quantity integer not null default 0 check (stock_quantity between 0 and 100000),
  updated_at timestamptz not null default now()
);

comment on table public.listing_inventory is
  'Seller-managed stock per listing. Written only through seller_set_inventory and checkout/order RPCs.';

-- Existing listings start at zero stock so no inventory is invented.
insert into public.listing_inventory (listing_id, stock_quantity)
select l.id, 0
from public.listings l
on conflict (listing_id) do nothing;

drop trigger if exists listing_inventory_set_updated_at on public.listing_inventory;
create trigger listing_inventory_set_updated_at
  before update on public.listing_inventory
  for each row execute function public.set_updated_at();

create or replace function public.create_listing_inventory()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.listing_inventory (listing_id, stock_quantity)
  values (new.id, 0)
  on conflict (listing_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.create_listing_inventory() from public, anon, authenticated;

drop trigger if exists listings_create_inventory on public.listings;
create trigger listings_create_inventory
  after insert on public.listings
  for each row execute function public.create_listing_inventory();

-- ---------------------------------------------------------------------------
-- 2. Account suspensions and helpers
-- ---------------------------------------------------------------------------

create table if not exists public.account_suspensions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  suspended_by uuid references auth.users (id) on delete set null,
  suspended_at timestamptz not null default now()
);

comment on table public.account_suspensions is
  'Founder-controlled account restrictions. Suspended accounts cannot place orders or use seller RPCs.';

create or replace function public.account_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.account_suspensions s where s.user_id = p_user_id
  );
$$;

revoke all on function public.account_is_suspended(uuid) from public, anon;
grant execute on function public.account_is_suspended(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Orders, items and events
-- ---------------------------------------------------------------------------

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users (id) on delete restrict,
  seller_id uuid not null references auth.users (id) on delete restrict,
  status text not null default 'pending' check (
    status in ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')
  ),
  currency text not null default 'SLE' check (currency = 'SLE'),
  subtotal numeric(14, 2) not null check (
    subtotal >= 0 and subtotal <> 'NaN'::numeric and subtotal <> 'Infinity'::numeric
  ),
  delivery_fee numeric(14, 2) not null default 0 check (delivery_fee >= 0),
  total numeric(14, 2) not null check (total = subtotal + delivery_fee),
  contact_name text not null check (char_length(btrim(contact_name)) between 2 and 120),
  contact_phone text not null check (char_length(btrim(contact_phone)) between 7 and 30),
  delivery_district_id uuid not null references public.districts (id) on delete restrict,
  delivery_locality_id uuid references public.localities (id) on delete restrict,
  delivery_address text not null check (char_length(btrim(delivery_address)) between 5 and 300),
  buyer_note text check (buyer_note is null or char_length(btrim(buyer_note)) <= 500),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (buyer_id, idempotency_key)
);

create index if not exists orders_buyer_idx
  on public.orders (buyer_id, created_at desc);
create index if not exists orders_seller_idx
  on public.orders (seller_id, created_at desc);
create index if not exists orders_status_idx
  on public.orders (status, created_at desc);

comment on table public.orders is
  'Single-seller buyer orders. Created and updated only through SECURITY DEFINER RPCs.';

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete restrict,
  seller_id uuid not null references auth.users (id) on delete restrict,
  title_snapshot text not null check (char_length(btrim(title_snapshot)) between 1 and 140),
  price_snapshot numeric(14, 2) not null check (price_snapshot >= 0),
  quantity integer not null check (quantity between 1 and 100),
  line_total numeric(14, 2) not null check (line_total = price_snapshot * quantity),
  created_at timestamptz not null default now(),
  unique (order_id, listing_id)
);

create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_seller_idx on public.order_items (seller_id, created_at desc);
create index if not exists order_items_listing_idx on public.order_items (listing_id);

create table if not exists public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  status text not null check (
    status in ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')
  ),
  note text check (note is null or char_length(btrim(note)) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists order_events_order_idx
  on public.order_events (order_id, created_at asc);

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 2 and 80),
  target_type text not null check (
    target_type in ('order', 'account', 'listing', 'seller', 'staff', 'category', 'location')
  ),
  target_id text not null check (char_length(target_id) between 1 and 120),
  details jsonb not null default '{}'::jsonb check (
    jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4096
  ),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Status transitions and restocking helpers
-- ---------------------------------------------------------------------------

create or replace function public.order_status_transition_allowed(
  p_from text,
  p_to text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_from = 'pending' and p_to in ('confirmed', 'cancelled'))
      or (p_from = 'confirmed' and p_to in ('processing', 'cancelled'))
      or (p_from = 'processing' and p_to in ('shipped', 'cancelled'))
      or (p_from = 'shipped' and p_to = 'delivered');
$$;

revoke all on function public.order_status_transition_allowed(text, text)
  from public, anon, authenticated;

create or replace function public.order_restock_items(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.listing_inventory (listing_id, stock_quantity, updated_at)
  select oi.listing_id, least(100000, oi.quantity), now()
  from public.order_items oi
  where oi.order_id = p_order_id
  on conflict (listing_id) do update
  set stock_quantity = least(
        100000,
        public.listing_inventory.stock_quantity + excluded.stock_quantity
      ),
      updated_at = now();
end;
$$;

revoke all on function public.order_restock_items(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Checkout RPC
-- ---------------------------------------------------------------------------

create or replace function public.place_order(
  p_items jsonb,
  p_contact_name text,
  p_contact_phone text,
  p_district_id uuid,
  p_locality_id uuid,
  p_delivery_address text,
  p_buyer_note text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing uuid;
  v_item_count integer;
  v_distinct_count integer;
  v_seller uuid;
  v_other_seller uuid;
  v_order_id uuid;
  v_subtotal numeric(14, 2) := 0;
  v_item record;
  v_listing record;
  v_price numeric(14, 2);
  v_line numeric(14, 2);
  v_stock integer;
  v_name text := btrim(coalesce(p_contact_name, ''));
  v_phone text := btrim(coalesce(p_contact_phone, ''));
  v_address text := btrim(coalesce(p_delivery_address, ''));
  v_note text := nullif(btrim(coalesce(p_buyer_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Sign in to place an order.' using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'Missing checkout reference.' using errcode = '22023';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'This account is suspended and cannot place orders.'
      using errcode = '42501';
  end if;

  select o.id into v_existing
  from public.orders o
  where o.buyer_id = v_uid
    and o.idempotency_key = p_idempotency_key;

  if found then
    return v_existing;
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Enter a contact name between 2 and 120 characters.'
      using errcode = '22023';
  end if;

  if char_length(v_phone) not between 7 and 30
     or v_phone !~ '^\+?[0-9][0-9[:space:]()-]{6,29}$' then
    raise exception 'Enter a valid contact phone number.' using errcode = '22023';
  end if;

  if char_length(v_address) not between 5 and 300 then
    raise exception 'Enter a delivery address between 5 and 300 characters.'
      using errcode = '22023';
  end if;

  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the order note under 500 characters.' using errcode = '22023';
  end if;

  if p_district_id is null or not exists (
    select 1 from public.districts d where d.id = p_district_id and d.is_active
  ) then
    raise exception 'Choose an active delivery district.' using errcode = '22023';
  end if;

  if p_locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = p_locality_id
      and l.district_id = p_district_id
      and l.is_active
  ) then
    raise exception 'Choose a valid town or community for the delivery district.'
      using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;

  v_item_count := jsonb_array_length(p_items);
  if v_item_count < 1 or v_item_count > 50 then
    raise exception 'Add between 1 and 50 items to checkout.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) <> 'object'
       or not (e ? 'listing_id')
       or not (e ? 'quantity')
       or jsonb_typeof(e->'listing_id') <> 'string'
       or jsonb_typeof(e->'quantity') <> 'number'
       or (e->>'listing_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'One or more cart items are invalid.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) e
    where (e->>'quantity') !~ '^[0-9]{1,3}$'
  ) then
    raise exception 'One or more cart quantities are invalid.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) e
    where (e->>'quantity')::integer not between 1 and 100
  ) then
    raise exception 'Order quantities must be between 1 and 100.' using errcode = '22023';
  end if;

  select count(*), count(distinct e->>'listing_id')
  into v_item_count, v_distinct_count
  from jsonb_array_elements(p_items) e;

  if v_item_count <> v_distinct_count then
    raise exception 'Each listing can appear only once in an order.'
      using errcode = '22023';
  end if;

  for v_item in
    select (e->>'listing_id')::uuid as listing_id,
           (e->>'quantity')::integer as quantity
    from jsonb_array_elements(p_items) e
    order by e->>'listing_id' asc
  loop
    select l.id, l.title, l.price, l.seller_id
      into v_listing
    from public.listings l
    where l.id = v_item.listing_id
    for share;

    if not found or not public.listing_is_public(v_item.listing_id) then
      raise exception 'A listing in your cart is no longer available.'
        using errcode = 'P0002';
    end if;

    if v_listing.seller_id = v_uid then
      raise exception 'You cannot order your own listing.' using errcode = '22023';
    end if;

    if v_seller is null then
      v_seller := v_listing.seller_id;
    elsif v_seller <> v_listing.seller_id then
      v_other_seller := v_listing.seller_id;
    end if;

    if v_other_seller is not null then
      raise exception 'Checkout items from one seller at a time.'
        using errcode = '22023';
    end if;

    select li.stock_quantity
      into v_stock
    from public.listing_inventory li
    where li.listing_id = v_item.listing_id
    for update;

    if not found or v_stock < v_item.quantity then
      raise exception 'Not enough stock for "%".', v_listing.title
        using errcode = '22023';
    end if;

    update public.listing_inventory
    set stock_quantity = stock_quantity - v_item.quantity,
        updated_at = now()
    where listing_id = v_item.listing_id;

    v_price := round(v_listing.price::numeric, 2);
    v_line := round(v_price * v_item.quantity, 2);
    if v_line > 999999999999.99 or v_subtotal + v_line > 999999999999.99 then
      raise exception 'Order total is too large to process.' using errcode = '22023';
    end if;
    v_subtotal := v_subtotal + v_line;
  end loop;

  insert into public.orders (
    buyer_id, seller_id, status, currency, subtotal, delivery_fee, total,
    contact_name, contact_phone, delivery_district_id, delivery_locality_id,
    delivery_address, buyer_note, idempotency_key
  ) values (
    v_uid, v_seller, 'pending', 'SLE', v_subtotal, 0, v_subtotal,
    v_name, v_phone, p_district_id, p_locality_id,
    v_address, v_note, p_idempotency_key
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, listing_id, seller_id, title_snapshot, price_snapshot,
    quantity, line_total
  )
  select
    v_order_id, l.id, l.seller_id, l.title, round(l.price::numeric, 2),
    (e->>'quantity')::integer,
    round(round(l.price::numeric, 2) * (e->>'quantity')::integer, 2)
  from jsonb_array_elements(p_items) e
  join public.listings l on l.id = (e->>'listing_id')::uuid;

  insert into public.order_events (order_id, status, note, created_by)
  values (v_order_id, 'pending', 'Order placed by buyer.', v_uid);

  return v_order_id;
end;
$$;

comment on function public.place_order(jsonb, text, text, uuid, uuid, text, text, uuid) is
  'Authenticated buyer checkout. Re-reads listing price, visibility and stock, locks inventory and creates a single-seller order atomically. Idempotent per buyer + key.';

revoke all on function public.place_order(jsonb, text, text, uuid, uuid, text, text, uuid)
  from public, anon;
grant execute on function public.place_order(jsonb, text, text, uuid, uuid, text, text, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Seller inventory RPC
-- ---------------------------------------------------------------------------

create or replace function public.seller_set_inventory(
  p_listing_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.listings%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to manage inventory.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot manage inventory.' using errcode = '42501';
  end if;

  if p_listing_id is null then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;

  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then
    raise exception 'Enter a stock quantity between 0 and 100,000.'
      using errcode = '22023';
  end if;

  select * into v_listing
  from public.listings l
  where l.id = p_listing_id;

  if not found or v_listing.seller_id <> v_uid then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;

  if v_listing.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.seller_profiles sp
    where sp.user_id = v_uid
      and sp.verification_status = 'verified'
  ) then
    raise exception 'Only verified sellers can manage inventory.'
      using errcode = '42501';
  end if;

  insert into public.listing_inventory (listing_id, stock_quantity, updated_at)
  values (p_listing_id, p_quantity, now())
  on conflict (listing_id) do update
  set stock_quantity = excluded.stock_quantity,
      updated_at = now();
end;
$$;

comment on function public.seller_set_inventory(uuid, integer) is
  'Verified seller-only stock update for a listing they own.';

revoke all on function public.seller_set_inventory(uuid, integer)
  from public, anon;
grant execute on function public.seller_set_inventory(uuid, integer)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Order status RPCs
-- ---------------------------------------------------------------------------

create or replace function public.seller_update_order_status(
  p_order_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Sign in to manage orders.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot manage orders.' using errcode = '42501';
  end if;

  if p_status is null or p_status not in (
    'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'
  ) then
    raise exception 'Choose a valid order status.' using errcode = '22023';
  end if;

  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the status note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.seller_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  if not public.order_status_transition_allowed(v_order.status, p_status) then
    raise exception 'This order cannot move from % to %.', v_order.status, p_status
      using errcode = '22023';
  end if;

  if p_status = 'cancelled' and v_note is null then
    raise exception 'Add a short reason when cancelling an order.'
      using errcode = '22023';
  end if;

  update public.orders
  set status = p_status
  where id = v_order.id;

  if p_status = 'cancelled' then
    perform public.order_restock_items(v_order.id);
  end if;

  insert into public.order_events (order_id, status, note, created_by)
  values (v_order.id, p_status, v_note, v_uid);
end;
$$;

comment on function public.seller_update_order_status(uuid, text, text) is
  'Seller-only order status update with enforced transitions and automatic restock on cancellation.';

revoke all on function public.seller_update_order_status(uuid, text, text)
  from public, anon;
grant execute on function public.seller_update_order_status(uuid, text, text)
  to authenticated, service_role;

create or replace function public.buyer_cancel_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to manage orders.' using errcode = '42501';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.buyer_id = v_uid
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Only pending orders can be cancelled by the buyer.'
      using errcode = '22023';
  end if;

  update public.orders
  set status = 'cancelled'
  where id = v_order.id;

  perform public.order_restock_items(v_order.id);

  insert into public.order_events (order_id, status, note, created_by)
  values (v_order.id, 'cancelled', 'Cancelled by buyer.', v_uid);
end;
$$;

revoke all on function public.buyer_cancel_order(uuid) from public, anon;
grant execute on function public.buyer_cancel_order(uuid)
  to authenticated, service_role;

create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_order public.orders%rowtype;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Only marketplace founders can manage orders.'
      using errcode = '42501';
  end if;

  if p_status is null or p_status not in (
    'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'
  ) then
    raise exception 'Choose a valid order status.' using errcode = '22023';
  end if;

  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the status note under 500 characters.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  if not public.order_status_transition_allowed(v_order.status, p_status) then
    raise exception 'This order cannot move from % to %.', v_order.status, p_status
      using errcode = '22023';
  end if;

  if p_status = 'cancelled' and v_note is null then
    raise exception 'Add a short reason when cancelling an order.'
      using errcode = '22023';
  end if;

  update public.orders
  set status = p_status
  where id = v_order.id;

  if p_status = 'cancelled' then
    perform public.order_restock_items(v_order.id);
  end if;

  insert into public.order_events (order_id, status, note, created_by)
  values (
    v_order.id,
    p_status,
    coalesce(v_note, 'Status updated by marketplace administration.'),
    auth.uid()
  );

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'order.status',
    'order',
    v_order.id::text,
    jsonb_build_object(
      'from', v_order.status,
      'to', p_status,
      'buyer_id', v_order.buyer_id,
      'seller_id', v_order.seller_id,
      'note', v_note
    )
  );
end;
$$;

revoke all on function public.admin_update_order_status(uuid, text, text)
  from public, anon;
grant execute on function public.admin_update_order_status(uuid, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Admin account suspension RPC
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_account_suspension(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can manage accounts.'
      using errcode = '42501';
  end if;

  if p_user_id is null or p_suspended is null then
    raise exception 'Choose an account and action.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  if p_user_id = v_uid or exists (
    select 1 from public.staff_roles sr
    where sr.user_id = p_user_id
      and sr.role = 'founder'
  ) then
    raise exception 'Founder accounts cannot be suspended.' using errcode = '42501';
  end if;

  if p_suspended then
    if v_reason is null or char_length(v_reason) not between 3 and 500 then
      raise exception 'Enter a suspension reason between 3 and 500 characters.'
        using errcode = '22023';
    end if;

    insert into public.account_suspensions (user_id, reason, suspended_by, suspended_at)
    values (p_user_id, v_reason, v_uid, now())
    on conflict (user_id) do update
    set reason = excluded.reason,
        suspended_by = excluded.suspended_by,
        suspended_at = now();

    insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (
      v_uid, 'account.suspend', 'account', p_user_id::text,
      jsonb_build_object('reason', v_reason)
    );
  else
    delete from public.account_suspensions s where s.user_id = p_user_id;

    insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (
      v_uid, 'account.restore', 'account', p_user_id::text,
      jsonb_build_object('reason', v_reason)
    );
  end if;
end;
$$;

comment on function public.admin_set_account_suspension(uuid, boolean, text) is
  'Founder-only account suspension/restoration with audit logging. Founder accounts are protected.';

revoke all on function public.admin_set_account_suspension(uuid, boolean, text)
  from public, anon;
grant execute on function public.admin_set_account_suspension(uuid, boolean, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Tighten listing write guard (nested update + suspended accounts)
-- ---------------------------------------------------------------------------

create or replace function public.guard_listing_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller public.seller_profiles%rowtype;
begin
  -- The only trusted nested update is the seller snapshot synchronisation,
  -- and it may change only seller_name/seller_type. Any other nested change
  -- (including moderation fields) is rejected instead of skipping checks.
  if pg_trigger_depth() > 1 then
    if tg_op = 'UPDATE'
       and (new.id, new.slug, new.seller_id, new.category_id, new.subcategory_id,
            new.title, new.description, new.price, new.price_unit, new.condition,
            new.district_id, new.locality_id, new.area, new.features, new.status,
            new.created_at, new.moderation_note, new.moderated_by, new.moderated_at)
           is not distinct from
           (old.id, old.slug, old.seller_id, old.category_id, old.subcategory_id,
            old.title, old.description, old.price, old.price_unit, old.condition,
            old.district_id, old.locality_id, old.area, old.features, old.status,
            old.created_at, old.moderation_note, old.moderated_by, old.moderated_at)
    then
      return new;
    end if;

    raise exception 'Nested listing updates may only refresh seller details.'
      using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  if public.is_founder() then
    return new;
  end if;

  if auth.uid() is null or new.seller_id is distinct from auth.uid() then
    raise exception 'Listings can only be created for your own seller account.'
      using errcode = '42501';
  end if;

  if public.account_is_suspended(auth.uid()) then
    raise exception 'Suspended accounts cannot change listings.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.seller_id is distinct from new.seller_id then
    raise exception 'A listing cannot be transferred to another seller.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  select * into v_seller
  from public.seller_profiles
  where user_id = new.seller_id;

  if not found then
    raise exception 'Create a seller profile before posting listings.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and v_seller.verification_status <> 'verified' then
    raise exception 'Only verified sellers can publish listings.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and new.status = 'published'
     and v_seller.verification_status <> 'verified' then
    raise exception 'Only verified sellers can publish listings.'
      using errcode = '42501';
  end if;

  if new.status = 'removed' then
    raise exception 'Listings can only be removed by marketplace staff.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.categories c
    where c.id = new.category_id
      and c.parent_id is null
      and c.is_active
  ) then
    raise exception 'Choose an active top-level category.'
      using errcode = '23514';
  end if;

  if new.subcategory_id is not null and not exists (
    select 1 from public.categories sc
    where sc.id = new.subcategory_id
      and sc.parent_id = new.category_id
      and sc.is_active
  ) then
    raise exception 'The selected subcategory must belong to the selected category.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.districts d
    where d.id = new.district_id and d.is_active
  ) then
    raise exception 'Choose an active district.' using errcode = '23514';
  end if;

  if new.locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = new.locality_id and l.district_id = new.district_id
  ) then
    raise exception 'The selected town or community does not belong to the selected district.'
      using errcode = '23514';
  end if;

  if new.locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = new.locality_id and l.is_active
  ) then
    raise exception 'Choose an active town or community.' using errcode = '23514';
  end if;

  if coalesce(array_length(new.features, 1), 0) > 20 then
    raise exception 'Add no more than 20 key details.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(new.features) as f(value)
    where f.value is null
      or char_length(btrim(f.value)) = 0
      or char_length(f.value) > 120
  ) then
    raise exception 'Keep each key detail between 1 and 120 characters.'
      using errcode = '22023';
  end if;

  new.seller_name := v_seller.store_name;
  new.seller_type := v_seller.seller_type;

  return new;
end;
$$;

revoke execute on function public.guard_listing_write() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Row level security and least-privilege grants
-- ---------------------------------------------------------------------------

alter table public.listing_inventory enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.account_suspensions enable row level security;
alter table public.admin_audit_log enable row level security;

revoke all on table public.listing_inventory from anon, authenticated;
grant select on table public.listing_inventory to anon, authenticated;
grant all on table public.listing_inventory to service_role;

drop policy if exists "listing_inventory_select_public" on public.listing_inventory;
create policy "listing_inventory_select_public"
  on public.listing_inventory for select
  to anon, authenticated
  using (public.listing_is_public(listing_id));

drop policy if exists "listing_inventory_select_own" on public.listing_inventory;
create policy "listing_inventory_select_own"
  on public.listing_inventory for select
  to authenticated
  using (
    exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
    )
  );

drop policy if exists "listing_inventory_select_founder" on public.listing_inventory;
create policy "listing_inventory_select_founder"
  on public.listing_inventory for select
  to authenticated
  using (public.is_founder());

revoke all on table public.orders from anon, authenticated;
grant select on table public.orders to authenticated;
grant all on table public.orders to service_role;

drop policy if exists "orders_select_buyer" on public.orders;
create policy "orders_select_buyer"
  on public.orders for select
  to authenticated
  using (buyer_id = auth.uid());

drop policy if exists "orders_select_seller" on public.orders;
create policy "orders_select_seller"
  on public.orders for select
  to authenticated
  using (seller_id = auth.uid());

drop policy if exists "orders_select_founder" on public.orders;
create policy "orders_select_founder"
  on public.orders for select
  to authenticated
  using (public.is_founder());

revoke all on table public.order_items from anon, authenticated;
grant select on table public.order_items to authenticated;
grant all on table public.order_items to service_role;

drop policy if exists "order_items_select_participants" on public.order_items;
create policy "order_items_select_participants"
  on public.order_items for select
  to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (
          o.buyer_id = auth.uid()
          or o.seller_id = auth.uid()
          or public.is_founder()
        )
    )
  );

revoke all on table public.order_events from anon, authenticated;
grant select on table public.order_events to authenticated;
grant all on table public.order_events to service_role;

drop policy if exists "order_events_select_participants" on public.order_events;
create policy "order_events_select_participants"
  on public.order_events for select
  to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (
          o.buyer_id = auth.uid()
          or o.seller_id = auth.uid()
          or public.is_founder()
        )
    )
  );

revoke all on table public.account_suspensions from anon, authenticated;
grant select on table public.account_suspensions to authenticated;
grant all on table public.account_suspensions to service_role;

drop policy if exists "account_suspensions_select_own" on public.account_suspensions;
create policy "account_suspensions_select_own"
  on public.account_suspensions for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "account_suspensions_select_founder" on public.account_suspensions;
create policy "account_suspensions_select_founder"
  on public.account_suspensions for select
  to authenticated
  using (public.is_founder());

revoke all on table public.admin_audit_log from anon, authenticated;
grant select on table public.admin_audit_log to authenticated;
grant all on table public.admin_audit_log to service_role;

drop policy if exists "admin_audit_log_select_founder" on public.admin_audit_log;
create policy "admin_audit_log_select_founder"
  on public.admin_audit_log for select
  to authenticated
  using (public.is_founder());
