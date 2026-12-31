-- CITYMarket seller-managed delivery agents (Prompt 2).
-- Additive only; separate from marketplace accounts and CITYMarket Transport drivers.
-- NIN is application-encrypted AES-256-GCM ciphertext. Never store plaintext NIN.

create table if not exists public.seller_delivery_agents (
  id uuid primary key default gen_random_uuid(),
  seller_user_id uuid not null references auth.users(id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  whatsapp_phone text not null check (char_length(btrim(whatsapp_phone)) between 7 and 24),
  residential_address text not null check (char_length(btrim(residential_address)) between 3 and 240),
  date_of_birth date not null,
  status text not null default 'pending_activation'
    check (status in ('pending_activation','active','suspended','deactivated')),
  activated_at timestamptz,
  suspended_at timestamptz,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists seller_delivery_agents_seller_created_idx
  on public.seller_delivery_agents(seller_user_id, created_at desc);
create index if not exists seller_delivery_agents_status_idx
  on public.seller_delivery_agents(status);
create unique index if not exists seller_delivery_agents_phone_unique
  on public.seller_delivery_agents(whatsapp_phone);

create table if not exists public.seller_delivery_agent_private_data (
  agent_id uuid primary key references public.seller_delivery_agents(id) on delete cascade,
  nin_ciphertext bytea not null,
  nin_key_version text not null default 'v1'
    check (char_length(nin_key_version) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.seller_delivery_agent_credentials (
  agent_id uuid primary key references public.seller_delivery_agents(id) on delete cascade,
  password_hash text,
  activation_code_hash text,
  activation_expires_at timestamptz,
  activation_attempts integer not null default 0 check (activation_attempts between 0 and 10),
  activation_consumed_at timestamptz,
  failed_login_attempts integer not null default 0 check (failed_login_attempts between 0 and 20),
  locked_until timestamptz,
  password_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seller_delivery_agent_credential_state_check check (
    (password_hash is null and activation_code_hash is not null)
    or (password_hash is not null and activation_code_hash is null)
  )
);

create index if not exists seller_delivery_agent_activation_expiry_idx
  on public.seller_delivery_agent_credentials(activation_expires_at)
  where activation_code_hash is not null;

create table if not exists public.seller_delivery_agent_sessions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.seller_delivery_agents(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists seller_delivery_agent_sessions_agent_idx
  on public.seller_delivery_agent_sessions(agent_id, expires_at desc);

alter table public.seller_delivery_agents enable row level security;
alter table public.seller_delivery_agent_private_data enable row level security;
alter table public.seller_delivery_agent_credentials enable row level security;
alter table public.seller_delivery_agent_sessions enable row level security;

revoke all on table public.seller_delivery_agents from anon, authenticated;
revoke all on table public.seller_delivery_agent_private_data from anon, authenticated;
revoke all on table public.seller_delivery_agent_credentials from anon, authenticated;
revoke all on table public.seller_delivery_agent_sessions from anon, authenticated;
grant all on table public.seller_delivery_agents to service_role;
grant all on table public.seller_delivery_agent_private_data to service_role;
grant all on table public.seller_delivery_agent_credentials to service_role;
grant all on table public.seller_delivery_agent_sessions to service_role;

-- Age eligibility is checked by a trigger/RPC, not a time-dependent CHECK constraint.
-- PostgreSQL CHECK constraints are assumed immutable; a person's age changes as time passes.
create or replace function public.validate_seller_delivery_agent_adult()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.date_of_birth is null or new.date_of_birth > (current_date - interval '18 years')::date then
    raise exception 'Delivery agents must be at least 18 years old';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_seller_delivery_agent_adult() from public, anon, authenticated;
drop trigger if exists seller_delivery_agents_validate_adult on public.seller_delivery_agents;
create trigger seller_delivery_agents_validate_adult before insert or update of date_of_birth
  on public.seller_delivery_agents for each row execute function public.validate_seller_delivery_agent_adult();

drop trigger if exists seller_delivery_agents_set_updated_at on public.seller_delivery_agents;
create trigger seller_delivery_agents_set_updated_at before update on public.seller_delivery_agents
  for each row execute function public.set_updated_at();
drop trigger if exists seller_delivery_agent_private_data_set_updated_at on public.seller_delivery_agent_private_data;
create trigger seller_delivery_agent_private_data_set_updated_at before update on public.seller_delivery_agent_private_data
  for each row execute function public.set_updated_at();
drop trigger if exists seller_delivery_agent_credentials_set_updated_at on public.seller_delivery_agent_credentials;
create trigger seller_delivery_agent_credentials_set_updated_at before update on public.seller_delivery_agent_credentials
  for each row execute function public.set_updated_at();

create or replace function public.seller_delivery_agent_create(
  p_seller_user_id uuid, p_full_name text, p_whatsapp_phone text,
  p_residential_address text, p_date_of_birth date, p_nin_ciphertext bytea,
  p_activation_code_hash text, p_activation_expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_agent_id uuid;
begin
  if p_seller_user_id is null
    or p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 120
    or p_whatsapp_phone is null or char_length(btrim(p_whatsapp_phone)) not between 7 and 24
    or p_residential_address is null or char_length(btrim(p_residential_address)) not between 3 and 240
    or p_date_of_birth is null or p_date_of_birth > (current_date - interval '18 years')::date
    or p_nin_ciphertext is null or octet_length(p_nin_ciphertext) < 29
    or p_activation_code_hash is null or p_activation_code_hash !~ '^[0-9a-f]{64}$'
    or p_activation_expires_at is null or p_activation_expires_at <= now()
    or p_activation_expires_at > now() + interval '24 hours'
  then raise exception 'Invalid delivery agent registration details'; end if;

  insert into public.seller_delivery_agents(seller_user_id,full_name,whatsapp_phone,residential_address,date_of_birth)
  values(p_seller_user_id,btrim(p_full_name),btrim(p_whatsapp_phone),btrim(p_residential_address),p_date_of_birth)
  returning id into v_agent_id;

  insert into public.seller_delivery_agent_private_data(agent_id,nin_ciphertext,nin_key_version)
  values(v_agent_id,p_nin_ciphertext,'v1');
  insert into public.seller_delivery_agent_credentials(agent_id,activation_code_hash,activation_expires_at)
  values(v_agent_id,p_activation_code_hash,p_activation_expires_at);
  return v_agent_id;
end;
$$;
revoke all on function public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamptz) from public,anon,authenticated;
grant execute on function public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamptz) to service_role;

create or replace function public.seller_delivery_agent_check_activation(p_whatsapp_phone text,p_activation_code_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_agent_id uuid; v_status text; v_code_hash text; v_expires_at timestamptz; v_attempts integer;
begin
  if p_whatsapp_phone is null or btrim(p_whatsapp_phone) = ''
    or p_activation_code_hash is null or p_activation_code_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  select a.id,a.status,c.activation_code_hash,c.activation_expires_at,c.activation_attempts
    into v_agent_id,v_status,v_code_hash,v_expires_at,v_attempts
  from public.seller_delivery_agents a join public.seller_delivery_agent_credentials c on c.agent_id=a.id
  where a.whatsapp_phone=p_whatsapp_phone order by a.created_at desc limit 1 for update of a,c;
  if v_agent_id is null or v_status <> 'pending_activation' or v_code_hash is null
    or v_expires_at is null or v_expires_at <= now() or v_attempts >= 10 then return false; end if;
  if v_code_hash <> p_activation_code_hash then
    update public.seller_delivery_agent_credentials
      set activation_attempts=least(activation_attempts+1,10) where agent_id=v_agent_id;
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.seller_delivery_agent_check_activation(text,text) from public,anon,authenticated;
grant execute on function public.seller_delivery_agent_check_activation(text,text) to service_role;

create or replace function public.seller_delivery_agent_activate(
  p_whatsapp_phone text,p_activation_code_hash text,p_password_hash text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_agent_id uuid; v_status text; v_code_hash text; v_expires_at timestamptz; v_attempts integer;
begin
  if p_whatsapp_phone is null or btrim(p_whatsapp_phone) = ''
    or p_activation_code_hash is null or p_activation_code_hash !~ '^[0-9a-f]{64}$'
    or p_password_hash is null or char_length(p_password_hash) not between 40 and 300 then return null; end if;
  select a.id,a.status,c.activation_code_hash,c.activation_expires_at,c.activation_attempts
    into v_agent_id,v_status,v_code_hash,v_expires_at,v_attempts
  from public.seller_delivery_agents a join public.seller_delivery_agent_credentials c on c.agent_id=a.id
  where a.whatsapp_phone=p_whatsapp_phone order by a.created_at desc limit 1 for update of a,c;
  if v_agent_id is null or v_status <> 'pending_activation' or v_code_hash is null
    or v_expires_at is null or v_expires_at <= now() or v_attempts >= 10 then return null; end if;
  if v_code_hash <> p_activation_code_hash then
    update public.seller_delivery_agent_credentials
      set activation_attempts=least(activation_attempts+1,10) where agent_id=v_agent_id;
    return null;
  end if;
  update public.seller_delivery_agent_credentials set password_hash=p_password_hash,
    activation_code_hash=null,activation_expires_at=null,activation_consumed_at=now(),
    password_changed_at=now(),activation_attempts=0 where agent_id=v_agent_id;
  update public.seller_delivery_agents set status='active',activated_at=now() where id=v_agent_id;
  return v_agent_id;
end;
$$;
revoke all on function public.seller_delivery_agent_activate(text,text,text) from public,anon,authenticated;
grant execute on function public.seller_delivery_agent_activate(text,text,text) to service_role;

create or replace function public.seller_delivery_agent_failed_login(p_agent_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.seller_delivery_agent_credentials
  set failed_login_attempts=least(failed_login_attempts+1,20),
      locked_until=case when failed_login_attempts+1 >= 5 then now()+interval '15 minutes' else locked_until end
  where agent_id=p_agent_id;
end;
$$;
create or replace function public.seller_delivery_agent_reset_login_failures(p_agent_id uuid)
returns void language sql security definer set search_path = ''
as $$ update public.seller_delivery_agent_credentials set failed_login_attempts=0,locked_until=null where agent_id=p_agent_id; $$;
revoke all on function public.seller_delivery_agent_failed_login(uuid) from public,anon,authenticated;
revoke all on function public.seller_delivery_agent_reset_login_failures(uuid) from public,anon,authenticated;
grant execute on function public.seller_delivery_agent_failed_login(uuid) to service_role;
grant execute on function public.seller_delivery_agent_reset_login_failures(uuid) to service_role;
