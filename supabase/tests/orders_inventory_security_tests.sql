-- Salone Market — orders, inventory and admin oversight security tests
-- Self-contained PGlite/PostgreSQL test suite. Runs inside a transaction and
-- rolls back every fixture. Never run against production.

begin;

create table public._order_test_results (label text not null);

create or replace function public._order_test_claims(p_role text, p_uid uuid)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object('role', case when p_role = 'postgres' then 'authenticated' else p_role end)
    || case
         when p_uid is null then '{}'::jsonb
         else jsonb_build_object('sub', p_uid::text, 'email', 'test-' || p_uid::text || '@example.test')
       end;
$$;

create or replace function public._order_test_exec_as(p_role text, p_uid uuid, p_sql text)
returns table(ok boolean, sqlstate text, message text)
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_state text;
  v_msg text;
begin
  perform set_config('request.jwt.claims', public._order_test_claims(p_role, p_uid)::text, true);
  begin
    execute format('set local role %I', p_role);
    execute p_sql;
    execute 'reset role';
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return query select true, null::text, null::text;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    begin
      execute 'reset role';
    exception when others then
      null;
    end;
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return query select false, v_state, v_msg;
  end;
end;
$$;

create or replace function public._order_test_ok(p_role text, p_uid uuid, p_sql text, p_label text)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._order_test_exec_as(p_role, p_uid, p_sql);
  if not r.ok then
    raise exception 'FAIL [%]: expected success but got SQLSTATE % — % (SQL: %)',
      p_label, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._order_test_results (label) values (p_label);
end;
$$;

create or replace function public._order_test_err(
  p_role text, p_uid uuid, p_sql text, p_state text, p_label text
)
returns void
language plpgsql
as $$
declare
  r record;
begin
  select * into r from public._order_test_exec_as(p_role, p_uid, p_sql);
  if r.ok then
    raise exception 'FAIL [%]: expected SQLSTATE % but statement succeeded (SQL: %)',
      p_label, p_state, p_sql;
  end if;
  if r.sqlstate is distinct from p_state then
    raise exception 'FAIL [%]: expected SQLSTATE % but got % — % (SQL: %)',
      p_label, p_state, r.sqlstate, r.message, p_sql;
  end if;
  insert into public._order_test_results (label) values (p_label);
end;
$$;

create or replace function public._order_test_scalar(
  p_role text, p_uid uuid, p_sql text, p_label text
)
returns text
language plpgsql
as $$
declare
  v_prev text := current_setting('request.jwt.claims', true);
  v_value text;
begin
  perform set_config('request.jwt.claims', public._order_test_claims(p_role, p_uid)::text, true);
  begin
    execute format('set local role %I', p_role);
    execute p_sql into v_value;
    execute 'reset role';
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    return v_value;
  exception when others then
    begin
      execute 'reset role';
    exception when others then
      null;
    end;
    perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
    raise exception 'FAIL [%]: query failed with SQLSTATE % — % (SQL: %)',
      p_label, SQLSTATE, SQLERRM, p_sql;
  end;
end;
$$;

create or replace function public._order_test_expect_scalar(
  p_role text, p_uid uuid, p_sql text, p_expected text, p_label text
)
returns void
language plpgsql
as $$
declare
  v text;
begin
  v := public._order_test_scalar(p_role, p_uid, p_sql, p_label);
  if v is distinct from p_expected then
    raise exception 'FAIL [%]: expected % but got % (SQL: %)',
      p_label, p_expected, coalesce(v, '<null>'), p_sql;
  end if;
  insert into public._order_test_results (label) values (p_label);
end;
$$;

create or replace function public._order_test_assert(p_condition boolean, p_label text)
returns void
language plpgsql
as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL [%]: assertion failed', p_label;
  end if;
  insert into public._order_test_results (label) values (p_label);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('44444444-4444-4444-8444-444444444401', 'founder@orders.test', 'authenticated', 'authenticated', '{"full_name":"Founder Orders"}'::jsonb),
  ('44444444-4444-4444-8444-444444444402', 'seller-a@orders.test', 'authenticated', 'authenticated', '{"full_name":"Seller A Orders"}'::jsonb),
  ('44444444-4444-4444-8444-444444444403', 'seller-b@orders.test', 'authenticated', 'authenticated', '{"full_name":"Seller B Orders"}'::jsonb),
  ('44444444-4444-4444-8444-444444444404', 'buyer@orders.test', 'authenticated', 'authenticated', '{"full_name":"Buyer Orders"}'::jsonb),
  ('44444444-4444-4444-8444-444444444405', 'buyer2@orders.test', 'authenticated', 'authenticated', '{"full_name":"Buyer Two Orders"}'::jsonb);

