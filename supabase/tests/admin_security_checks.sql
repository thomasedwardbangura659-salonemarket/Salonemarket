-- Salone Market — read-only founder admin security verification
-- Run in the Supabase SQL editor after applying
-- supabase/migrations/20261108120400_founder_admin.sql.

-- 1. founder read policies exist alongside the original own-row policies.
select tablename, policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'seller_profiles')
order by tablename, policyname;

-- 2. staff_roles stays locked: RLS on, no policies, no anon/authenticated grants.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename = 'staff_roles';

select tablename, policyname
from pg_policies
where schemaname = 'public'
  and tablename = 'staff_roles';

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'staff_roles'
  and grantee in ('anon', 'authenticated', 'service_role')
order by grantee, privilege_type;

-- 3. Founder/admin functions are SECURITY DEFINER with a fixed empty search_path.
select p.proname,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_founder',
    'current_staff_roles',
    'admin_review_seller',
    'admin_list_staff',
    'admin_grant_staff_role',
    'admin_revoke_staff_role',
    'guard_seller_verification'
  )
order by p.proname;

-- 4. Only authenticated and service_role may execute the founder/admin RPCs.
select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in (
    'is_founder',
    'current_staff_roles',
    'admin_review_seller',
    'admin_list_staff',
    'admin_grant_staff_role',
    'admin_revoke_staff_role',
    'guard_seller_verification'
  )
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by routine_name, grantee;

-- 5. Informational: who currently holds which staff role. No founder should
-- exist until the project owner grants it manually.
select sr.role, count(*) as members
from public.staff_roles sr
group by sr.role
order by sr.role;

-- 6. Informational: seller applications by verification state.
select verification_status, count(*) as applications
from public.seller_profiles
group by verification_status
order by verification_status;

-- Expected:
-- * profiles and seller_profiles each have their original own-row policies plus
--   one *_select_founder policy using public.is_founder().
-- * staff_roles: rowsecurity = true, no policies, no anon/authenticated grants.
-- * is_founder, current_staff_roles and every admin_* function have
--   security_definer = true and search_path="" in function_settings.
-- * guard_seller_verification stays invoker-owned and is not executable by
--   authenticated (sellers still cannot approve themselves).
-- * PUBLIC and anon have no EXECUTE on any admin function.
-- * staff role counts are empty until the owner grants access manually.
