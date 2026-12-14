-- Salone Market Stage C — staff/administration foundation
-- Deliberately has RLS enabled with no policies: only service_role can read or
-- write roles. Founder/staff accounts therefore cannot be created or escalated
-- from the public application. The private admin system will be added later.

create table if not exists public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('founder', 'admin', 'staff', 'support')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  unique (user_id, role)
);

comment on table public.staff_roles is
  'Marketplace staff roles. Managed only with service_role by the founder. No public policies exist.';

create index if not exists staff_roles_user_idx on public.staff_roles (user_id);

alter table public.staff_roles enable row level security;

revoke all on table public.staff_roles from anon;
revoke all on table public.staff_roles from authenticated;
grant all on table public.staff_roles to service_role;