insert into public.staff_roles (user_id, role)
values ('44444444-4444-4444-8444-444444444401', 'founder');

-- Mark the two seller fixtures as seller accounts for Prompt 6's account-type guard.
update public.profiles
set account_type = 'seller'
where id in (
  '44444444-4444-4444-8444-444444444402',
  '44444444-4444-4444-8444-444444444403'
);

insert into public.seller_profiles (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, verification_status, verified_at, district_id, locality_id
)
select v.user_id, 'individual', v.store_name, '076000100', 'Freetown', 'Central',
       'Order test verified seller store description.', 'verified', now(), d.id, l.id
from (values
  ('44444444-4444-4444-8444-444444444402'::uuid, 'Order Test Store A'),
  ('44444444-4444-4444-8444-444444444403'::uuid, 'Order Test Store B')
) as v(user_id, store_name)
join public.districts d on d.slug = 'western-urban'
join public.localities l on l.district_id = d.id and l.slug = 'freetown';

insert into public.listings (
  id, slug, seller_id, category_id, title, description, price, condition,
  district_id, locality_id, area, features, status, seller_name, seller_type
)
select v.id, v.slug, v.seller_id,
       (select id from public.categories where slug = 'electronics' and parent_id is null),
       v.title, v.description, v.price, 'New',
       d.id, l.id, 'Central', array['Test item'], v.status, v.seller_name, 'individual'
from (values
  ('55555555-5555-4555-8555-555555555501'::uuid, 'order-test-a1', '44444444-4444-4444-8444-444444444402'::uuid, 'Order Test Item A1', 'Description for order test item A1 with enough characters.', 100.00::numeric, 'published', 'Order Test Store A'),
  ('55555555-5555-4555-8555-555555555502'::uuid, 'order-test-a2', '44444444-4444-4444-8444-444444444402'::uuid, 'Order Test Item A2', 'Description for order test item A2 with enough characters.', 25.50::numeric, 'published', 'Order Test Store A'),
  ('55555555-5555-4555-8555-555555555503'::uuid, 'order-test-b1', '44444444-4444-4444-8444-444444444403'::uuid, 'Order Test Item B1', 'Description for order test item B1 with enough characters.', 50.00::numeric, 'published', 'Order Test Store B'),
  ('55555555-5555-4555-8555-555555555504'::uuid, 'order-test-a3', '44444444-4444-4444-8444-444444444402'::uuid, 'Order Test Hidden A3', 'Description for order test hidden item A3 with enough characters.', 10.00::numeric, 'unpublished', 'Order Test Store A')
) as v(id, slug, seller_id, title, description, price, status, seller_name)
join public.districts d on d.slug = 'western-urban'
join public.localities l on l.district_id = d.id and l.slug = 'freetown';

create table public._order_test_ids (key text primary key, id uuid not null);
grant select on table public._order_test_ids to anon, authenticated;
insert into public._order_test_ids (key, id) values
  ('district_western_urban', (select id from public.districts where slug = 'western-urban')),
  ('locality_freetown', (
    select l.id from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'western-urban' and l.slug = 'freetown'
  )),
  ('locality_kailahun', (
    select l.id from public.localities l
    join public.districts d on d.id = l.district_id
    where d.slug = 'kailahun' and l.slug = 'kailahun'
  ));

-- ---------------------------------------------------------------------------
-- 1. Schema, grants and RLS defaults
-- ---------------------------------------------------------------------------

select public._order_test_assert(
  (select bool_and(c.relrowsecurity) from pg_catalog.pg_class c
   join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in (
       'listing_inventory', 'orders', 'order_items', 'order_events',
       'account_suspensions', 'admin_audit_log'
     )),
  'rls enabled on all order/inventory/admin tables'
);

select public._order_test_assert(
  not has_table_privilege('anon', 'public.orders', 'SELECT')
  and not has_table_privilege('anon', 'public.order_items', 'SELECT')
  and not has_table_privilege('anon', 'public.order_events', 'SELECT')
  and not has_table_privilege('anon', 'public.admin_audit_log', 'SELECT')
  and not has_table_privilege('anon', 'public.account_suspensions', 'SELECT')
  and has_table_privilege('anon', 'public.listing_inventory', 'SELECT')
  and not has_table_privilege('anon', 'public.listing_inventory', 'INSERT'),
  'anon cannot read orders or audit data; can read public inventory only'
);

