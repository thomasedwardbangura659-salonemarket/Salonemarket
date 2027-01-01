-- CITYMarket Prompt 1: safe account-closure requests.
-- This records a request for founder review; it never deletes or suspends an account.
-- Historical orders, disputes, ledger entries and audit records remain untouched.

create table if not exists public.account_closure_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  reason text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  review_note text,
  constraint account_closure_reason_length
    check (reason is null or char_length(btrim(reason)) <= 1000),
  constraint account_closure_review_consistency
    check (
      (status = 'pending' and reviewed_at is null and reviewed_by is null)
      or status <> 'pending'
    )
);

comment on table public.account_closure_requests is
  'User requests for account closure. Requests require founder review; this table does not delete accounts or historical records.';

create unique index if not exists account_closure_one_pending_per_user
  on public.account_closure_requests (user_id)
  where status = 'pending';

create index if not exists account_closure_requests_requested_at_idx
  on public.account_closure_requests (requested_at desc);

alter table public.account_closure_requests enable row level security;

revoke all on table public.account_closure_requests from anon, authenticated;
grant select, insert on table public.account_closure_requests to authenticated;
grant select, insert, update on table public.account_closure_requests to service_role;

drop policy if exists account_closure_select_own_or_founder
  on public.account_closure_requests;
create policy account_closure_select_own_or_founder
  on public.account_closure_requests
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_founder());

drop policy if exists account_closure_insert_own_pending
  on public.account_closure_requests;
create policy account_closure_insert_own_pending
  on public.account_closure_requests
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and reviewed_at is null
    and reviewed_by is null
  );

-- No authenticated UPDATE or DELETE grant/policy: users cannot approve,
-- reject, cancel, rewrite, or erase a closure request. Founder processing
-- will be implemented through a separately reviewed admin workflow.
