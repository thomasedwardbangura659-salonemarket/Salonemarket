-- Make checkout delivery/contact information optional.
-- Existing order data is preserved; only NOT NULL requirements are relaxed.
alter table public.orders
  alter column contact_name drop not null,
  alter column contact_phone drop not null,
  alter column delivery_district_id drop not null,
  alter column delivery_address drop not null;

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

  if v_name <> '' and char_length(v_name) not between 2 and 120 then
    raise exception 'Enter a contact name between 2 and 120 characters.'
      using errcode = '22023';
  end if;

  if v_phone <> '' and (
    char_length(v_phone) not between 7 and 30
    or v_phone !~ '^\+?[0-9][0-9[:space:]()-]{6,29}$'
  ) then
    raise exception 'Enter a valid contact phone number.' using errcode = '22023';
  end if;

  if v_address <> '' and char_length(v_address) not between 5 and 300 then
    raise exception 'Enter a delivery address between 5 and 300 characters.'
      using errcode = '22023';
  end if;

  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the order note under 500 characters.' using errcode = '22023';
  end if;

  if p_district_id is not null and not exists (
    select 1 from public.districts d where d.id = p_district_id and d.is_active
  ) then
    raise exception 'Choose an active delivery district.' using errcode = '22023';
  end if;

  if p_locality_id is not null and (
    p_district_id is null or not exists (
      select 1 from public.localities l
      where l.id = p_locality_id
        and l.district_id = p_district_id
        and l.is_active
    )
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
    nullif(v_name, ''), nullif(v_phone, ''), p_district_id, p_locality_id,
    nullif(v_address, ''), v_note, p_idempotency_key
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
  'Authenticated buyer checkout. Contact and delivery fields are optional; supplied values are validated. Re-reads listing price, visibility and stock, locks inventory and creates a single-seller order atomically. Idempotent per buyer + key.';
