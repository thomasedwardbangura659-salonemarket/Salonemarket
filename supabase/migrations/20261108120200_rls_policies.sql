-- Salone Market Stage C — row level security and least-privilege grants
-- Public visitors get no access to private account tables.

alter table public.profiles enable row level security;
alter table public.seller_profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (
    auth.uid() = id
    and email = coalesce(auth.jwt() ->> 'email', '')
    and account_type in ('customer', 'seller')
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id and account_type in ('customer', 'seller'));

drop policy if exists "seller_profiles_select_own" on public.seller_profiles;
create policy "seller_profiles_select_own"
  on public.seller_profiles for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "seller_profiles_insert_own" on public.seller_profiles;
create policy "seller_profiles_insert_own"
  on public.seller_profiles for insert
  to authenticated
  with check (auth.uid() = user_id and verification_status = 'pending');

drop policy if exists "seller_profiles_update_own" on public.seller_profiles;
create policy "seller_profiles_update_own"
  on public.seller_profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- No policies are created for anon, so unauthenticated visitors cannot read
-- or write either table. Future staff access uses service_role or an explicitly
-- reviewed policy once the private admin area is built.

-- Column-level privileges stop users editing fields that belong to the platform.
revoke all on table public.profiles from anon;
revoke all on table public.seller_profiles from anon;

revoke all on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
grant insert (id, full_name, email, phone, account_type)
  on table public.profiles to authenticated;
grant update (full_name, phone) on table public.profiles to authenticated;

revoke all on table public.seller_profiles from authenticated;
grant select on table public.seller_profiles to authenticated;
grant insert (
  user_id, seller_type, store_name, contact_phone, city, area,
  description, business_address
) on table public.seller_profiles to authenticated;
grant update (
  seller_type, store_name, contact_phone, city, area,
  description, business_address
) on table public.seller_profiles to authenticated;

grant all on table public.profiles to service_role;
grant all on table public.seller_profiles to service_role;
