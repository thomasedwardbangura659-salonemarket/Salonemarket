-- CITYMarket Prompt 6: seller-controlled flat delivery fee and transparent allocation snapshots.
-- Additive only. No real payments, settlements or production data changes.

create table if not exists public.seller_delivery_pricing (
  seller_id uuid primary key references auth.users(id) on delete cascade,
  delivery_fee numeric(14,2) not null default 0
    check (delivery_fee >= 0 and delivery_fee <= 5000 and delivery_fee <> 'NaN'::numeric and delivery_fee <> 'Infinity'::numeric),
  updated_at timestamptz not null default now()
);
alter table public.seller_delivery_pricing enable row level security;
revoke all on public.seller_delivery_pricing from public, anon, authenticated;
grant select on public.seller_delivery_pricing to service_role;

create table if not exists public.citymarket_delivery_allocation_rules (
  rule_key text primary key check (rule_key = 'default'),
  agent_percent numeric(5,2) not null default 70 check (agent_percent >= 70 and agent_percent <= 95),
  platform_percent numeric(5,2) not null default 10 check (platform_percent = 10),
  tax_percent numeric(5,2) not null default 5 check (tax_percent >= 0 and tax_percent <= 20),
  unallocated_percent numeric(5,2) not null default 15 check (unallocated_percent >= 0),
  updated_at timestamptz not null default now(),
  constraint citymarket_delivery_allocation_total check (
    agent_percent + platform_percent + tax_percent + unallocated_percent = 100
  )
);
insert into public.citymarket_delivery_allocation_rules
  (rule_key,agent_percent,platform_percent,tax_percent,unallocated_percent)
values ('default',70,10,5,15)
on conflict (rule_key) do nothing;
alter table public.citymarket_delivery_allocation_rules enable row level security;
revoke all on public.citymarket_delivery_allocation_rules from public, anon, authenticated;
grant select on public.citymarket_delivery_allocation_rules to service_role;

create table if not exists public.order_delivery_fee_allocations (
  order_id uuid primary key references public.orders(id) on delete restrict,
  currency text not null default 'SLE' check (currency = 'SLE'),
  delivery_fee numeric(14,2) not null check (delivery_fee >= 0),
  agent_percent numeric(5,2) not null,
  platform_percent numeric(5,2) not null,
  tax_percent numeric(5,2) not null,
  unallocated_percent numeric(5,2) not null,
  agent_amount numeric(14,2) not null,
  platform_amount numeric(14,2) not null,
  provisional_tax_amount numeric(14,2) not null,
  unallocated_amount numeric(14,2) not null,
  is_simulated boolean not null default true check (is_simulated = true),
  created_at timestamptz not null default now(),
  constraint order_delivery_fee_allocation_balanced check (
    agent_amount + platform_amount + provisional_tax_amount + unallocated_amount = delivery_fee
  ),
  constraint order_delivery_fee_percent_balanced check (
    agent_percent + platform_percent + tax_percent + unallocated_percent = 100
  )
);
alter table public.order_delivery_fee_allocations enable row level security;
revoke all on public.order_delivery_fee_allocations from public, anon, authenticated;
grant select on public.order_delivery_fee_allocations to service_role;

-- Seller can set only their own flat delivery fee. A zero fee means free delivery.
create or replace function public.seller_set_delivery_fee(p_delivery_fee numeric)
returns numeric language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_type text; v_status text;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  select p.account_type into v_type from public.profiles p where p.id=v_uid;
  select sp.onboarding_status into v_status from public.seller_profiles sp where sp.user_id=v_uid;
  if v_type is distinct from 'seller' or v_status is distinct from 'approved' then
    raise exception 'An approved seller account is required.' using errcode='42501';
  end if;
  if p_delivery_fee is null or p_delivery_fee < 0 or p_delivery_fee > 5000
     or p_delivery_fee <> round(p_delivery_fee,2) then
    raise exception 'Delivery fee must be between SLE 0.00 and SLE 5,000.00, with at most two decimal places.' using errcode='22023';
  end if;
  insert into public.seller_delivery_pricing(seller_id,delivery_fee,updated_at)
  values(v_uid,p_delivery_fee,now())
  on conflict(seller_id) do update set delivery_fee=excluded.delivery_fee,updated_at=now();
  return p_delivery_fee;
end;
$$;
revoke all on function public.seller_set_delivery_fee(numeric) from public, anon;
grant execute on function public.seller_set_delivery_fee(numeric) to authenticated;