select public._order_test_assert(
  has_table_privilege('authenticated', 'public.orders', 'SELECT')
  and not has_table_privilege('authenticated', 'public.orders', 'INSERT')
  and not has_table_privilege('authenticated', 'public.orders', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.orders', 'DELETE')
  and not has_table_privilege('authenticated', 'public.order_items', 'INSERT')
  and not has_table_privilege('authenticated', 'public.order_items', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.order_items', 'DELETE')
  and not has_table_privilege('authenticated', 'public.order_events', 'INSERT')
  and not has_table_privilege('authenticated', 'public.order_events', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.listing_inventory', 'INSERT')
  and not has_table_privilege('authenticated', 'public.listing_inventory', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.listing_inventory', 'DELETE')
  and not has_table_privilege('authenticated', 'public.admin_audit_log', 'INSERT')
  and not has_table_privilege('authenticated', 'public.account_suspensions', 'UPDATE'),
  'authenticated has no direct write grants on orders, inventory or audit tables'
);

select public._order_test_assert(
  (select count(*) from public.listing_inventory li
   join public.listings l on l.id = li.listing_id
   where l.id in (
     '55555555-5555-4555-8555-555555555501',
     '55555555-5555-4555-8555-555555555502',
     '55555555-5555-4555-8555-555555555503',
     '55555555-5555-4555-8555-555555555504'
   ) and li.stock_quantity = 0) = 4,
  'new listings start with zero stock inventory rows'
);

select public._order_test_expect_scalar(
  'anon', null,
  $q$select count(*)::text from public.listing_inventory$q$,
  '3',
  'anon sees inventory only for publicly visible listings'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$insert into public.orders (buyer_id, seller_id, subtotal, total, contact_name, contact_phone, delivery_district_id, delivery_address, idempotency_key)
     values ('44444444-4444-4444-8444-444444444404', '44444444-4444-4444-8444-444444444402', 1, 1, 'Buyer', '076000000', (select id from public._order_test_ids where key = 'district_western_urban'), 'Address 123', '66666666-6666-4666-8666-666666666699')$q$,
  '42501',
  'authenticated cannot insert orders directly'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$update public.listing_inventory set stock_quantity = 99 where listing_id = '55555555-5555-4555-8555-555555555501'$q$,
  '42501',
  'authenticated cannot update inventory directly'
);

-- ---------------------------------------------------------------------------
-- 2. Seller inventory RPC authorisation and validation
-- ---------------------------------------------------------------------------

select public._order_test_err(
  'anon', null,
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', 5)$q$,
  '42501',
  'anon cannot call seller_set_inventory'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', 5)$q$,
  'P0002',
  'seller cannot set inventory on another seller listing'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', 5)$q$,
  'P0002',
  'ordinary buyer cannot set inventory'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', -1)$q$,
  '22023',
  'negative stock is rejected'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', 100001)$q$,
  '22023',
  'stock above upper limit is rejected'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555501', 5)$q$,
  'seller can set stock for own listing'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555502', 1)$q$,
  'seller can set stock for second own listing'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555503', 3)$q$,
  'second seller can set stock for own listing'
);

select public._order_test_expect_scalar(
  'anon', null,
  $q$select stock_quantity::text from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555501'$q$,
  '5',
  'public inventory reflects seller stock'
);

-- ---------------------------------------------------------------------------
-- 3. Checkout validation and authorisation
-- ---------------------------------------------------------------------------

select public._order_test_err(
  'anon', null,
  $q$select public.place_order('[]'::jsonb, 'Buyer', '076000000', (select id from public._order_test_ids where key = 'district_western_urban'), null, '12 Test Street', null, '66666666-6666-4666-8666-666666666601')$q$,
  '42501',
  'anon cannot call place_order'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Seller A', '076000100',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666602')$q$,
  '22023',
  'seller cannot order their own listing'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1},{"listing_id":"55555555-5555-4555-8555-555555555503","quantity":1}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666603')$q$,
  '22023',
  'mixed-seller checkout is rejected'
);

select public._order_test_expect_scalar(
  'postgres', null,
  $q$select stock_quantity::text from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555501'$q$,
  '5',
  'rejected checkout leaves stock unchanged'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":6}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666604')$q$,
  '22023',
  'checkout cannot exceed available stock'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555504","quantity":1}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666605')$q$,
  'P0002',
  'unpublished listing cannot be ordered'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_kailahun'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666606')$q$,
  '22023',
  'delivery locality must belong to selected district'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1},{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666607')$q$,
  '22023',
  'duplicate listing entries in checkout are rejected'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":0}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street', null, '66666666-6666-4666-8666-666666666608')$q$,
  '22023',
  'zero quantity is rejected'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '076123456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       'No', null, '66666666-6666-4666-8666-666666666609')$q$,
  '22023',
  'too-short delivery address is rejected'
);

-- ---------------------------------------------------------------------------
-- 4. Successful checkout, stock decrement, snapshots and idempotency
-- ---------------------------------------------------------------------------

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":2},{"listing_id":"55555555-5555-4555-8555-555555555502","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', 'Call on arrival', '66666666-6666-4666-8666-666666666610')$q$,
  'buyer can place an order for available stock'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text || ':' || min(status) || ':' || min(subtotal::text) || ':' || min(total::text) || ':' || min(currency)
     from public.orders
     where idempotency_key = '66666666-6666-4666-8666-666666666610'$q$,
  '1:pending:225.50:225.50:SLE',
  'order created with server-computed totals in SLE'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text || ':' || sum(quantity)::text || ':' || sum(line_total)::text
     from public.order_items
     where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610')$q$,
  '2:3:225.50',
  'order items snapshot quantities and line totals'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text from public.order_events
     where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610')$q$,
  '1',
  'pending order event recorded'
);

