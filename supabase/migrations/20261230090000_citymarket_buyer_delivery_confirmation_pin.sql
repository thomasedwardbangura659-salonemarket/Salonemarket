-- CITYMarket Prompt 4: buyer delivery-confirmation PIN.
-- Additive only. Test on a disposable database after Prompt 2 and Prompt 3.
create table if not exists public.order_delivery_confirmation_pins (
  order_id uuid primary key references public.orders(id) on delete cascade,
  pin_hash text not null check (pin_hash ~ '^[0-9a-f]{64}$'),
  pin_ciphertext bytea not null,
  expires_at timestamptz not null,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  issued_at timestamptz not null default now(),
  verified_at timestamptz,
  constraint order_delivery_pin_ciphertext_length check (octet_length(pin_ciphertext) between 29 and 128)
);
alter table public.order_delivery_confirmation_pins enable row level security;
revoke all on public.order_delivery_confirmation_pins from public, anon, authenticated;
grant all on public.order_delivery_confirmation_pins to service_role;

create or replace function public.delivery_confirmation_pin_issue(
  p_agent_id uuid, p_order_id uuid, p_pin_hash text, p_pin_ciphertext bytea, p_expires_at timestamptz
) returns void language plpgsql security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_agent public.seller_delivery_agents%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  -- Recheck and lock the agent inside the database transaction. This closes
  -- the race where an agent is suspended after the HTTP session check.
  select * into v_agent from public.seller_delivery_agents
    where id=p_agent_id and status='active' for update;
  if not found then raise exception 'Active delivery agent not found.' using errcode='42501'; end if;
  if p_pin_hash is null or p_pin_hash !~ '^[0-9a-f]{64}$' or p_pin_ciphertext is null
     or octet_length(p_pin_ciphertext) not between 29 and 128
     or p_expires_at <= now() or p_expires_at > now() + interval '48 hours' then
    raise exception 'Invalid PIN details.' using errcode='22023';
  end if;
  select * into v_order from public.orders
    where id=p_order_id and delivery_agent_id=p_agent_id
      and status='delivered_awaiting_confirmation' for update;
  if not found then raise exception 'Eligible delivery not found.' using errcode='P0002'; end if;
  insert into public.order_delivery_confirmation_pins(order_id,pin_hash,pin_ciphertext,expires_at)
    values(p_order_id,p_pin_hash,p_pin_ciphertext,p_expires_at)
    on conflict(order_id) do update set
      pin_hash=excluded.pin_hash,
      pin_ciphertext=excluded.pin_ciphertext,
      expires_at=excluded.expires_at,
      failed_attempts=0,
      issued_at=now(),
      verified_at=null
    where public.order_delivery_confirmation_pins.verified_at is null
      and (public.order_delivery_confirmation_pins.expires_at <= now()
        or public.order_delivery_confirmation_pins.failed_attempts >= 5);
end;
$$;
revoke all on function public.delivery_confirmation_pin_issue(uuid,uuid,text,bytea,timestamptz) from public,anon,authenticated;
grant execute on function public.delivery_confirmation_pin_issue(uuid,uuid,text,bytea,timestamptz) to service_role;

create or replace function public.buyer_delivery_confirmation_pin_verify(p_order_id uuid,p_buyer_id uuid,p_pin_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_pin public.order_delivery_confirmation_pins%rowtype;
begin
  if p_buyer_id is null or p_buyer_id <> auth.uid() or p_pin_hash is null or p_pin_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  select * into v_order from public.orders where id=p_order_id and buyer_id=p_buyer_id for update;
  if not found or v_order.status <> 'delivered_awaiting_confirmation' then return false; end if;
  select * into v_pin from public.order_delivery_confirmation_pins where order_id=p_order_id for update;
  if not found or v_pin.verified_at is not null or v_pin.expires_at <= now() or v_pin.failed_attempts >= 5 then return false; end if;
  if v_pin.pin_hash <> p_pin_hash then
    update public.order_delivery_confirmation_pins set failed_attempts=least(failed_attempts+1,5) where order_id=p_order_id;
    return false;
  end if;
  update public.order_delivery_confirmation_pins set verified_at=now() where order_id=p_order_id;
  update public.orders set status='delivery_confirmed' where id=p_order_id;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,'delivery_confirmed','Buyer confirmed delivery using the one-time delivery PIN.',p_buyer_id);
  return true;
