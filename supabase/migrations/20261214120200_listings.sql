-- Salone Market — seller listings
-- Verified sellers can publish listings with a title, description, price,
-- category/subcategory, condition, location (district + locality) and key
-- details. Listings become publicly readable only when published, their
-- seller is verified, their category/subcategory and location are active, and
-- the category is a top-level category. Existing sample listings in the app
-- remain untouched.

-- Pure validation helper used by the table CHECK constraint so every role
-- (including trusted maintenance roles) gets the same key-detail limits.
create or replace function public.listing_features_valid(p_features text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(p_features), 0) <= 20
    and not exists (
      select 1
      from pg_catalog.unnest(coalesce(p_features, '{}'::text[])) as f(value)
      where f.value is null
        or char_length(btrim(f.value)) = 0
        or char_length(f.value) > 120
    );
$$;

revoke all on function public.listing_features_valid(text[]) from public;
grant execute on function public.listing_features_valid(text[])
  to anon, authenticated, service_role;

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  seller_id uuid not null references auth.users (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  subcategory_id uuid references public.categories (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 140),
  description text not null check (char_length(btrim(description)) between 20 and 4000),
  price numeric(14, 2) not null check (
    price >= 0
    and price <> 'NaN'::numeric
    and price <> 'Infinity'::numeric
  ),
  price_unit text check (price_unit is null or char_length(btrim(price_unit)) <= 30),
  condition text not null default 'New' check (
    condition in ('New', 'Used', 'Refurbished', 'Service', 'Job')
  ),
  district_id uuid not null references public.districts (id) on delete restrict,
  locality_id uuid references public.localities (id) on delete restrict,
  area text check (area is null or char_length(btrim(area)) <= 120),
  features text[] not null default '{}' check (public.listing_features_valid(features)),
  status text not null default 'published' check (
    status in ('published', 'unpublished', 'removed')
  ),
  seller_name text not null default '',
  seller_type text not null default 'individual' check (
    seller_type in ('individual', 'business')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists listings_seller_idx
  on public.listings (seller_id);
create index if not exists listings_category_idx
  on public.listings (category_id, subcategory_id);
create index if not exists listings_location_idx
  on public.listings (district_id, locality_id);
create index if not exists listings_status_idx
  on public.listings (status, created_at desc);

comment on table public.listings is
  'Marketplace listings posted by verified sellers. seller_name/seller_type are snapshots maintained by triggers.';

drop trigger if exists listings_set_updated_at on public.listings;
create trigger listings_set_updated_at
  before update on public.listings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Write guard and seller snapshot
-- ---------------------------------------------------------------------------

create or replace function public.guard_listing_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller public.seller_profiles%rowtype;
begin
  -- The only trusted nested update is the seller snapshot synchronisation,
  -- and it may change only seller_name/seller_type. Any other nested change
  -- is rejected instead of skipping the checks below.
  if pg_trigger_depth() > 1 then
    if tg_op = 'UPDATE'
       and (new.id, new.slug, new.seller_id, new.category_id, new.subcategory_id,
            new.title, new.description, new.price, new.price_unit, new.condition,
            new.district_id, new.locality_id, new.area, new.features, new.status,
            new.created_at)
           is not distinct from
           (old.id, old.slug, old.seller_id, old.category_id, old.subcategory_id,
            old.title, old.description, old.price, old.price_unit, old.condition,
            old.district_id, old.locality_id, old.area, old.features, old.status,
            old.created_at)
    then
      return new;
    end if;

    raise exception 'Nested listing updates may only refresh seller details.'
      using errcode = '42501';
  end if;

  -- Anonymous callers never bypass the seller checks.
  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  -- service_role and database owners bypass the seller checks.
  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  -- Founders may moderate listings from the SQL console.
  if public.is_founder() then
    return new;
  end if;

  if auth.uid() is null or new.seller_id is distinct from auth.uid() then
    raise exception 'Listings can only be created for your own seller account.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.seller_id is distinct from new.seller_id then
    raise exception 'A listing cannot be transferred to another seller.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  select * into v_seller
  from public.seller_profiles
  where user_id = new.seller_id;

  if not found then
    raise exception 'Create a seller profile before posting listings.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and v_seller.verification_status <> 'verified' then
    raise exception 'Only verified sellers can publish listings.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and new.status = 'published'
     and v_seller.verification_status <> 'verified' then
    raise exception 'Only verified sellers can publish listings.'
      using errcode = '42501';
  end if;

  if new.status = 'removed' then
    raise exception 'Listings can only be removed by marketplace staff.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.categories c
    where c.id = new.category_id
      and c.parent_id is null
      and c.is_active
  ) then
    raise exception 'Choose an active top-level category.'
      using errcode = '23514';
  end if;

  if new.subcategory_id is not null and not exists (
    select 1 from public.categories sc
    where sc.id = new.subcategory_id
      and sc.parent_id = new.category_id
      and sc.is_active
  ) then
    raise exception 'The selected subcategory must belong to the selected category.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.districts d
    where d.id = new.district_id and d.is_active
  ) then
    raise exception 'Choose an active district.' using errcode = '23514';
  end if;

  if new.locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = new.locality_id and l.district_id = new.district_id
  ) then
    raise exception 'The selected town or community does not belong to the selected district.'
      using errcode = '23514';
  end if;

  if new.locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = new.locality_id and l.is_active
  ) then
    raise exception 'Choose an active town or community.' using errcode = '23514';
  end if;

  if coalesce(array_length(new.features, 1), 0) > 20 then
    raise exception 'Add no more than 20 key details.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(new.features) as f(value)
    where f.value is null
      or char_length(btrim(f.value)) = 0
      or char_length(f.value) > 120
  ) then
    raise exception 'Keep each key detail between 1 and 120 characters.'
      using errcode = '22023';
  end if;

  -- Snapshot seller identity for public listing cards; sellers cannot forge it.
  new.seller_name := v_seller.store_name;
  new.seller_type := v_seller.seller_type;

  return new;
