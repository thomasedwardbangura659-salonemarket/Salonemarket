-- Salone Market Stage C — read-only security verification
-- Run in the Supabase SQL editor after applying the migrations.

select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('profiles', 'seller_profiles', 'staff_roles')
order by tablename;

select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'seller_profiles', 'staff_roles')
order by tablename, policyname;

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'seller_profiles', 'staff_roles')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

select grantee, table_name, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and table_name in ('profiles', 'seller_profiles')
  and grantee in ('anon', 'authenticated')
order by table_name, grantee, privilege_type, column_name;

select event_object_table, trigger_name, event_manipulation, action_timing
from information_schema.triggers
where trigger_schema in ('public', 'auth')
  and trigger_name in (
    'profiles_set_updated_at',
    'seller_profiles_set_updated_at',
    'on_seller_profile_saved',
    'seller_profiles_guard_verification',
    'on_auth_user_created',
    'on_auth_user_email_updated'
  )
order by event_object_table, trigger_name;

-- SECURITY DEFINER functions must have a fixed search path, and trigger
-- functions must not be executable directly by public roles.
select p.proname,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'handle_new_user',
    'sync_profile_email',
    'set_updated_at',
    'handle_seller_profile_saved',
    'guard_seller_verification'
  )
order by p.proname;

select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in (
    'handle_new_user',
    'sync_profile_email',
    'set_updated_at',
    'handle_seller_profile_saved',
    'guard_seller_verification'
  )
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by routine_name, grantee, privilege_type;

-- Expected:
-- * rowsecurity = true on all three tables.
-- * staff_roles has no policies and no anon/authenticated grants.
-- * authenticated can update only full_name/phone on profiles.
-- * authenticated can update only seller detail columns, never verification_status.
-- * handle_new_user, sync_profile_email and handle_seller_profile_saved have
--   security_definer = true and a fixed empty search_path in function_settings.
-- * PUBLIC, anon and authenticated have no EXECUTE privilege on trigger functions.