select public._order_test_expect_scalar(
  'postgres', null,
  $q$select string_agg(listing_id::text || '=' || stock_quantity::text, ',' order by listing_id)
     from public.listing_inventory
     where listing_id in ('55555555-5555-4555-8555-555555555501', '55555555-5555-4555-8555-555555555502')$q$,
  '55555555-5555-4555-8555-555555555501=3,55555555-5555-4555-8555-555555555502=0',
  'checkout decrements stock atomically'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":2},{"listing_id":"55555555-5555-4555-8555-555555555502","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', 'Call on arrival', '66666666-6666-4666-8666-666666666610')$q$,
  'idempotent checkout replay succeeds'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text from public.orders$q$,
  '1',
  'idempotent replay does not create a second order'
);

select public._order_test_expect_scalar(
  'postgres', null,
  $q$select stock_quantity::text from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555501'$q$,
  '3',
  'idempotent replay does not decrement stock again'
);

-- RLS visibility: buyer, seller A and founder can read; buyer 2 cannot.
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text from public.orders$q$,
  '1',
  'buyer sees own order'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.orders$q$,
  '1',
  'seller sees order assigned to them'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select count(*)::text from public.orders$q$,
  '0',
  'other seller cannot see unrelated order'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select count(*)::text from public.orders$q$,
  '0',
  'other buyer cannot see unrelated order'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select count(*)::text from public.order_items$q$,
  '0',
  'other buyer cannot see order items'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select count(*)::text from public.orders$q$,
  '1',
  'founder can see all orders'
);
select public._order_test_err(
  'anon', null,
  $q$select count(*) from public.orders$q$,
  '42501',
  'anon cannot read orders'
);

-- ---------------------------------------------------------------------------
-- 5. Buyer cancellation and seller transition rules
-- ---------------------------------------------------------------------------

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select public.buyer_cancel_order((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'))$q$,
  'P0002',
  'another buyer cannot cancel someone else order'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'confirmed', 'Confirmed availability')$q$,
  'seller can confirm pending order'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.buyer_cancel_order((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'))$q$,
  '22023',
  'buyer cannot cancel after seller confirmed'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'delivered', 'Skipped')$q$,
  '22023',
  'seller cannot skip order status transitions'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'processing', 'Not mine')$q$,
  'P0002',
  'unrelated seller cannot update order'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'processing', 'Packing')$q$,
  'seller can move confirmed order to processing'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'shipped', 'Out for delivery')$q$,
  'seller can move processing order to shipped'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'delivered', 'Delivered to buyer')$q$,
  'seller can mark shipped order delivered'
);

