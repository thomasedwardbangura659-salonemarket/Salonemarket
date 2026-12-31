-- CITYMarket Prompt 5: simulated internal wallet and immutable double-entry ledger.
-- Additive only. This migration does not move, import, or represent real customer money.
-- Apply to disposable PostgreSQL/Supabase first. Never apply to production without approval.

create table if not exists public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('buyer','seller','delivery_agent','platform','tax','clearing')),
  owner_id uuid,
  bucket text not null check (bucket in ('pending','available','paid','refunded','disputed','clearing','commission','tax')),
  account_code text not null unique check (char_length(btrim(account_code)) between 3 and 100),
  currency text not null default 'SLE' check (currency = 'SLE'),
  normal_balance text not null check (normal_balance in ('debit','credit')),
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  constraint financial_account_owner_shape check (
    (owner_type in ('buyer','seller','delivery_agent') and owner_id is not null and is_system = false)
    or (owner_type in ('platform','tax','clearing') and owner_id is null and is_system = true)
  )
);
create unique index if not exists financial_accounts_owner_bucket_unique
  on public.financial_accounts(owner_type, owner_id, bucket)
  where owner_id is not null;
create unique index if not exists financial_accounts_system_bucket_unique
  on public.financial_accounts(owner_type, bucket)
  where owner_id is null;

create table if not exists public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (char_length(btrim(reference)) between 8 and 120),
  idempotency_key text not null unique check (char_length(btrim(idempotency_key)) between 8 and 160),
  order_id uuid references public.orders(id) on delete restrict,
  transaction_type text not null check (transaction_type in (
    'opening','simulated_payment','pending_credit','release_to_available',
    'simulated_payout','refund','dispute_hold','dispute_release','reversal','adjustment'
  )),
  status text not null default 'posted' check (status in ('posted','reversed')),
  is_simulated boolean not null default true check (is_simulated = true),
  description text not null check (char_length(btrim(description)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  reverses_transaction_id uuid references public.financial_transactions(id) on delete restrict,
  created_at timestamptz not null default now()
);
create unique index if not exists financial_transactions_one_reversal
  on public.financial_transactions(reverses_transaction_id)
  where reverses_transaction_id is not null;
create index if not exists financial_transactions_order_created_idx
  on public.financial_transactions(order_id, created_at desc)
  where order_id is not null;

create table if not exists public.financial_ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references public.financial_transactions(id) on delete restrict,
  account_id uuid not null references public.financial_accounts(id) on delete restrict,
  direction text not null check (direction in ('debit','credit')),
  amount numeric(14,2) not null check (
    amount > 0 and amount <> 'NaN'::numeric and amount <> 'Infinity'::numeric
  ),
  currency text not null default 'SLE' check (currency = 'SLE'),
  created_at timestamptz not null default now(),
  unique(transaction_id, account_id, direction)
);
create index if not exists financial_ledger_entries_account_idx
  on public.financial_ledger_entries(account_id, created_at desc);
create index if not exists financial_ledger_entries_transaction_idx
  on public.financial_ledger_entries(transaction_id);

alter table public.financial_accounts enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.financial_ledger_entries enable row level security;
revoke all on public.financial_accounts from public, anon, authenticated;
revoke all on public.financial_transactions from public, anon, authenticated;
revoke all on public.financial_ledger_entries from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.financial_accounts from service_role;
revoke insert, update, delete, truncate, references, trigger on public.financial_transactions from service_role;
revoke insert, update, delete, truncate, references, trigger on public.financial_ledger_entries from service_role;
grant select on public.financial_accounts, public.financial_transactions, public.financial_ledger_entries to service_role;

-- Ledger rows are append-only. Corrections must be represented by a reversal,
-- never by editing or deleting a posted transaction or entry.
create or replace function public.financial_reject_ledger_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Financial ledger records are immutable; create a reversal instead.'
    using errcode = '55000';
end;
$$;
revoke all on function public.financial_reject_ledger_mutation() from public, anon, authenticated;
drop trigger if exists financial_ledger_entries_immutable on public.financial_ledger_entries;
create trigger financial_ledger_entries_immutable
  before update or delete on public.financial_ledger_entries
  for each row execute function public.financial_reject_ledger_mutation();