end;
$$;
revoke all on function public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text) from public,anon;
grant execute on function public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text) to authenticated;

-- Delivery agents submit the buyer-provided PIN from their own authenticated session.
create or replace function public.delivery_agent_verify_confirmation_pin(
  p_agent_id uuid, p_order_id uuid, p_pin_hash text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_pin public.order_delivery_confirmation_pins%rowtype;
  v_agent public.seller_delivery_agents%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' or p_agent_id is null
     or p_pin_hash is null or p_pin_hash !~ '^[0-9a-f]{64}
    where id=p_order_id and delivery_agent_id=p_agent_id for update;
  if not found or v_order.status <> 'delivered_awaiting_confirmation' then return false; end if;
  select * into v_pin from public.order_delivery_confirmation_pins
    where order_id=p_order_id for update;
  if not found or v_pin.verified_at is not null or v_pin.expires_at <= now()
     or v_pin.failed_attempts >= 5 then return false; end if;
  if v_pin.pin_hash <> p_pin_hash then
    update public.order_delivery_confirmation_pins
      set failed_attempts=least(failed_attempts+1,5) where order_id=p_order_id;
    return false;
  end if;
  update public.order_delivery_confirmation_pins set verified_at=now() where order_id=p_order_id;
  update public.orders set status='delivery_confirmed' where id=p_order_id;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,'delivery_confirmed','Delivery agent verified the buyer-provided one-time PIN.',null);
  return true;
end;
$$;
revoke all on function public.delivery_agent_verify_confirmation_pin(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.delivery_agent_verify_confirmation_pin(uuid,uuid,text) to service_role;

-- The buyer-facing PIN is for disclosure only; confirmation must be submitted by the assigned agent.
revoke all on function public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text) from public,anon,authenticated;
 then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  -- The database must enforce current active status, not trust a session
  -- check that may have happened before a concurrent seller suspension.
  select * into v_agent from public.seller_delivery_agents
    where id=p_agent_id and status='active' for update;
  if not found then raise exception 'Active delivery agent not found.' using errcode='42501'; end if;
  select * into v_order from public.orders
    where id=p_order_id and delivery_agent_id=p_agent_id for update;
  if not found or v_order.status <> 'delivered_awaiting_confirmation' then return false; end if;
  select * into v_pin from public.order_delivery_confirmation_pins
    where order_id=p_order_id for update;
  if not found or v_pin.verified_at is not null or v_pin.expires_at <= now()
     or v_pin.failed_attempts >= 5 then return false; end if;
  if v_pin.pin_hash <> p_pin_hash then
    update public.order_delivery_confirmation_pins
      set failed_attempts=least(failed_attempts+1,5) where order_id=p_order_id;
    return false;
  end if;
  update public.order_delivery_confirmation_pins set verified_at=now() where order_id=p_order_id;
  update public.orders set status='delivery_confirmed' where id=p_order_id;
  insert into public.order_events(order_id,status,note,created_by)
    values(p_order_id,'delivery_confirmed','Delivery agent verified the buyer-provided one-time PIN.',null);
  return true;
end;
$$;
revoke all on function public.delivery_agent_verify_confirmation_pin(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.delivery_agent_verify_confirmation_pin(uuid,uuid,text) to service_role;

-- The buyer-facing PIN is for disclosure only; confirmation must be submitted by the assigned agent.
revoke all on function public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text) from public,anon,authenticated;
