-- CITYMarket seller-managed delivery agents (Prompt 2).
-- Additive only: does not alter marketplace users, orders, listings, or CITYMarket Transport.
-- NIN is stored only as application-encrypted bytes (AES-256-GCM payload); never plaintext.
-- Server routes must encrypt/decrypt with a dedicated server-only key before using this table.
-- All access is service-role only; application routes must enforce seller ownership explicitly.

create table if not exists public.seller_delivery_agents (
  id uuid primary key default gen_random_uuid(),
  seller_user_id uuid not null references auth.users (id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  whatsapp_phone text not null check (char_length(btrim(whatsapp_phone)) between 7 and 24),
  residential_address text not null check (char_length(btrim(residential_address)) between 3 and 240),
  date_of_birth date not null check (date_of_birth < current_date),
  status text not null default 'pending_activation'
    check (status in ('pending_activation', 'active', 'suspended', 'deactivated')),
  activated_at timestamptz,
  suspended_at timestamptz,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists seller_delivery_agents_seller_created_idx
  on public.seller_delivery_agents (seller_user_id, created_at desc);
create index if not exists seller_delivery_agents_status_idx
  on public.seller_delivery_agents (status);

comment on table public.seller_delivery_agents is
  'Seller-owned marketplace delivery agents. Separate from CITYMarket Transport passenger drivers.';

create table if not exists public.seller_delivery_agent_private_data (
  agent_id uuid primary key references public.seller_delivery_agents (id) on delete cascade,
  nin_ciphertext bytea not null,
  nin_key_version text not null default 'v1'
    check (char_length(nin_key_version) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.seller_delivery_agent_private_data is
  'Highly restricted NIN data. nin_ciphertext must be AES-256-GCM encrypted by the server before insertion; no plaintext NIN is accepted or stored.';

create table if not exists public.seller_delivery_agent_credentials (
  agent_id uuid primary key references public.seller_delivery_agents (id) on delete cascade,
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
  on public.seller_delivery_agent_credentials (activation_expires_at)
  where activation_code_hash is not null;

create table if not exists public.seller_delivery_agent_sessions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.seller_delivery_agents (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists seller_delivery_agent_sessions_agent_idx
  on public.seller_delivery_agent_sessions (agent_id, expires_at desc);

-- All tables are private. Server routes use the service-role client and must
-- independently verify the authenticated seller_id or agent session on every request.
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

-- No client policies are intentionally created. NIN, password hashes, activation
-- hashes and session hashes are never directly selectable by browser clients.

-- Reuse the project's shared updated_at trigger helper.
drop trigger if exists seller_delivery_agents_set_updated_at on public.seller_delivery_agents;
create trigger seller_delivery_agents_set_updated_at
  before update on public.seller_delivery_agents
  for each row execute function public.set_updated_at();

drop trigger if exists seller_delivery_agent_private_data_set_updated_at on public.seller_delivery_agent_private_data;
create trigger seller_delivery_agent_private_data_set_updated_at
  before update on public.seller_delivery_agent_private_data
  for each row execute function public.set_updated_at();

drop trigger if exists seller_delivery_agent_credentials_set_updated_at on public.seller_delivery_agent_credentials;
create trigger seller_delivery_agent_credentials_set_updated_at
  before update on public.seller_delivery_agent_credentials
  for each row execute function public.set_updated_at();