select public._order_test_assert(
  (select status = 'delivered' and total = 225.50
   from public.orders
   where idempotency_key = '66666666-6666-4666-8666-666666666610')
  and (select count(*) from public.order_events
       where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610')) = 5,
  'delivered order keeps timeline of five events'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666610'), 'cancelled', 'Too late')$q$,
  '22023',
  'delivered order cannot be cancelled'
);

-- ---------------------------------------------------------------------------
-- 6. Cancellation restock and status note validation
-- ---------------------------------------------------------------------------

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555502', 2)$q$,
  'seller can restock item A2'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555502","quantity":2}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666611')$q$,
  'buyer can place second order'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.buyer_cancel_order((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666611'))$q$,
  'buyer can cancel pending order'
);

select public._order_test_assert(
  (select status = 'cancelled' from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666611')
  and (select stock_quantity = 2 from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555502')
  and (select count(*) from public.order_events where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666611') and status = 'cancelled') = 1,
  'buyer cancellation restocks inventory and records event'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555502","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666612')$q$,
  'buyer can place third order'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666612'), 'cancelled', '   ')$q$,
  '22023',
  'seller cancellation requires a reason note'
);

-- ---------------------------------------------------------------------------
-- 7. Founder order oversight and audit log
-- ---------------------------------------------------------------------------

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.admin_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666612'), 'cancelled', 'Not founder')$q$,
  '42501',
  'non-founder cannot use admin order status RPC'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_update_order_status((select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666612'), 'cancelled', 'Founder cancelled test order')$q$,
  'founder can update order status'
);

select public._order_test_assert(
  (select status = 'cancelled' from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666612')
  and (select stock_quantity = 2 from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555502')
  and exists (select 1 from public.admin_audit_log where action = 'order.status' and target_type = 'order'),
  'founder cancellation restocks order and writes audit entry'
);

-- ---------------------------------------------------------------------------
-- 8. Account suspension safeguards and founder protection
-- ---------------------------------------------------------------------------

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444404', true, 'Test reason')$q$,
  '42501',
  'non-founder cannot suspend accounts'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444401', true, 'Self suspension')$q$,
  '42501',
  'founder cannot suspend own founder account'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444404', true, 'No')$q$,
  '22023',
  'suspension requires a meaningful reason'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444404', true, 'Repeated fraudulent orders')$q$,
  'founder can suspend an account with a reason'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text from public.account_suspensions$q$,
  '1',
  'suspended account can see own restriction'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select count(*)::text from public.account_suspensions$q$,
  '0',
  'other accounts cannot see suspension records'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666613')$q$,
  '42501',
  'suspended account cannot place orders'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444404', false, 'Appeal accepted')$q$,
  'founder can restore suspended account'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select count(*)::text from public.account_suspensions$q$,
  '0',
  'restored account has no active restriction'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444403', true, 'Seller review hold')$q$,
  'founder can suspend a seller'
);

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_set_inventory('55555555-5555-4555-8555-555555555503', 10)$q$,
  '42501',
  'suspended seller cannot update inventory'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select count(*)::text from public.admin_audit_log$q$,
  '0',
  'non-founder cannot read admin audit log'
);

select public._order_test_assert(
  (select count(*) >= 4 from public.admin_audit_log),
  'founder can read audit entries for order and account actions'
);

select public._order_test_assert(
  (select count(*) >= 3 from public.admin_audit_log where action like 'account.%')
  and (select count(*) >= 1 from public.admin_audit_log where action = 'order.status'),
  'audit log records suspension, restore and order status actions'
);


-- ---------------------------------------------------------------------------
-- 9. Prompt 6 delivery-pricing end-to-end database integration
-- ---------------------------------------------------------------------------

-- Seller B was suspended in section 8; founder restores this test seller.
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_set_account_suspension('44444444-4444-4444-8444-444444444403', false, 'Restore integration test seller')$q$,
  'founder restores second seller for delivery pricing integration'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_delivery_fee(25.50)$q$,
  'seller A can set own delivery fee'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_set_delivery_fee(12.00)$q$,
  'seller B can set own delivery fee'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select delivery_fee::text from public.seller_delivery_pricing where seller_id = '44444444-4444-4444-8444-444444444402'$q$,
  '25.50',
  'seller B cannot overwrite seller A delivery fee'
);
select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select delivery_fee::text from public.checkout_get_delivery_fee('55555555-5555-4555-8555-555555555501')$q$,
  '25.50',
  'buyer quote returns seller A current fee from public listing'
);

-- Fee changes after the quote. The old quote must fail and roll back stock/order writes.
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_delivery_fee(30.00)$q$,
  'seller can update fee after buyer has viewed quote'
);
select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666620',
       25.50
  )$q$,
  '22023',
  'checkout rejects stale seller delivery-fee quote'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select count(*)::text from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666620'$q$,
  '0',
  'stale delivery quote creates no order'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select stock_quantity::text from public.listing_inventory where listing_id = '55555555-5555-4555-8555-555555555501'$q$,
  '3',
  'stale delivery quote does not consume inventory'
);

select public._order_test_expect_scalar(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select delivery_fee::text from public.checkout_get_delivery_fee('55555555-5555-4555-8555-555555555501')$q$,
  '30.00',
  'buyer can refresh and receive updated seller delivery quote'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666621',
       30.00
  )$q$,
  'buyer can place order using current delivery quote'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select subtotal::text || ':' || delivery_fee::text || ':' || total::text
     from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666621'$q$,
  '100.00:30.00:130.00',
  'order total snapshots subtotal plus current seller delivery fee'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select delivery_fee::text || ':' || agent_amount::text || ':' || platform_amount::text
       || ':' || provisional_tax_amount::text || ':' || unallocated_amount::text
     from public.order_delivery_fee_allocations
     where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666621')$q$,
  '30.00:27.00:1.50:1.50:0.00',
  'new order stores balanced simulated delivery allocation snapshot'
);

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_delivery_fee(45.00)$q$,
  'seller can change fee for future orders'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select delivery_fee::text || ':' || total::text
     from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666621'$q$,
  '30.00:130.00',
  'later seller fee changes do not rewrite existing order'
);
select public._order_test_expect_scalar(
  'postgres', null,
  $q$select delivery_fee::text || ':' || agent_amount::text || ':' || platform_amount::text
     || ':' || provisional_tax_amount::text || ':' || unallocated_amount::text
     from public.order_delivery_fee_allocations
     where order_id = (select id from public.orders where idempotency_key = '66666666-6666-4666-8666-666666666621')$q$,
  '30.00:27.00:1.50:1.50:0.00',
  'later seller fee changes do not rewrite allocation snapshot'
);


