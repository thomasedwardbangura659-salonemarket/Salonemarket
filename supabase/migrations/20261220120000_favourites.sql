-- CITYMarket — buyer favourites (saved products)
--
-- Signed-in buyers can save publicly visible product listings to their own
-- private favourites list:
--   * favourites are private to their owner (no public read policy),
--   * a listing can only be saved while it is publicly visible
--     (published, approved seller, active category and location),
--   * suspended accounts cannot add new favourites,
--   * rows disappear automatically when the account or listing is deleted.
--
-- This migration is additive: existing listings, orders, advertisements,
-- accounts and storage buckets are left untouched.

-- ---------------------------------------------------------------------------
-- 1. Favourites table
-- ---------------------------------------------------------------------------

create table if not exists public.favourites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint favourites_user_listing_key unique (user_id, listing_id)
);

comment on table public.favourites is
  'Private saved products (favourites) for signed-in buyers. One row per buyer and listing.';

create index if not exists favourites_user_created_idx
  on public.favourites (user_id, created_at desc);
create index if not exists favourites_listing_idx
  on public.favourites (listing_id);

-- ---------------------------------------------------------------------------
-- 2. Row level security and least-privilege grants
-- ---------------------------------------------------------------------------

alter table public.favourites enable row level security;

revoke all on table public.favourites from anon, authenticated;
grant select, delete on table public.favourites to authenticated;
grant insert (user_id, listing_id) on table public.favourites to authenticated;
grant all on table public.favourites to service_role;

drop policy if exists "favourites_select_own" on public.favourites;
create policy "favourites_select_own"
  on public.favourites for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "favourites_insert_own" on public.favourites;
create policy "favourites_insert_own"
  on public.favourites for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and not public.account_is_suspended(auth.uid())
    and public.listing_is_public(listing_id)
  );

drop policy if exists "favourites_delete_own" on public.favourites;
create policy "favourites_delete_own"
  on public.favourites for delete
  to authenticated
  using (user_id = auth.uid());