create or replace function public.seller_get_delivery_fee()
returns numeric language plpgsql security definer stable set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_type text; v_status text; v_fee numeric(14,2);
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  select p.account_type into v_type from public.profiles p where p.id=v_uid;
  select sp.onboarding_status into v_status from public.seller_profiles sp where sp.user_id=v_uid;
  if v_type is distinct from 'seller' or v_status is distinct from 'approved' then
    raise exception 'An approved seller account is required.' using errcode='42501';
  end if;
  select delivery_fee into v_fee from public.seller_delivery_pricing where seller_id=v_uid;
  return coalesce(v_fee,0)::numeric(14,2);
end;
$$;
revoke all on function public.seller_get_delivery_fee() from public, anon;
grant execute on function public.seller_get_delivery_fee() to authenticated;

-- Buyer quote is derived from a public listing; no seller ID or fee is trusted from the browser.
create or replace function public.checkout_get_delivery_fee(p_listing_id uuid)
returns table(seller_id uuid, delivery_fee numeric(14,2))
language plpgsql security definer stable set search_path = ''
as $$
declare v_seller uuid; v_fee numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Sign in required.' using errcode='42501'; end if;
  select l.seller_id into v_seller from public.listings l
  where l.id=p_listing_id and public.listing_is_public(l.id);
  if not found then raise exception 'Listing is no longer available.' using errcode='P0002'; end if;
  select p.delivery_fee into v_fee from public.seller_delivery_pricing p where p.seller_id=v_seller;
  return query select v_seller,coalesce(v_fee,0)::numeric(14,2);
end;
$$;
revoke all on function public.checkout_get_delivery_fee(uuid) from public, anon;
grant execute on function public.checkout_get_delivery_fee(uuid) to authenticated;

-- Founder/service configuration: tax remains provisional and configurable.
create or replace function public.citymarket_update_delivery_tax_percent(p_tax_percent numeric)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  if p_tax_percent is null or p_tax_percent < 0 or p_tax_percent > 20
     or p_tax_percent <> round(p_tax_percent,2) then
    raise exception 'Tax planning percentage must be between 0 and 20.' using errcode='22023';
  end if;
  update public.citymarket_delivery_allocation_rules
  set tax_percent=p_tax_percent,
      unallocated_percent=100-agent_percent-platform_percent-p_tax_percent,
      updated_at=now()
  where rule_key='default';
end;
$$;
revoke all on function public.citymarket_update_delivery_tax_percent(numeric) from public, anon, authenticated;
grant execute on function public.citymarket_update_delivery_tax_percent(numeric) to service_role;

-- Exact cent allocation: residual cents remain unallocated, so no rounding drift occurs.
create or replace function public.citymarket_calculate_delivery_allocation(p_delivery_fee numeric)
returns table(
  delivery_fee numeric(14,2), agent_percent numeric(5,2), agent_amount numeric(14,2),
  platform_percent numeric(5,2), platform_amount numeric(14,2),
  tax_percent numeric(5,2), provisional_tax_amount numeric(14,2),
  unallocated_percent numeric(5,2), unallocated_amount numeric(14,2)
) language plpgsql security definer stable set search_path = ''
as $$
declare
  r public.citymarket_delivery_allocation_rules%rowtype;
  v_agent numeric(14,2);
  v_platform numeric(14,2);
  v_tax numeric(14,2);
begin
  if p_delivery_fee is null or p_delivery_fee < 0 or p_delivery_fee > 5000
     or p_delivery_fee <> round(p_delivery_fee,2) then
    raise exception 'Invalid delivery fee.' using errcode='22023';
  end if;
  select * into r from public.citymarket_delivery_allocation_rules where rule_key='default';
  v_agent := round(p_delivery_fee*r.agent_percent/100,2);
  v_platform := round(p_delivery_fee*r.platform_percent/100,2);
  v_tax := round(p_delivery_fee*r.tax_percent/100,2);
  return query select p_delivery_fee::numeric(14,2),r.agent_percent,v_agent,
    r.platform_percent,v_platform,r.tax_percent,v_tax,r.unallocated_percent,
    (p_delivery_fee-v_agent-v_platform-v_tax)::numeric(14,2);
end;
$$;
revoke all on function public.citymarket_calculate_delivery_allocation(numeric) from public, anon, authenticated;
grant execute on function public.citymarket_calculate_delivery_allocation(numeric) to service_role;

-- Snapshot seller's configured fee into the order. Existing orders are not touched.
create or replace function public.orders_apply_seller_delivery_fee()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_fee numeric(14,2);
  v_expected text;