-- ---------------------------------------------------------------------------
-- 10. Prompt 7 failed-delivery simulated refund integration
-- ---------------------------------------------------------------------------

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555503","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666630',
       12.00
  )$q$,
  'buyer can create a seller B order for refund integration'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_order_action(
       (select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666630'),
       'accept','Accepted for refund integration test'
  )$q$,
  'seller acceptance timestamp is recorded for failed-delivery policy'
);
update public.orders
set accepted_at=now()-interval '4 days'
where idempotency_key='66666666-6666-4666-8666-666666666630';

set request.jwt.claim.role = 'service_role';
do $$
declare v_buyer_account uuid; v_clearing_account uuid; v_order uuid; v_payment uuid;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select id into v_order from public.orders
    where idempotency_key='66666666-6666-4666-8666-666666666630';
  begin
    v_buyer_account := public.financial_ensure_account(
      'buyer','44444444-4444-4444-8444-444444444404'::uuid,'available');
  exception when others then
    raise exception 'Prompt 7 buyer account setup failed: %',sqlerrm;
  end;
  begin
    v_clearing_account := public.financial_ensure_system_account('clearing','clearing');
  exception when others then
    raise exception 'Prompt 7 clearing account setup failed: %',sqlerrm;
  end;
  begin
    v_payment := public.financial_post_simulated_transaction(
    'TEST-P7-FAILED-PAYMENT-001','TEST-P7-FAILED-PAYMENT-IDEM-001',
    'simulated_payment',v_order,'Prompt 7 failed-delivery test payment',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_buyer_account,'direction','debit','amount',62.00),
      jsonb_build_object('account_id',v_clearing_account,'direction','credit','amount',62.00)
    )
    );
  exception when others then
    raise exception 'Prompt 7 simulated payment posting failed: %',sqlerrm;
  end;
  if v_payment is null then raise exception 'Prompt 7 test simulated payment was not posted.'; end if;
end $$;

select public._order_test_assert(
  public.citymarket_record_failed_delivery_refunds() = 1,
  'three-day worker records one eligible failed-delivery refund'
);
select public._order_test_assert(
  public.citymarket_process_failed_delivery_refund((
    select id from public.citymarket_failed_delivery_refunds
    where order_id=(select id from public.orders
      where idempotency_key='66666666-6666-4666-8666-666666666630')
  )) is not null,
  'eligible failed-delivery refund posts to the simulated ledger'
);
reset request.jwt.claim.role;

select public._order_test_assert(
  (select status='refunded' from public.orders
   where idempotency_key='66666666-6666-4666-8666-666666666630')
  and (select status='processed' and product_refund_amount=50.00
       and delivery_refund_amount=11.40 and platform_retained_amount=0.60
       and eligible_refund_amount=61.40 and refund_transaction_id is not null
       from public.citymarket_failed_delivery_refunds
       where order_id=(select id from public.orders
         where idempotency_key='66666666-6666-4666-8666-666666666630')),
  'failed-delivery refund returns product plus 95% delivery fee and retains only 5% CITYMarket Services Fee'
);
select public._order_test_assert(
  (select count(*)=1 and sum(e.amount)=61.40
   from public.financial_transactions t
   join public.financial_ledger_entries e on e.transaction_id=t.id
   where t.order_id=(select id from public.orders
     where idempotency_key='66666666-6666-4666-8666-666666666630')
     and t.transaction_type='refund' and e.direction='debit'),
  'failed-delivery refund posts one balanced simulated ledger refund'
);
set request.jwt.claim.role = 'service_role';
select public._order_test_assert(
  public.citymarket_run_failed_delivery_refund_cycle() = 0,
  'repeated failed-delivery worker run does not create a duplicate refund'
);
reset request.jwt.claim.role;

-- Prompt 7: administrator-approved partial dispute refund is ledger-backed and idempotent.
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555503","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666631',
       12.00
  )$q$,
  'buyer can create order for dispute refund integration'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_order_action(
       (select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631'),
       'accept','Accepted for dispute refund test'
  )$q$,
  'seller accepts order for dispute refund test'
);
update public.orders set status='delivery_confirmed'
where idempotency_key='66666666-6666-4666-8666-666666666631';

