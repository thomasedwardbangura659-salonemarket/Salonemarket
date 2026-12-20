-- CITYMarket — WhatsApp direct ordering contact lookup and policy acceptance
--
-- 1. Policy acceptance records
--    * policy_acceptances: one row per registered user and accepted policy
--      version pair (Terms & Conditions version + Privacy Policy version),
--      with the policy revision, timestamp and acceptance status.
--    * policy_visitor_acceptances: first-use acceptance for visitors who are
--      not signed in. Only a SHA-256 hash of a random visitor token is stored.
--    * Rows are written only through SECURITY DEFINER functions that derive
--      the user from auth.uid() or generate the visitor token server-side, so
--      clients cannot forge acceptance records or edit another user's record.
--    * Both tables have RLS enabled and no direct write grants.
--
-- 2. listing_whatsapp_contact(uuid)
--    Returns the public store name and contact (WhatsApp) number for the
--    approved seller of a publicly visible listing, and nothing for any other
--    listing. Private seller profile fields and verification photos are never
--    returned. The table itself stays private (own-row RLS only).
--
-- This migration is additive: existing accounts, seller profiles, listings,
-- orders, advertisements, favourites and transport data are left untouched.
--
-- Rollback notes:
--   * drop function public.listing_whatsapp_contact(uuid);
--   * drop function public.visitor_policy_acceptance_status(text);
--   * drop function public.accept_policies_as_visitor(text, text);
--   * drop function public.accept_current_policies(text, text);
--   * drop table public.policy_visitor_acceptances;
--   * drop table public.policy_acceptances;
--   * drop function public.policy_versions();

-- ---------------------------------------------------------------------------
-- 1. Current policy versions
-- ---------------------------------------------------------------------------
-- Keep these values in sync with src/lib/policies.ts. Materially updated
-- policies get a new version/revision here, which forces every user and
-- visitor to accept the updated documents again.

create or replace function public.policy_versions()
returns table (
  terms_version text,
  privacy_version text,
  policy_revision text
)
language sql
immutable
set search_path = ''
as $$
  select
    '1.0'::text as terms_version,
    '1.0'::text as privacy_version,
    '2026-12-18'::text as policy_revision;
$$;

comment on function public.policy_versions() is
  'Current Terms and Conditions version, Privacy Policy version and policy revision date used by the acceptance gate.';

revoke all on function public.policy_versions() from public;
grant execute on function public.policy_versions()
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Registered-user policy acceptances
-- ---------------------------------------------------------------------------

create table if not exists public.policy_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  terms_version text not null,
  privacy_version text not null,
  policy_revision text not null,
  acceptance_status text not null default 'accepted',
  accepted_at timestamptz not null default now(),
  constraint policy_acceptances_versions_key
    unique (user_id, terms_version, privacy_version),
  constraint policy_acceptances_status_check
    check (acceptance_status in ('accepted', 'withdrawn')),
  constraint policy_acceptances_terms_version_check
    check (char_length(btrim(terms_version)) between 1 and 20),
  constraint policy_acceptances_privacy_version_check
    check (char_length(btrim(privacy_version)) between 1 and 20),
  constraint policy_acceptances_revision_check
    check (char_length(btrim(policy_revision)) between 1 and 40)
);

comment on table public.policy_acceptances is
  'Terms and Conditions / Privacy Policy acceptance records for registered users. Read own rows only; writes happen only through accept_current_policies().';

create index if not exists policy_acceptances_user_accepted_idx
  on public.policy_acceptances (user_id, accepted_at desc);

alter table public.policy_acceptances enable row level security;

revoke all on table public.policy_acceptances from anon, authenticated;
grant select on table public.policy_acceptances to authenticated;
grant all on table public.policy_acceptances to service_role;

drop policy if exists "policy_acceptances_select_own" on public.policy_acceptances;
create policy "policy_acceptances_select_own"
  on public.policy_acceptances for select
  to authenticated
  using (user_id = auth.uid());