create or replace function public.financial_transactions_guard_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> new.status
     and not (old.status = 'posted' and new.status = 'reversed') then
    raise exception 'Invalid financial transaction state change.' using errcode = '55000';
  end if;
  if row(old.reference,old.idempotency_key,old.order_id,old.transaction_type,
         old.is_simulated,old.description,old.created_by,old.created_at)
     is distinct from
     row(new.reference,new.idempotency_key,new.order_id,new.transaction_type,
         new.is_simulated,new.description,new.created_by,new.created_at) then
    raise exception 'Financial transaction details are immutable.' using errcode = '55000';
  end if;
  if old.reverses_transaction_id is not null
     or (new.reverses_transaction_id is not null and
         (new.transaction_type <> 'reversal' or old.status <> 'posted')) then
    raise exception 'Invalid reversal reference update.' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function public.financial_transactions_guard_update() from public, anon, authenticated;
drop trigger if exists financial_transactions_guard on public.financial_transactions;
create trigger financial_transactions_guard
  before update on public.financial_transactions
  for each row execute function public.financial_transactions_guard_update();
drop trigger if exists financial_transactions_no_delete on public.financial_transactions;
create trigger financial_transactions_no_delete
  before delete on public.financial_transactions
  for each row execute function public.financial_reject_ledger_mutation();

-- Create a wallet/account bucket for a marketplace user or delivery agent.
-- Only trusted server code may provision accounts; owner identity is verified here.
create or replace function public.financial_ensure_account(
  p_owner_type text, p_owner_id uuid, p_bucket text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_code text; v_normal text; v_id uuid;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  ) <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_owner_type not in ('buyer','seller','delivery_agent')
     or p_owner_id is null
     or p_bucket not in ('pending','available','paid','refunded','disputed') then
    raise exception 'Invalid financial account details.' using errcode = '22023';
  end if;
  if p_owner_type = 'delivery_agent' then
    if not exists(select 1 from public.seller_delivery_agents where id=p_owner_id) then
      raise exception 'Delivery agent not found.' using errcode = 'P0002';
    end if;
  elsif not exists(select 1 from public.profiles where id=p_owner_id
      and account_type = case when p_owner_type='buyer' then 'customer' else 'seller' end) then
    raise exception 'Marketplace account not found.' using errcode = 'P0002';
  end if;
  v_code := p_owner_type || ':' || p_owner_id::text || ':' || p_bucket;
  v_normal := 'credit';
  insert into public.financial_accounts(owner_type,owner_id,bucket,account_code,normal_balance)
  values(p_owner_type,p_owner_id,p_bucket,v_code,v_normal)
  on conflict do nothing;
  select id into v_id from public.financial_accounts
    where owner_type=p_owner_type and owner_id=p_owner_id and bucket=p_bucket;
  return v_id;
end;
$$;
revoke all on function public.financial_ensure_account(text,uuid,text) from public, anon, authenticated;
grant execute on function public.financial_ensure_account(text,uuid,text) to service_role;

-- System accounts are provisioned idempotently by service role.
create or replace function public.financial_ensure_system_account(
  p_owner_type text, p_bucket text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_code text;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  ) <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_owner_type not in ('platform','tax','clearing')
     or p_bucket not in ('clearing','commission','tax','pending','available','paid','refunded','disputed') then
    raise exception 'Invalid system account.' using errcode = '22023';
  end if;
  v_code := 'system:' || p_owner_type || ':' || p_bucket;
  insert into public.financial_accounts(owner_type,owner_id,bucket,account_code,normal_balance,is_system)
  values(p_owner_type,null,p_bucket,v_code,case when p_owner_type='clearing' then 'debit' else 'credit' end,true)
  on conflict do nothing;
  select id into v_id from public.financial_accounts
    where owner_type=p_owner_type and owner_id is null and bucket=p_bucket;
  return v_id;
end;
$$;
revoke all on function public.financial_ensure_system_account(text,text) from public, anon, authenticated;
grant execute on function public.financial_ensure_system_account(text,text) to service_role;

