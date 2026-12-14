-- Salone Market — Founder Admin Dashboard
-- Founder access is granted only by a database owner inserting a row into
-- public.staff_roles with role = 'founder'. The application never grants the
-- founder role, and staff_roles stays closed to anon/authenticated.
--
-- All privileged actions run through SECURITY DEFINER functions that re-check
-- founder membership inside PostgreSQL, so browser-only checks are never
-- trusted. No service_role key is required or exposed by the application.

-- ---------------------------------------------------------------------------
-- 1. Founder checks
-- ---------------------------------------------------------------------------

create or replace function public.is_founder()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_roles
    where user_id = auth.uid()
      and role = 'founder'
  );
$$;

comment on function public.is_founder() is
  'True when the signed-in user has the founder staff role. Never granted by application code.';

create or replace function public.current_staff_roles()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(role order by role), '{}'::text[])
  from public.staff_roles
  where user_id = auth.uid();
$$;

comment on function public.current_staff_roles() is
  'Roles held by the signed-in user. Returns an empty array for ordinary accounts.';

revoke all on function public.is_founder() from public, anon;
revoke all on function public.current_staff_roles() from public, anon;
grant execute on function public.is_founder() to authenticated, service_role;
grant execute on function public.current_staff_roles() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Founder read access to marketplace accounts
-- ---------------------------------------------------------------------------

-- Additive policies: ordinary users keep their own-row access. Non-founders
-- are still limited to their own rows because is_founder() returns false.
drop policy if exists "profiles_select_founder" on public.profiles;
create policy "profiles_select_founder"
  on public.profiles for select
  to authenticated
  using (public.is_founder());

drop policy if exists "seller_profiles_select_founder" on public.seller_profiles;
create policy "seller_profiles_select_founder"
  on public.seller_profiles for select
  to authenticated
  using (public.is_founder());

-- ---------------------------------------------------------------------------
-- 3. Founder seller review
-- ---------------------------------------------------------------------------

-- Replace the seller guard with the same rules plus a founder-only bypass.
-- Sellers still cannot change their own verification status, and rejected
-- sellers are still re-queued when they edit their details.
create or replace function public.guard_seller_verification()
returns trigger
language plpgsql
as $$
begin
  -- service_role (database administration), anon and database owners bypass.
  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  -- Founders may approve, reject or suspend sellers through the audited RPC
  -- below. Ordinary sellers never reach this branch.
  if public.is_founder() then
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

revoke execute on function public.guard_seller_verification() from public, anon, authenticated;

create or replace function public.admin_review_seller(
  p_seller_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if p_decision is null
     or p_decision not in ('verified', 'rejected', 'suspended') then
    raise exception 'Invalid seller decision.' using errcode = '22023';
  end if;

  update public.seller_profiles
  set verification_status = p_decision,
      verified_at = case when p_decision = 'verified' then now() else null end
  where id = p_seller_id;

  if not found then
    raise exception 'Seller application not found.' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_review_seller(uuid, text) is
  'Founder-only seller verification decision. Re-checks public.is_founder().';

-- ---------------------------------------------------------------------------
-- 4. Staff role management (non-founder roles only)
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_staff()
returns table (
  staff_user_id uuid,
  staff_email text,
  staff_full_name text,
  staff_roles text[],
  first_granted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  return query
  select
    sr.user_id,
    coalesce(p.email, ''),
    coalesce(p.full_name, ''),
    array_agg(sr.role order by sr.role)::text[],
    min(sr.created_at)
  from public.staff_roles sr
  left join public.profiles p on p.id = sr.user_id
  group by sr.user_id, p.email, p.full_name
  order by min(sr.created_at) asc;
end;
$$;

create or replace function public.admin_grant_staff_role(
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  -- The founder role is never grantable through the application.
  if p_role is null or p_role not in ('admin', 'staff', 'support') then
    raise exception 'Only admin, staff or support roles can be granted here.'
      using errcode = '22023';
  end if;

  if p_user_id is null
     or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  insert into public.staff_roles (user_id, role, created_by)
  values (p_user_id, p_role, auth.uid())
  on conflict (user_id, role) do nothing;
end;
$$;

create or replace function public.admin_revoke_staff_role(
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  -- The founder role is managed only by database owners.
  if p_role is null or p_role not in ('admin', 'staff', 'support') then
    raise exception 'Only admin, staff or support roles can be revoked here.'
      using errcode = '22023';
  end if;

  delete from public.staff_roles
  where user_id = p_user_id
    and role = p_role;

  if not found then
    raise exception 'Staff role not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_review_seller(uuid, text) from public, anon;
revoke all on function public.admin_list_staff() from public, anon;
revoke all on function public.admin_grant_staff_role(uuid, text) from public, anon;
revoke all on function public.admin_revoke_staff_role(uuid, text) from public, anon;

grant execute on function public.admin_review_seller(uuid, text) to authenticated, service_role;
grant execute on function public.admin_list_staff() to authenticated, service_role;
grant execute on function public.admin_grant_staff_role(uuid, text) to authenticated, service_role;
grant execute on function public.admin_revoke_staff_role(uuid, text) to authenticated, service_role;

comment on table public.staff_roles is
  'Marketplace staff roles. No anon/authenticated table grants. Founder actions use the admin_* SECURITY DEFINER RPCs; the founder role itself is granted only by a database owner.';