set request.jwt.claim.role = 'service_role';
do $$
declare v_buyer_account uuid; v_clearing_account uuid; v_order uuid;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select id into v_order from public.orders
    where idempotency_key='66666666-6666-4666-8666-666666666631';
  v_buyer_account := public.financial_ensure_account(
    'buyer','44444444-4444-4444-8444-444444444404'::uuid,'available');
  v_clearing_account := public.financial_ensure_system_account('clearing','clearing');
  perform public.financial_post_simulated_transaction(
    'TEST-P7-DISPUTE-PAYMENT-001','TEST-P7-DISPUTE-PAYMENT-IDEM-001',
    'simulated_payment',v_order,'Prompt 7 dispute test payment',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_buyer_account,'direction','debit','amount',62.00),
      jsonb_build_object('account_id',v_clearing_account,'direction','credit','amount',62.00)
    )
  );
end $$;
reset request.jwt.claim.role;

select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.buyer_open_order_dispute(
       (select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631'),
       'damaged','The item arrived damaged and I am requesting a partial refund.'
  )$q$,
  'buyer can open dispute within the two-day delivery confirmation window'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_respond_order_dispute(
       (select id from public.order_disputes where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')),
       'The seller has reviewed the report and accepts a partial refund.'
  )$q$,
  'seller can submit a dispute response'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.order_dispute_add_message(
       (select id from public.order_disputes where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')),
       'Thank you. Please confirm the next step for this order.'
  )$q$,
  'buyer can add a message to an open dispute'
);
select public._order_test_assert(
  (select count(*)=2 from public.order_dispute_messages
   where dispute_id=(select id from public.order_disputes
     where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631'))),
  'buyer and seller dispute messages are both recorded for the case'
);
select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_resolve_order_dispute(
       (select id from public.order_disputes where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')),
       'full_refund','Attempted to include the non-refundable CITYMarket service fee.',62.00
  )$q$,
  '22023',
  'dispute refund cannot return CITYMarket 10% delivery service fee'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444401',
  $q$select public.admin_resolve_order_dispute(
       (select id from public.order_disputes where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')),
       'partial_refund','Evidence supports a partial refund for the damaged item.',20.00
  )$q$,
  'founder can approve a reasoned partial dispute refund'
);
set request.jwt.claim.role = 'service_role';
select public._order_test_assert(
  public.citymarket_process_approved_dispute_refund((
    select id from public.order_disputes
    where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')
  )) is not null,
  'approved partial dispute refund posts to simulated ledger'
);
select public._order_test_assert(
  public.citymarket_process_approved_dispute_refund((
    select id from public.order_disputes
    where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631')
  )) is not null,
  'partial dispute refund retry is idempotent'
);
reset request.jwt.claim.role;
select public._order_test_assert(
  (select status='resolved_buyer' and decision='partial_refund'
     and decision_amount=20.00 and refund_transaction_id is not null
   from public.order_disputes
   where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666631'))
  and (select status='delivery_confirmed' from public.orders
   where idempotency_key='66666666-6666-4666-8666-666666666631'),
  'partial dispute refund resolves case without marking whole order refunded'
);

-- Prompt 7: a payment record arriving after the 72-hour deadline is retried safely.
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555503","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666632',
       12.00
  )$q$,
  'buyer can create order for delayed payment record test'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444403',
  $q$select public.seller_order_action(
       (select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666632'),
       'accept','Accepted for delayed payment record test'
  )$q$,
  'seller accepts order for delayed payment record test'
);
update public.orders set accepted_at=now()-interval '4 days'
where idempotency_key='66666666-6666-4666-8666-666666666632';

set request.jwt.claim.role = 'service_role';
select public._order_test_assert(
  public.citymarket_record_failed_delivery_refunds() = 1,
  'failed-delivery worker records eligibility when original payment is not yet recorded'
);
select public._order_test_assert(
  (select status='awaiting_payment_record' and eligible_refund_amount=61.40
   from public.citymarket_failed_delivery_refunds
   where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666632')),
  'unpaid failed-delivery record retains policy amount without inventing a payment'
);
select public._order_test_assert(
  public.citymarket_process_failed_delivery_refund((
    select id from public.citymarket_failed_delivery_refunds
    where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666632')
  )) is null,
  'refund processor waits when no original payment exists'
);
do $$
declare v_buyer_account uuid; v_clearing_account uuid; v_order uuid;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select id into v_order from public.orders
    where idempotency_key='66666666-6666-4666-8666-666666666632';
  v_buyer_account := public.financial_ensure_account(
    'buyer','44444444-4444-4444-8444-444444444404'::uuid,'available');
  v_clearing_account := public.financial_ensure_system_account('clearing','clearing');
  perform public.financial_post_simulated_transaction(
    'TEST-P7-LATE-PAYMENT-001','TEST-P7-LATE-PAYMENT-IDEM-001',
    'simulated_payment',v_order,'Late simulated payment record for Prompt 7 test',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_buyer_account,'direction','debit','amount',62.00),
      jsonb_build_object('account_id',v_clearing_account,'direction','credit','amount',62.00)
    )
  );
end $$;
select public._order_test_assert(
  public.citymarket_process_failed_delivery_refund((
    select id from public.citymarket_failed_delivery_refunds
    where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666632')
  )) is not null,
  'late payment record allows the previously eligible refund to be posted'
);
reset request.jwt.claim.role;
select public._order_test_assert(
  (select status='processed' and refund_transaction_id is not null
   from public.citymarket_failed_delivery_refunds
   where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666632'))
  and (select status='refunded' from public.orders
   where idempotency_key='66666666-6666-4666-8666-666666666632'),
  'late-payment retry posts refund once and updates the order'
);

-- Prompt 7: partial original payment is a hard cap on the refund amount.
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_set_delivery_fee(12.00)$q$,
  'seller A sets delivery fee for partial-payment refund test'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444404',
  $q$select public.place_order_with_delivery_fee(
       '[{"listing_id":"55555555-5555-4555-8555-555555555501","quantity":1}]'::jsonb,
       'Buyer One', '+232 76 123 456',
       (select id from public._order_test_ids where key = 'district_western_urban'),
       (select id from public._order_test_ids where key = 'locality_freetown'),
       '12 Test Street, Freetown', null, '66666666-6666-4666-8666-666666666633',
       12.00
  )$q$,
  'buyer can create order for partial-payment refund test'
);
select public._order_test_ok(
  'authenticated', '44444444-4444-4444-8444-444444444402',
  $q$select public.seller_order_action(
       (select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666633'),
       'accept','Accepted for partial-payment refund test'
  )$q$,
  'seller A accepts order for partial-payment refund test'
);
update public.orders set accepted_at=now()-interval '4 days'
where idempotency_key='66666666-6666-4666-8666-666666666633';

set request.jwt.claim.role = 'service_role';
do $$
declare v_buyer_account uuid; v_clearing_account uuid; v_order uuid;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select id into v_order from public.orders
    where idempotency_key='66666666-6666-4666-8666-666666666633';
  v_buyer_account := public.financial_ensure_account(
    'buyer','44444444-4444-4444-8444-444444444404'::uuid,'available');
  v_clearing_account := public.financial_ensure_system_account('clearing','clearing');
  perform public.financial_post_simulated_transaction(
    'TEST-P7-PARTIAL-PAYMENT-001','TEST-P7-PARTIAL-PAYMENT-IDEM-001',
    'simulated_payment',v_order,'Partial simulated payment for Prompt 7 test',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_buyer_account,'direction','debit','amount',30.00),
      jsonb_build_object('account_id',v_clearing_account,'direction','credit','amount',30.00)
    )
  );
end $$;
select public._order_test_assert(
  public.citymarket_record_failed_delivery_refunds() = 1,
  'worker records failed-delivery eligibility for a partially paid order'
);
select public._order_test_assert(
  public.citymarket_process_failed_delivery_refund((
    select id from public.citymarket_failed_delivery_refunds
    where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666633')
  )) is not null,
  'partial-payment failed-delivery refund posts successfully'
);
reset request.jwt.claim.role;
select public._order_test_assert(
  (select status='processed' and recorded_paid_amount=30.00
      and eligible_refund_amount=30.00 and product_refund_amount=30.00
      and delivery_refund_amount=0 and refund_transaction_id is not null
   from public.citymarket_failed_delivery_refunds
   where order_id=(select id from public.orders where idempotency_key='66666666-6666-4666-8666-666666666633'))
  and (select status='refunded' from public.orders
   where idempotency_key='66666666-6666-4666-8666-666666666633'),
  'refund never exceeds partial simulated payment amount'
);

-- An account marked as seller but without an approved seller_profiles row
-- must fail closed; NULL onboarding status must never bypass the guard.
update public.profiles
set account_type = 'seller'
where id = '44444444-4444-4444-8444-444444444405';

select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select public.seller_set_delivery_fee(9.99)$q$,
  '42501',
  'seller account without onboarding profile cannot configure delivery fee'
);
select public._order_test_err(
  'authenticated', '44444444-4444-4444-8444-444444444405',
  $q$select public.seller_get_delivery_fee()$q$,
  '42501',
  'seller account without onboarding profile cannot read seller pricing'
);

select count(*) as passed_checks from public._order_test_results;

rollback;
