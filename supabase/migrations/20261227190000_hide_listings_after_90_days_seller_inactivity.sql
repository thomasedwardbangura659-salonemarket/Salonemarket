-- CITYMarket: hide a seller's products from buyers after 90 days without signing in.
-- Listings, photos, seller accounts, buyer accounts and orders are retained.
-- A seller's next sign-in restores public visibility automatically, subject to
-- the existing verification, moderation, category and location rules.
-- Product listings do not expire by age and sellers may still remove their own.

create or replace function public.listing_is_public(p_listing_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.listings l
    join public.categories c on c.id = l.category_id
    left join public.categories sc on sc.id = l.subcategory_id
    join public.districts d on d.id = l.district_id
    left join public.localities loc on loc.id = l.locality_id
    join public.seller_profiles sp on sp.user_id = l.seller_id
    join auth.users u on u.id = l.seller_id
    where l.id = p_listing_id
      and l.status = 'published'
      and c.is_active
      and c.parent_id is null
      and (
        l.subcategory_id is null
        or (
          sc.id is not null
          and sc.is_active
          and sc.parent_id = l.category_id
        )
      )
      and d.is_active
      and (
        l.locality_id is null
        or (
          loc.id is not null
          and loc.is_active
          and loc.district_id = l.district_id
        )
      )
      and sp.onboarding_status = 'approved'
      and not public.account_is_suspended(l.seller_id)
      and coalesce(u.last_sign_in_at, u.created_at)
            >= now() - interval '90 days'
  );
$$;

revoke all on function public.listing_is_public(uuid) from public, anon;
grant execute on function public.listing_is_public(uuid)
  to anon, authenticated, service_role;

comment on function public.listing_is_public(uuid) is
  'Central product visibility rule. In addition to existing moderation, verification, category and location checks, hides products from buyers when the seller has not signed in for 90 days. Listings and media remain stored; a later sign-in restores visibility.';