create or replace function public.accept_current_policies(
  p_terms_version text,
  p_privacy_version text
)
returns table (
  terms_version text,
  privacy_version text,
  policy_revision text,
  acceptance_status text,
  accepted_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_terms text := btrim(coalesce(p_terms_version, ''));
  v_privacy text := btrim(coalesce(p_privacy_version, ''));
  v_current_terms text;
  v_current_privacy text;
  v_current_revision text;
  v_row public.policy_acceptances%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to accept the Terms and Conditions and Privacy Policy.'
      using errcode = '42501';
  end if;

  select pv.terms_version, pv.privacy_version, pv.policy_revision
    into v_current_terms, v_current_privacy, v_current_revision
  from public.policy_versions() pv;

  if v_terms <> v_current_terms or v_privacy <> v_current_privacy then
    raise exception 'These policies have been updated. Please review the latest Terms and Conditions and Privacy Policy.'
      using errcode = '22023';
  end if;

  insert into public.policy_acceptances (
    user_id, terms_version, privacy_version, policy_revision,
    acceptance_status, accepted_at
  )
  values (
    v_uid, v_current_terms, v_current_privacy, v_current_revision,
    'accepted', now()
  )
  on conflict (user_id, terms_version, privacy_version) do nothing;

  select pa.*
    into v_row
  from public.policy_acceptances pa
  where pa.user_id = v_uid
    and pa.terms_version = v_current_terms
    and pa.privacy_version = v_current_privacy;

  return query
    select v_row.terms_version, v_row.privacy_version, v_row.policy_revision,
           v_row.acceptance_status, v_row.accepted_at;
end;
$$;

comment on function public.accept_current_policies(text, text) is
  'Records the signed-in user''s acceptance of the current Terms and Conditions and Privacy Policy. Rejects stale versions and is idempotent for the current version pair.';

revoke all on function public.accept_current_policies(text, text)
  from public, anon;
grant execute on function public.accept_current_policies(text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Visitor first-use policy acceptances
-- ---------------------------------------------------------------------------
-- Visitors are not signed in, so acceptance is stored against a random token
-- held in an HttpOnly cookie. The database only keeps the SHA-256 hash of the
-- token; there is no direct table access for anon or authenticated roles.

create table if not exists public.policy_visitor_acceptances (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,
  terms_version text not null,
  privacy_version text not null,
  policy_revision text not null,
  acceptance_status text not null default 'accepted',
  accepted_at timestamptz not null default now(),
  constraint policy_visitor_acceptances_token_key unique (token_hash),
  constraint policy_visitor_acceptances_token_hash_check
    check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint policy_visitor_acceptances_status_check
    check (acceptance_status in ('accepted', 'withdrawn')),
  constraint policy_visitor_acceptances_terms_version_check
    check (char_length(btrim(terms_version)) between 1 and 20),
  constraint policy_visitor_acceptances_privacy_version_check
    check (char_length(btrim(privacy_version)) between 1 and 20),
  constraint policy_visitor_acceptances_revision_check
    check (char_length(btrim(policy_revision)) between 1 and 40)
);

comment on table public.policy_visitor_acceptances is
  'Terms and Conditions / Privacy Policy acceptance records for visitors who are not signed in. Stores only a SHA-256 hash of the random visitor token; no direct client access.';

alter table public.policy_visitor_acceptances enable row level security;

revoke all on table public.policy_visitor_acceptances from anon, authenticated;
grant all on table public.policy_visitor_acceptances to service_role;

create or replace function public.accept_policies_as_visitor(
  p_terms_version text,
  p_privacy_version text
)
returns table (
  visitor_token text,
  terms_version text,
  privacy_version text,
  policy_revision text,
  accepted_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_terms text := btrim(coalesce(p_terms_version, ''));
  v_privacy text := btrim(coalesce(p_privacy_version, ''));
  v_current_terms text;
  v_current_privacy text;
  v_current_revision text;
  v_token text;
  v_row public.policy_visitor_acceptances%rowtype;
begin
  select pv.terms_version, pv.privacy_version, pv.policy_revision
    into v_current_terms, v_current_privacy, v_current_revision
  from public.policy_versions() pv;

  if v_terms <> v_current_terms or v_privacy <> v_current_privacy then
    raise exception 'These policies have been updated. Please review the latest Terms and Conditions and Privacy Policy.'
      using errcode = '22023';
  end if;

  -- 244 bits of randomness from two UUIDv4 values; only the hash is stored.
  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.policy_visitor_acceptances (
    token_hash, terms_version, privacy_version, policy_revision,
    acceptance_status, accepted_at
  )
  values (
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    v_current_terms, v_current_privacy, v_current_revision,
    'accepted', now()
  )
  returning * into v_row;

  return query
    select v_token, v_row.terms_version, v_row.privacy_version,
           v_row.policy_revision, v_row.accepted_at;
end;
$$;

comment on function public.accept_policies_as_visitor(text, text) is
  'Records a visitor''s first-use acceptance of the current policies and returns a one-time random token for an HttpOnly cookie. Only the token hash is stored.';

revoke all on function public.accept_policies_as_visitor(text, text)
  from public;
grant execute on function public.accept_policies_as_visitor(text, text)
  to anon, authenticated, service_role;

create or replace function public.visitor_policy_acceptance_status(
  p_token text
)
returns table (
  valid boolean,
  terms_version text,
  privacy_version text,
  policy_revision text,
  accepted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_current_terms text;
  v_current_privacy text;
  v_terms text;
  v_privacy text;
  v_revision text;
  v_accepted_at timestamptz;
begin
  select pv.terms_version, pv.privacy_version
    into v_current_terms, v_current_privacy
  from public.policy_versions() pv;

  if v_token = '' or char_length(v_token) > 200 then
    return query
      select false, null::text, null::text, null::text, null::timestamptz;
    return;
  end if;

  select pva.terms_version, pva.privacy_version, pva.policy_revision,
         pva.accepted_at
    into v_terms, v_privacy, v_revision, v_accepted_at
  from public.policy_visitor_acceptances pva
  where pva.token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
    and pva.acceptance_status = 'accepted'
    and pva.terms_version = v_current_terms
    and pva.privacy_version = v_current_privacy
  limit 1;

  if not found then
    return query
      select false, null::text, null::text, null::text, null::timestamptz;
    return;
  end if;

  return query
    select true, v_terms, v_privacy, v_revision, v_accepted_at;
end;
$$;

comment on function public.visitor_policy_acceptance_status(text) is
  'Reports whether a visitor token matches a stored acceptance of the current policy versions. Never returns the stored hash.';

revoke all on function public.visitor_policy_acceptance_status(text)
  from public;
grant execute on function public.visitor_policy_acceptance_status(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Public seller WhatsApp contact for a public listing
-- ---------------------------------------------------------------------------
-- Checkout is only available to signed-in buyers, so this is granted to
-- authenticated only. It returns just the store name and contact phone of the
-- approved seller of a publicly visible listing.

create or replace function public.listing_whatsapp_contact(p_listing_id uuid)
returns table (
  listing_id uuid,
  seller_id uuid,
  store_name text,
  contact_phone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id as listing_id,
    l.seller_id,
    sp.store_name,
    sp.contact_phone
  from public.listings l
  join public.seller_profiles sp on sp.user_id = l.seller_id
  where l.id = p_listing_id
    and p_listing_id is not null
    and public.listing_is_public(l.id)
  limit 1;
$$;

comment on function public.listing_whatsapp_contact(uuid) is
  'Returns the store name and contact phone of the approved seller of a publicly visible listing. Returns no rows for unpublished, removed or otherwise non-public listings, and never returns private verification data.';

revoke all on function public.listing_whatsapp_contact(uuid)
  from public, anon;
grant execute on function public.listing_whatsapp_contact(uuid)
  to authenticated, service_role;
