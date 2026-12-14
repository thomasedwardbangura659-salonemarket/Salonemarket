-- Salone Market Stage C — customer/seller profiles
-- Apply in the Supabase SQL editor (or `supabase db push`) before testing auth.
-- Safe to run once on a fresh project.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  email text not null,
  phone text,
  account_type text not null default 'customer'
    check (account_type in ('customer', 'seller')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Basic marketplace profile. Account privileges such as admin/founder live in staff_roles, never here.';

create index if not exists profiles_email_idx on public.profiles (lower(email));

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically for every confirmed or unconfirmed auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', 'customer'));
  provided_name text := left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''), 120);
  provided_phone text := left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone', '')), ''), 30);
  fallback_name text := left(
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Salone Member'),
    120
  );
begin
  insert into public.profiles (id, full_name, email, phone, account_type)
  values (
    new.id,
    case
      when provided_name is not null and char_length(provided_name) >= 2 then provided_name
      when char_length(fallback_name) >= 2 then fallback_name
      else 'Salone Member'
    end,
    coalesce(new.email, ''),
    provided_phone,
    case when requested_type = 'seller' then 'seller' else 'customer' end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the profile email in sync when the auth email changes.
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = new.email
  where id = new.id and email is distinct from new.email;

  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- Trigger functions are not RPC endpoints. Triggers still fire normally, but
-- public, anon and authenticated roles cannot execute these functions directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.sync_profile_email() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