-- Atomically post a balanced, simulated journal. The idempotency key prevents
-- duplicate financial effects if an API request is retried.
create or replace function public.financial_post_simulated_transaction(
  p_reference text, p_idempotency_key text, p_transaction_type text,
  p_order_id uuid, p_description text, p_created_by uuid, p_entries jsonb
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_debits numeric(14,2);
  v_credits numeric(14,2);
  v_count integer;
  v_existing public.financial_transactions%rowtype;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  ) <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_reference is null or char_length(btrim(p_reference)) not between 8 and 120
     or p_idempotency_key is null or char_length(btrim(p_idempotency_key)) not between 8 and 160
     or p_transaction_type not in ('opening','simulated_payment','pending_credit',
       'release_to_available','simulated_payout','refund','dispute_hold','dispute_release','reversal','adjustment')
     or p_description is null or char_length(btrim(p_description)) not between 3 and 500
     or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) < 2
     or jsonb_array_length(p_entries) > 20 then
    raise exception 'Invalid simulated transaction.' using errcode = '22023';
  end if;

  select * into v_existing from public.financial_transactions
    where idempotency_key=p_idempotency_key;
  if found then
    if v_existing.reference <> p_reference
       or v_existing.transaction_type <> p_transaction_type
       or v_existing.order_id is distinct from p_order_id then
      raise exception 'Idempotency key was already used for a different transaction.' using errcode = '23505';
    end if;
    return v_existing.id;
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_entries) as e(account_id uuid,direction text,amount numeric)
    where e.account_id is null or e.direction not in ('debit','credit')
       or e.amount is null or e.amount <= 0 or e.amount <> round(e.amount,2)
  ) then raise exception 'Invalid ledger entry.' using errcode = '22023'; end if;

  select count(*), coalesce(sum(e.amount) filter(where e.direction='debit'),0),
         coalesce(sum(e.amount) filter(where e.direction='credit'),0)
    into v_count,v_debits,v_credits
  from jsonb_to_recordset(p_entries) as e(account_id uuid,direction text,amount numeric);
  if v_count < 2 or v_debits <= 0 or v_debits <> v_credits then
    raise exception 'Journal entries must contain equal debit and credit totals.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_entries) as e(account_id uuid,direction text,amount numeric)
    left join public.financial_accounts a on a.id=e.account_id
    where a.id is null or a.currency <> 'SLE'
  ) then raise exception 'Ledger account missing or currency mismatch.' using errcode = '22023'; end if;

  insert into public.financial_transactions(reference,idempotency_key,order_id,transaction_type,
    description,created_by,is_simulated)
  values(btrim(p_reference),btrim(p_idempotency_key),p_order_id,p_transaction_type,
    btrim(p_description),p_created_by,true)
  returning id into v_id;

  insert into public.financial_ledger_entries(transaction_id,account_id,direction,amount,currency)
  select v_id,e.account_id,e.direction,e.amount,'SLE'
  from jsonb_to_recordset(p_entries) as e(account_id uuid,direction text,amount numeric);
  return v_id;
