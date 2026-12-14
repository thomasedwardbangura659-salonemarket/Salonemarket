-- Salone Market Stage C — seller/business profiles
-- Verification status is controlled by the marketplace, never self-approved.

create table if not exists public.seller_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  seller_type text not null check (seller_type in ('individual', 'business')),
  store_name text not null check (char_length(btrim(store_name)) between 2 and 120),
  contact_phone text not null check (char_length(btrim(contact_phone)) between 7 and 30),
  city text not null check (char_length(btrim(city)) between 2 and 80),
  area text check (area is null or char_length(btrim(area)) <= 80),
  description text not null check (char_length(btrim(description)) between 20 and 1200),
  business_address text check (
    business_address is null or char_length(btrim(business_address)) <= 240
  ),
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected', 'suspended')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seller_business_address_required check (
    seller_type = 'individual'
    or (business_address is not null and char_length(btrim(business_address)) >= 5)
  )
);

comment on table public.seller_profiles is
  'Seller or business profile. verification_status is changed only by marketplace staff (service role) or database owners.';

create index if not exists seller_profiles_status_idx
  on public.seller_profiles (verification_status);
create index if not exists seller_profiles_city_idx
  on public.seller_profiles (lower(city));

drop trigger if exists seller_profiles_set_updated_at on public.seller_profiles;
create trigger seller_profiles_set_updated_at
  before update on public.seller_profiles
  for each row execute function public.set_updated_at();

-- Upgrading to a seller is handled by the database, not by editing profiles.
create or replace function public.handle_seller_profile_saved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set account_type = 'seller'
  where id = new.user_id and account_type <> 'seller';

  return new;
end;
$$;

drop trigger if exists on_seller_profile_saved on public.seller_profiles;
create trigger on_seller_profile_saved
  after insert or update on public.seller_profiles
  for each row execute function public.handle_seller_profile_saved();

-- Customers/sellers may edit their details but may never approve themselves.
create or replace function public.guard_seller_verification()
returns trigger
language plpgsql
as $$
begin
  -- service_role (future admin actions), anon and database owners bypass this guard
  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.verification_status is distinct from 'pending'
       or new.verified_at is not null then
      raise exception 'Seller verification must start as pending and unverified.';
    end if;
    return new;
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.verified_at is distinct from old.verified_at then
    -- A rejected seller who edits their details is automatically re-queued.
    if old.verification_status = 'rejected'
       and new.verification_status = 'pending'
       and new.verified_at is null then
      return new;
    end if;
    raise exception 'Sellers cannot change their verification status.';
  end if;

  if old.verification_status = 'rejected' then
    new.verification_status := 'pending';
    new.verified_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists seller_profiles_guard_verification on public.seller_profiles;
create trigger seller_profiles_guard_verification
  before insert or update on public.seller_profiles
  for each row execute function public.guard_seller_verification();

-- Trigger functions are not RPC endpoints. Triggers still fire normally, but
-- public, anon and authenticated roles cannot execute these functions directly.
revoke execute on function public.handle_seller_profile_saved() from public, anon, authenticated;
revoke execute on function public.guard_seller_verification() from public, anon, authenticated;