end;
$$;

revoke execute on function public.guard_listing_write() from public, anon, authenticated;

drop trigger if exists listings_guard_write on public.listings;
create trigger listings_guard_write
  before insert or update on public.listings
  for each row execute function public.guard_listing_write();

create or replace function public.sync_listing_seller_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.listings
  set seller_name = new.store_name,
      seller_type = new.seller_type
  where seller_id = new.user_id;

  return new;
end;
$$;

revoke execute on function public.sync_listing_seller_snapshot() from public, anon, authenticated;

drop trigger if exists seller_profiles_sync_listings on public.seller_profiles;
create trigger seller_profiles_sync_listings
  after update of store_name, seller_type on public.seller_profiles
  for each row execute function public.sync_listing_seller_snapshot();

-- Central public visibility rule: published listing, verified seller,
-- active top-level category and matching active subcategory (if any), active
-- district and matching active locality (if any). SECURITY DEFINER avoids
-- recursive RLS evaluation on the referenced tables.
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
      and sp.verification_status = 'verified'
  );
$$;

revoke all on function public.listing_is_public(uuid) from public, anon;
grant execute on function public.listing_is_public(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row level security and least-privilege grants
-- ---------------------------------------------------------------------------

alter table public.listings enable row level security;

revoke all on table public.listings from anon, authenticated;
grant select on table public.listings to anon, authenticated;
grant insert (
  slug, seller_id, category_id, subcategory_id, title, description, price,
  price_unit, condition, district_id, locality_id, area, features, status
) on table public.listings to authenticated;
grant update (
  category_id, subcategory_id, title, description, price, price_unit,
  condition, district_id, locality_id, area, features, status
) on table public.listings to authenticated;
grant all on table public.listings to service_role;

drop policy if exists "listings_select_public" on public.listings;
create policy "listings_select_public"
  on public.listings for select
  to anon, authenticated
  using (public.listing_is_public(id));

drop policy if exists "listings_select_own" on public.listings;
create policy "listings_select_own"
  on public.listings for select
  to authenticated
  using (auth.uid() = seller_id);

drop policy if exists "listings_select_founder" on public.listings;
create policy "listings_select_founder"
  on public.listings for select
  to authenticated
  using (public.is_founder());

drop policy if exists "listings_insert_own" on public.listings;
create policy "listings_insert_own"
  on public.listings for insert
  to authenticated
  with check (
    auth.uid() = seller_id
    and status = 'published'
    and exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.verification_status = 'verified'
    )
  );

drop policy if exists "listings_update_own" on public.listings;
create policy "listings_update_own"
  on public.listings for update
  to authenticated
  using (auth.uid() = seller_id and status <> 'removed')
  with check (
    auth.uid() = seller_id
    and status in ('published', 'unpublished')
  );