begin
  select delivery_fee into v_fee from public.seller_delivery_pricing where seller_id=new.seller_id;
  new.delivery_fee := coalesce(v_fee,0);
  new.total := new.subtotal + new.delivery_fee;
  v_expected := current_setting('citymarket.expected_delivery_fee',true);
  if v_expected is not null and v_expected <> ''
     and round(v_expected::numeric,2) <> new.delivery_fee then
    raise exception 'The seller changed the delivery fee. Refresh checkout and review the updated total.' using errcode='22023';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_apply_seller_delivery_fee() from public, anon, authenticated;
drop trigger if exists orders_apply_seller_delivery_fee on public.orders;
create trigger orders_apply_seller_delivery_fee
before insert on public.orders
for each row execute function public.orders_apply_seller_delivery_fee();

create or replace function public.orders_snapshot_delivery_fee_allocation()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r public.citymarket_delivery_allocation_rules%rowtype;
  v_agent numeric(14,2);
  v_platform numeric(14,2);
  v_tax numeric(14,2);
begin
  select * into r from public.citymarket_delivery_allocation_rules where rule_key='default';
  v_agent := round(new.delivery_fee*r.agent_percent/100,2);
  v_platform := round(new.delivery_fee*r.platform_percent/100,2);
  v_tax := round(new.delivery_fee*r.tax_percent/100,2);
  insert into public.order_delivery_fee_allocations(
    order_id,delivery_fee,agent_percent,platform_percent,tax_percent,unallocated_percent,
    agent_amount,platform_amount,provisional_tax_amount,unallocated_amount
  ) values (
    new.id,new.delivery_fee,r.agent_percent,r.platform_percent,r.tax_percent,r.unallocated_percent,
    v_agent,v_platform,v_tax,new.delivery_fee-v_agent-v_platform-v_tax
  );
  return new;
end;
$$;
revoke all on function public.orders_snapshot_delivery_fee_allocation() from public, anon, authenticated;
drop trigger if exists orders_snapshot_delivery_fee_allocation on public.orders;
create trigger orders_snapshot_delivery_fee_allocation
after insert on public.orders
for each row execute function public.orders_snapshot_delivery_fee_allocation();

comment on table public.seller_delivery_pricing is
  'Seller-configured flat delivery charge, in SLE, applied to new orders only.';
comment on table public.order_delivery_fee_allocations is
  'Immutable simulated allocation snapshot for each order delivery fee. It does not mean funds were received or settled.';
comment on column public.order_delivery_fee_allocations.provisional_tax_amount is
  'Planning estimate only; not tax legally collected or remitted.';

-- Checkout wrapper binds the buyer's displayed quote to the order insert.
-- The trigger rejects a fee that changed between quote and order creation.
create or replace function public.place_order_with_delivery_fee(
  p_items jsonb,
  p_contact_name text,
  p_contact_phone text,
  p_district_id uuid,
  p_locality_id uuid,
  p_delivery_address text,
  p_buyer_note text,
  p_idempotency_key uuid,
  p_expected_delivery_fee numeric
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_order_id uuid;
begin
  if p_expected_delivery_fee is null or p_expected_delivery_fee < 0
     or p_expected_delivery_fee > 5000
     or p_expected_delivery_fee <> round(p_expected_delivery_fee,2) then
    raise exception 'Invalid delivery fee quote.' using errcode='22023';
  end if;
  perform set_config('citymarket.expected_delivery_fee',p_expected_delivery_fee::text,true);
  v_order_id := public.place_order(
    p_items,p_contact_name,p_contact_phone,p_district_id,p_locality_id,
    p_delivery_address,p_buyer_note,p_idempotency_key
  );
  return v_order_id;
end;
$$;
revoke all on function public.place_order_with_delivery_fee(jsonb,text,text,uuid,uuid,text,text,uuid,numeric)
  from public, anon;
grant execute on function public.place_order_with_delivery_fee(jsonb,text,text,uuid,uuid,text,text,uuid,numeric)
  to authenticated;

-- Read-only allocation percentages for signed-in users so displayed estimates
-- always match the configuration captured for new orders.
create or replace function public.citymarket_get_delivery_allocation_rules()
returns table(agent_percent numeric(5,2),platform_percent numeric(5,2),
  tax_percent numeric(5,2),unallocated_percent numeric(5,2))
language plpgsql security definer stable set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in required.' using errcode='42501'; end if;
  return query select r.agent_percent,r.platform_percent,r.tax_percent,r.unallocated_percent
    from public.citymarket_delivery_allocation_rules r where r.rule_key='default';
end;
$$;
revoke all on function public.citymarket_get_delivery_allocation_rules() from public, anon;
grant execute on function public.citymarket_get_delivery_allocation_rules() to authenticated;