end;
$$;
revoke all on function public.financial_post_simulated_transaction(text,text,text,uuid,text,uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.financial_post_simulated_transaction(text,text,text,uuid,text,uuid,jsonb)
  to service_role;

-- Reverse a posted journal by creating a second, exactly opposite journal.
create or replace function public.financial_reverse_simulated_transaction(
  p_transaction_id uuid, p_reference text, p_idempotency_key text, p_reason text, p_created_by uuid
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_original public.financial_transactions%rowtype; v_reversal uuid;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  ) <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  select * into v_original from public.financial_transactions
    where id=p_transaction_id for update;
  if not found then
    raise exception 'Posted transaction not found.' using errcode = '22023';
  end if;
  if v_original.status = 'reversed' then
    select id into v_reversal from public.financial_transactions
      where reverses_transaction_id=p_transaction_id
        and reference=btrim(p_reference)
        and idempotency_key=btrim(p_idempotency_key);
    if found then return v_reversal; end if;
    raise exception 'Transaction already has a reversal.' using errcode = '23505';
  end if;
  if exists(select 1 from public.financial_transactions where reverses_transaction_id=p_transaction_id) then
    raise exception 'Transaction already has a reversal.' using errcode = '23505';
  end if;
  v_reversal := public.financial_post_simulated_transaction(
    p_reference,p_idempotency_key,'reversal',v_original.order_id,
    p_reason,p_created_by,
    (select jsonb_agg(jsonb_build_object(
      'account_id',e.account_id,
      'direction',case when e.direction='debit' then 'credit' else 'debit' end,
      'amount',e.amount
    )) from public.financial_ledger_entries e where e.transaction_id=p_transaction_id)
  );
  update public.financial_transactions
    set status='reversed',reverses_transaction_id=null
    where id=p_transaction_id;
  update public.financial_transactions
    set reverses_transaction_id=p_transaction_id
    where id=v_reversal;
  return v_reversal;
end;
$$;
revoke all on function public.financial_reverse_simulated_transaction(uuid,text,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.financial_reverse_simulated_transaction(uuid,text,text,text,uuid)
  to service_role;

-- Read-only owner wallet statement. Agents use the private server session API;
-- this authenticated RPC exposes only the caller's buyer/seller accounts.
create or replace function public.financial_my_wallet_summary()
returns table (
  account_id uuid, owner_type text, bucket text, currency text,
  balance numeric(14,2), is_simulated boolean
) language plpgsql security definer stable set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_type text;
begin
  if v_uid is null then raise exception 'Sign in required.' using errcode='42501'; end if;
  select p.account_type into v_type from public.profiles p where p.id=v_uid;
  if not found then raise exception 'Profile not found.' using errcode='P0002'; end if;
  return query
  select a.id,a.owner_type,a.bucket,a.currency,
    coalesce(sum(case when e.direction=a.normal_balance then e.amount else -e.amount end)
      filter (where t.id is not null),0)::numeric(14,2),
    true
  from public.financial_accounts a
  left join public.financial_ledger_entries e on e.account_id=a.id
  left join public.financial_transactions t on t.id=e.transaction_id and t.status='posted'
  where a.owner_id=v_uid
    and a.owner_type=case when v_type='seller' then 'seller' else 'buyer' end
  group by a.id,a.owner_type,a.bucket,a.currency,a.normal_balance
  order by a.bucket;
end;
$$;
revoke all on function public.financial_my_wallet_summary() from public, anon;
grant execute on function public.financial_my_wallet_summary() to authenticated;

comment on table public.financial_accounts is
  'CITYMarket simulated wallet subaccounts. Database balances are accounting projections, not deposits or electronic money.';
comment on table public.financial_transactions is
  'Immutable simulated journal headers. Real-money transactions are not supported in this phase.';
comment on table public.financial_ledger_entries is
  'Append-only double-entry journal lines in SLE. Every posted journal must balance.';

-- Read-only transaction history for the signed-in buyer or seller. Each row is
-- limited to the caller's own wallet account; no other account IDs are accepted.
create or replace function public.financial_my_wallet_transactions(p_limit integer default 50)
returns table (
  reference text, order_id uuid, transaction_type text, description text,
  created_at timestamptz, bucket text, direction text, amount numeric(14,2), currency text
) language plpgsql security definer stable set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_type text;
begin
  if v_uid is null then raise exception 'Sign in required.' using errcode='42501'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid transaction history limit.' using errcode='22023';
  end if;
  select p.account_type into v_type from public.profiles p where p.id=v_uid;
  if not found then raise exception 'Profile not found.' using errcode='P0002'; end if;
  return query
  select t.reference,t.order_id,t.transaction_type,t.description,t.created_at,
    a.bucket,e.direction,e.amount,e.currency
  from public.financial_accounts a
  join public.financial_ledger_entries e on e.account_id=a.id
  join public.financial_transactions t on t.id=e.transaction_id and t.status='posted'
  where a.owner_id=v_uid
    and a.owner_type=case when v_type='seller' then 'seller' else 'buyer' end
  order by t.created_at desc,e.id desc
  limit p_limit;
end;
$$;
revoke all on function public.financial_my_wallet_transactions(integer) from public, anon;
grant execute on function public.financial_my_wallet_transactions(integer) to authenticated;
