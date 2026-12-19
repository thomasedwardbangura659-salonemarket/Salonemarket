-- CTMarket — seller onboarding, automatic onboarding approval and centralized
-- product visibility enforcement.
--
-- Additive migration layered on top of:
--   * 20261108120100_seller_profiles.sql
--   * 20261214120200_listings.sql
--   * 20261215120000_listing_photos_and_moderation.sql
--   * 20261216120000_orders_inventory_admin.sql
--
-- Existing seller accounts, listings, photos and orders are preserved. Existing
-- verified sellers are grandfathered as onboarding-approved. Sellers who are
-- still pending/rejected must complete the new onboarding requirements; the
-- database approves them automatically once every mandatory requirement (live
-- photograph, consent, business information) is stored and validated.
--
-- Rollback strategy (manual, never run automatically):
--   1. Restore the previous definitions of guard_seller_verification,
--      handle_new_user, guard_listing_write, listing_is_public,
--      guard_listing_photo_write, seller_set_inventory, admin_review_seller and
--      the listings/listing_photos RLS policies from the migrations above.
--   2. drop the onboarding helper RPCs (seller_save_onboarding_details,
--      seller_complete_onboarding, admin_suspend_seller, admin_reinstate_seller,
--      admin_revoke_seller, publish_eligible_pending_listings,
--      verification_photo_path_valid) and the triggers created here.
--   3. move any listings with status 'pending_onboarding' back to
--      'unpublished' or 'removed' before restoring the old status constraint.
--   4. drop table seller_notifications, the seller-verification-photos storage
--      policies and the onboarding columns added to seller_profiles.

-- ---------------------------------------------------------------------------
-- 1. Relax profile constraints so an onboarding stub can be created at signup
-- ---------------------------------------------------------------------------

alter table public.seller_profiles
  drop constraint if exists seller_profiles_contact_phone_check,
  drop constraint if exists seller_profiles_city_check,
  drop constraint if exists seller_profiles_description_check;

alter table public.seller_profiles
  alter column contact_phone drop not null,
  alter column city drop not null,
  alter column description drop not null;

alter table public.seller_profiles
  add constraint seller_profiles_contact_phone_check
    check (contact_phone is null or char_length(btrim(contact_phone)) between 7 and 30),
  add constraint seller_profiles_city_check
    check (city is null or char_length(btrim(city)) between 2 and 80),
  add constraint seller_profiles_description_check
    check (description is null or char_length(btrim(description)) between 20 and 1200);

-- ---------------------------------------------------------------------------
-- 2. Onboarding columns
-- ---------------------------------------------------------------------------

alter table public.seller_profiles
  add column if not exists legal_name text,
  add column if not exists business_category text,
  add column if not exists profile_photo_path text,
  add column if not exists profile_photo_consent boolean not null default false,
  add column if not exists profile_photo_consent_at timestamptz,
  add column if not exists profile_photo_submitted_at timestamptz,
  add column if not exists onboarding_status text not null default 'incomplete',
  add column if not exists onboarding_submitted_at timestamptz,
  add column if not exists onboarding_approved_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'seller_profiles_onboarding_status_check'
      and conrelid = 'public.seller_profiles'::regclass
  ) then
    alter table public.seller_profiles
      add constraint seller_profiles_onboarding_status_check
      check (onboarding_status in ('incomplete', 'approved', 'suspended', 'revoked'));
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'seller_profiles_legal_name_check'
      and conrelid = 'public.seller_profiles'::regclass
  ) then
    alter table public.seller_profiles
      add constraint seller_profiles_legal_name_check
      check (legal_name is null or char_length(btrim(legal_name)) between 2 and 120);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'seller_profiles_business_category_check'
      and conrelid = 'public.seller_profiles'::regclass
  ) then
    alter table public.seller_profiles
      add constraint seller_profiles_business_category_check
      check (business_category is null or char_length(btrim(business_category)) between 2 and 80);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'seller_profiles_photo_path_check'
      and conrelid = 'public.seller_profiles'::regclass
  ) then
    alter table public.seller_profiles
      add constraint seller_profiles_photo_path_check
      check (
        profile_photo_path is null
        or (
          char_length(profile_photo_path) <= 200
          and profile_photo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
        )
      );
  end if;
end;
$$;

create index if not exists seller_profiles_onboarding_status_idx
  on public.seller_profiles (onboarding_status);

comment on column public.seller_profiles.onboarding_status is
  'Marketplace onboarding state: incomplete, approved (automatic when requirements are submitted), suspended or revoked.';
comment on column public.seller_profiles.profile_photo_path is
  'Private storage path of the live seller photograph in the seller-verification-photos bucket. Never public.';

-- Backfill existing rows. Verified sellers keep public visibility; suspended
-- sellers stay suspended; pending/rejected sellers start incomplete.
update public.seller_profiles sp
set onboarding_status = case sp.verification_status
      when 'verified' then 'approved'
      when 'suspended' then 'suspended'
      else 'incomplete'
    end,
    legal_name = coalesce(
      nullif(btrim(sp.legal_name), ''),
      (select p.full_name from public.profiles p where p.id = sp.user_id)
    ),
    onboarding_submitted_at = coalesce(
      sp.onboarding_submitted_at,
      case when sp.verification_status = 'verified'
        then coalesce(sp.verified_at, sp.created_at) end
    ),
    onboarding_approved_at = coalesce(
      sp.onboarding_approved_at,
      case when sp.verification_status = 'verified'
        then coalesce(sp.verified_at, sp.created_at) end
    )
where sp.verification_status <> 'pending'
  or sp.onboarding_status <> 'incomplete';

-- ---------------------------------------------------------------------------
-- 3. Keep legacy verification_status and onboarding_status in sync
-- ---------------------------------------------------------------------------

create or replace function public.sync_seller_onboarding_status()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status_onboarding constant text[] := array['incomplete', 'approved', 'suspended', 'revoked'];
begin
  if tg_op = 'INSERT' then
    if new.onboarding_status = 'incomplete'
       and new.verification_status is distinct from 'pending' then
      new.onboarding_status := case new.verification_status
        when 'verified' then 'approved'
        when 'suspended' then 'suspended'
        else 'incomplete'
      end;
    end if;

    if new.onboarding_status = 'approved' and new.verification_status <> 'verified' then
      new.verification_status := 'verified';
    elsif new.onboarding_status = 'suspended' and new.verification_status <> 'suspended' then
      new.verification_status := 'suspended';
    elsif new.onboarding_status = 'revoked' and new.verification_status <> 'rejected' then
      new.verification_status := 'rejected';
    elsif new.onboarding_status = 'incomplete' and new.verification_status = 'verified' then
      new.verification_status := 'pending';
    end if;

    if not (new.onboarding_status = any(v_status_onboarding)) then
      new.onboarding_status := 'incomplete';
    end if;

    return new;
  end if;

  if new.onboarding_status is distinct from old.onboarding_status
     and new.verification_status is not distinct from old.verification_status then
    new.verification_status := case new.onboarding_status
      when 'approved' then 'verified'
      when 'suspended' then 'suspended'
      when 'revoked' then 'rejected'
      else 'pending'
    end;
  elsif new.verification_status is distinct from old.verification_status
        and new.onboarding_status is not distinct from old.onboarding_status then
    new.onboarding_status := case new.verification_status
      when 'verified' then 'approved'
      when 'suspended' then 'suspended'
      when 'rejected' then
        case when old.onboarding_status = 'incomplete' then 'incomplete' else 'revoked' end
      else 'incomplete'
    end;
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_seller_onboarding_status()
  from public, anon, authenticated;

drop trigger if exists seller_profiles_sync_onboarding_status on public.seller_profiles;
create trigger seller_profiles_sync_onboarding_status
  before insert or update on public.seller_profiles
  for each row execute function public.sync_seller_onboarding_status();

-- ---------------------------------------------------------------------------
-- 4. Onboarding-aware verification guard
-- ---------------------------------------------------------------------------

create or replace function public.guard_seller_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  if public.is_founder() then
    return new;
  end if;

  -- Trusted onboarding / administration RPCs set this transaction-local flag
  -- while performing a validated state transition.
  if current_setting('app.onboarding_transition', true) = '1' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.verification_status is distinct from 'pending'
       or new.verified_at is not null
       or new.onboarding_status is distinct from 'incomplete'
       or new.profile_photo_path is not null
       or new.profile_photo_consent
       or new.profile_photo_consent_at is not null
       or new.profile_photo_submitted_at is not null
       or new.onboarding_submitted_at is not null
       or new.onboarding_approved_at is not null then
      raise exception 'Seller verification must start as pending and unverified.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.onboarding_status is distinct from old.onboarding_status
     or new.profile_photo_path is distinct from old.profile_photo_path
     or new.profile_photo_consent is distinct from old.profile_photo_consent
     or new.profile_photo_consent_at is distinct from old.profile_photo_consent_at
     or new.profile_photo_submitted_at is distinct from old.profile_photo_submitted_at
     or new.onboarding_submitted_at is distinct from old.onboarding_submitted_at
     or new.onboarding_approved_at is distinct from old.onboarding_approved_at then
    raise exception 'Sellers cannot change their onboarding verification fields.'
      using errcode = '42501';
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.verified_at is distinct from old.verified_at then
    if old.verification_status = 'rejected'
       and old.onboarding_status <> 'revoked'
       and new.verification_status = 'pending'
       and new.verified_at is null then
      return new;
    end if;
    raise exception 'Sellers cannot change their verification status.'
      using errcode = '42501';
  end if;

  if old.verification_status = 'rejected'
     and old.onboarding_status <> 'revoked' then
    new.verification_status := 'pending';
    new.verified_at := null;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Create an onboarding seller profile immediately at seller registration
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', 'customer'));
  provided_name text := left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''), 120);
  provided_phone text := left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone', '')), ''), 30);
  fallback_name text := left(
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Salone Member'),
    120
  );
  v_display_name text;
  v_store_name text;
  v_phone text;
begin
  v_display_name := case
    when provided_name is not null and char_length(provided_name) >= 2 then provided_name
    when char_length(fallback_name) >= 2 then fallback_name
    else 'Salone Member'
  end;

  insert into public.profiles (id, full_name, email, phone, account_type)
  values (
    new.id,
    v_display_name,
    coalesce(new.email, ''),
    provided_phone,
    case when requested_type = 'seller' then 'seller' else 'customer' end
  )
  on conflict (id) do nothing;

  if requested_type = 'seller' then
    v_store_name := left(
      case when char_length(btrim(v_display_name)) >= 2 then v_display_name else 'New seller' end,
      120
    );
    v_phone := case
      when provided_phone is not null
       and char_length(btrim(provided_phone)) between 7 and 30
        then btrim(provided_phone)
      else null
    end;

    insert into public.seller_profiles (
      user_id, seller_type, store_name, legal_name, contact_phone, city,
      description, business_address, onboarding_status, verification_status
    )
    values (
      new.id, 'individual', v_store_name, left(v_display_name, 120), v_phone, null,
      null, null, 'incomplete', 'pending'
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Private verification photograph storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
) values (
  'seller-verification-photos',
  'seller-verification-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "seller_verification_photos_owner_insert" on storage.objects;
create policy "seller_verification_photos_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'seller-verification-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
    and exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.onboarding_status in ('incomplete', 'approved')
    )
  );

drop policy if exists "seller_verification_photos_owner_select" on storage.objects;
create policy "seller_verification_photos_owner_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'seller-verification-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "seller_verification_photos_founder_select" on storage.objects;
create policy "seller_verification_photos_founder_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'seller-verification-photos'
    and public.is_founder()
  );

drop policy if exists "seller_verification_photos_owner_delete" on storage.objects;
create policy "seller_verification_photos_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'seller-verification-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.onboarding_status = 'incomplete'
    )
  );

-- ---------------------------------------------------------------------------
-- 7. Seller notifications (written only by database RPCs)
-- ---------------------------------------------------------------------------

create table if not exists public.seller_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (
    kind in (
      'onboarding_approved',
      'seller_suspended',
      'seller_reinstated',
      'seller_revoked',
      'seller_rejected'
    )
  ),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  body text not null check (char_length(btrim(body)) between 2 and 500),
  created_at timestamptz not null default now()
);

create index if not exists seller_notifications_user_idx
  on public.seller_notifications (user_id, created_at desc);

alter table public.seller_notifications enable row level security;

revoke all on table public.seller_notifications from anon, authenticated;
grant select on table public.seller_notifications to authenticated;
grant all on table public.seller_notifications to service_role;

drop policy if exists "seller_notifications_select_own" on public.seller_notifications;
create policy "seller_notifications_select_own"
  on public.seller_notifications for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "seller_notifications_select_founder" on public.seller_notifications;
create policy "seller_notifications_select_founder"
  on public.seller_notifications for select
  to authenticated
  using (public.is_founder());

-- ---------------------------------------------------------------------------
-- 8. Listings: allow private held listings before onboarding approval
-- ---------------------------------------------------------------------------

alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings
  add constraint listings_status_check
  check (status in ('published', 'unpublished', 'pending_onboarding', 'removed'));

create or replace function public.verification_photo_path_valid(
  p_path text,
  p_user_id uuid
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_path is not null
    and p_user_id is not null
    and p_path ~ ('^' || p_user_id::text || '/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$');
$$;

revoke all on function public.verification_photo_path_valid(text, uuid)
  from public, anon, authenticated;

-- Auto-publish previously created private listings that satisfy the same
-- eligibility rules as public listings: active top-level category, valid
-- active subcategory, active district/locality, valid product fields/features
-- and no moderation restriction. Returns the number of published listings.
create or replace function public.publish_eligible_pending_listings(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_published integer := 0;
begin
  if p_user_id is null then
    return 0;
  end if;

  update public.listings l
  set status = 'published'
  where l.seller_id = p_user_id
    and l.status = 'pending_onboarding'
    and l.moderated_by is null
    and l.moderation_note is null
    and char_length(btrim(l.title)) between 3 and 140
    and char_length(btrim(l.description)) between 20 and 4000
    and l.price >= 0
    and public.listing_features_valid(l.features)
    and exists (
      select 1 from public.categories c
      where c.id = l.category_id
        and c.parent_id is null
        and c.is_active
    )
    and (
      l.subcategory_id is null
      or exists (
        select 1 from public.categories sc
        where sc.id = l.subcategory_id
          and sc.parent_id = l.category_id
          and sc.is_active
      )
    )
    and exists (
      select 1 from public.districts d
      where d.id = l.district_id
        and d.is_active
    )
    and (
      l.locality_id is null
      or exists (
        select 1 from public.localities loc
        where loc.id = l.locality_id
          and loc.is_active
          and loc.district_id = l.district_id
      )
    );

  get diagnostics v_published = row_count;
  return coalesce(v_published, 0);
end;
$$;

revoke execute on function public.publish_eligible_pending_listings(uuid)
  from public, anon, authenticated;

create or replace function public.guard_listing_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller public.seller_profiles%rowtype;
  v_onboarding text;
  v_content_changed boolean;
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'UPDATE'
       and (new.id, new.slug, new.seller_id, new.category_id, new.subcategory_id,
            new.title, new.description, new.price, new.price_unit, new.condition,
            new.district_id, new.locality_id, new.area, new.features, new.status,
            new.created_at, new.moderation_note, new.moderated_by, new.moderated_at)
           is not distinct from
           (old.id, old.slug, old.seller_id, old.category_id, old.subcategory_id,
            old.title, old.description, old.price, old.price_unit, old.condition,
            old.district_id, old.locality_id, old.area, old.features, old.status,
            old.created_at, old.moderation_note, old.moderated_by, old.moderated_at)
    then
      return new;
    end if;

    raise exception 'Nested listing updates may only refresh seller details.'
      using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  if public.is_founder() then
    return new;
  end if;

  if auth.uid() is null or new.seller_id is distinct from auth.uid() then
    raise exception 'Listings can only be created for your own seller account.'
      using errcode = '42501';
  end if;

  if public.account_is_suspended(auth.uid()) then
    raise exception 'Suspended accounts cannot change listings.'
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

  v_onboarding := v_seller.onboarding_status;

  if new.status = 'removed' then
    raise exception 'Listings can only be removed by marketplace staff.'
      using errcode = '42501';
  end if;

  v_content_changed := tg_op = 'UPDATE' and (
    new.category_id is distinct from old.category_id
    or new.subcategory_id is distinct from old.subcategory_id
    or new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.price is distinct from old.price
    or new.price_unit is distinct from old.price_unit
    or new.condition is distinct from old.condition
    or new.district_id is distinct from old.district_id
    or new.locality_id is distinct from old.locality_id
    or new.area is distinct from old.area
    or new.features is distinct from old.features
  );

  if v_onboarding in ('suspended', 'revoked') then
    if tg_op = 'INSERT' then
      raise exception 'Suspended or revoked sellers cannot create listings.'
        using errcode = '42501';
    end if;
    if v_content_changed
       or new.status is distinct from old.status
       or new.status not in ('unpublished', 'pending_onboarding') then
      if not (new.status = 'unpublished' and not v_content_changed) then
        raise exception 'Suspended or revoked sellers can only take listings down.'
          using errcode = '42501';
      end if;
    end if;
    if old.status = 'removed' or new.status = 'removed' then
      raise exception 'Removed listings cannot be changed by sellers.'
        using errcode = '42501';
    end if;
  elsif v_onboarding = 'incomplete' then
    if tg_op = 'INSERT' and new.status <> 'pending_onboarding' then
      raise exception 'Listings stay private until seller onboarding is complete.'
        using errcode = '42501';
    end if;
    if tg_op = 'UPDATE'
       and (new.status is distinct from old.status
            or new.status <> 'pending_onboarding') then
      raise exception 'Listings stay private until seller onboarding is complete.'
        using errcode = '42501';
    end if;
  elsif v_onboarding = 'approved' then
    if tg_op = 'INSERT' and new.status <> 'published' then
      raise exception 'New listings must start published.'
        using errcode = '42501';
    end if;
    if tg_op = 'UPDATE'
       and new.status not in ('published', 'unpublished')
       and old.status <> 'pending_onboarding' then
      raise exception 'Choose a valid listing status.'
        using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.status = 'pending_onboarding' then
      raise exception 'Listings cannot move back to private onboarding.'
        using errcode = '42501';
    end if;
  else
    raise exception 'Seller onboarding status is not valid.'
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

  new.seller_name := v_seller.store_name;
  new.seller_type := v_seller.seller_type;

  return new;
end;
$$;

revoke execute on function public.guard_listing_write() from public, anon, authenticated;

-- Central public visibility rule: the listing is published, its seller has
-- completed onboarding and is not a suspended account, the category is an
-- active top-level category with a valid active subcategory (if any), and the
-- location is an active district with a valid active locality (if any).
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
      and sp.onboarding_status = 'approved'
      and not public.account_is_suspended(l.seller_id)
  );
$$;

revoke all on function public.listing_is_public(uuid) from public, anon;
grant execute on function public.listing_is_public(uuid)
  to anon, authenticated, service_role;

drop policy if exists "listings_insert_own" on public.listings;
create policy "listings_insert_own"
  on public.listings for insert
  to authenticated
  with check (
    auth.uid() = seller_id
    and (
      (
        status = 'pending_onboarding'
        and exists (
          select 1 from public.seller_profiles sp
          where sp.user_id = auth.uid()
            and sp.onboarding_status = 'incomplete'
        )
      )
      or (
        status = 'published'
        and exists (
          select 1 from public.seller_profiles sp
          where sp.user_id = auth.uid()
            and sp.onboarding_status = 'approved'
        )
      )
    )
  );

drop policy if exists "listings_update_own" on public.listings;
create policy "listings_update_own"
  on public.listings for update
  to authenticated
  using (auth.uid() = seller_id and status <> 'removed')
  with check (
    auth.uid() = seller_id
    and status in ('published', 'unpublished', 'pending_onboarding')
  );

-- ---------------------------------------------------------------------------
-- 9. Listing photographs: incomplete sellers manage photos for private listings
-- ---------------------------------------------------------------------------

create or replace function public.guard_listing_photo_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings%rowtype;
  v_count integer;
begin
  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') <> 'authenticated' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if public.is_founder() then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if split_part(new.storage_path, '/', 1) <> auth.uid()::text then
      raise exception 'Photos must be uploaded to your own storage folder.'
        using errcode = '42501';
    end if;

    select * into v_listing
    from public.listings
    where id = new.listing_id;

    if not found then
      raise exception 'Listing not found.' using errcode = '42501';
    end if;

    if v_listing.seller_id is distinct from auth.uid() then
      raise exception 'Photos can only be added to your own listings.'
        using errcode = '42501';
    end if;

    if v_listing.status = 'removed' then
      raise exception 'Removed listings cannot be changed by sellers.'
        using errcode = '42501';
    end if;

    if not exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.onboarding_status in ('incomplete', 'approved')
    ) then
      raise exception 'Sellers with restricted onboarding cannot upload listing photos.'
        using errcode = '42501';
    end if;

    select count(*) into v_count
    from public.listing_photos
    where listing_id = new.listing_id;

    if v_count >= 6 then
      raise exception 'A listing can have at most 6 photos.'
        using errcode = '22023';
    end if;

    if new.sort_order < 0 or new.sort_order > 5 then
      raise exception 'Photo ordering must be between 0 and 5.'
        using errcode = '22023';
    end if;

    return new;
  end if;

  select * into v_listing
  from public.listings
  where id = old.listing_id;

  if not found or v_listing.seller_id is distinct from auth.uid() then
    raise exception 'Photos can only be removed from your own listings.'
      using errcode = '42501';
  end if;

  if v_listing.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_listing_photo_write()
  from public, anon, authenticated;

drop policy if exists "listing_photos_insert_own" on public.listing_photos;
create policy "listing_photos_insert_own"
  on public.listing_photos for insert
  to authenticated
  with check (
    storage_path like (auth.uid()::text || '/%')
    and exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
        and l.status <> 'removed'
    )
    and exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.onboarding_status in ('incomplete', 'approved')
    )
  );

drop policy if exists "listing_photos_owner_insert" on storage.objects;
create policy "listing_photos_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
    and exists (
      select 1 from public.seller_profiles sp
      where sp.user_id = auth.uid()
        and sp.onboarding_status in ('incomplete', 'approved')
    )
  );

-- ---------------------------------------------------------------------------
-- 10. Seller inventory available during onboarding (not suspended/revoked)
-- ---------------------------------------------------------------------------

create or replace function public.seller_set_inventory(
  p_listing_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.listings%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to manage inventory.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot manage inventory.' using errcode = '42501';
  end if;

  if p_listing_id is null then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;

  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then
    raise exception 'Enter a stock quantity between 0 and 100,000.'
      using errcode = '22023';
  end if;

  select * into v_listing
  from public.listings l
  where l.id = p_listing_id;

  if not found or v_listing.seller_id <> v_uid then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;

  if v_listing.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.seller_profiles sp
    where sp.user_id = v_uid
      and sp.onboarding_status in ('incomplete', 'approved')
  ) then
    raise exception 'Suspended or revoked sellers cannot manage inventory.'
      using errcode = '42501';
  end if;

  insert into public.listing_inventory (listing_id, stock_quantity, updated_at)
  values (p_listing_id, p_quantity, now())
  on conflict (listing_id) do update
  set stock_quantity = excluded.stock_quantity,
      updated_at = now();
end;
$$;

comment on function public.seller_set_inventory(uuid, integer) is
  'Seller stock update for a listing they own while onboarding is incomplete or approved.';

revoke all on function public.seller_set_inventory(uuid, integer)
  from public, anon;
grant execute on function public.seller_set_inventory(uuid, integer)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 11. Seller onboarding RPCs
-- ---------------------------------------------------------------------------

create or replace function public.seller_save_onboarding_details(
  p_seller_type text,
  p_store_name text,
  p_legal_name text,
  p_contact_phone text,
  p_district_id uuid,
  p_locality_id uuid,
  p_area text,
  p_business_address text,
  p_business_category text,
  p_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_type text := nullif(btrim(coalesce(p_seller_type, '')), '');
  v_store text := nullif(btrim(coalesce(p_store_name, '')), '');
  v_legal text := nullif(btrim(coalesce(p_legal_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_contact_phone, '')), '');
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
  v_address text := nullif(btrim(coalesce(p_business_address, '')), '');
  v_category text := nullif(btrim(coalesce(p_business_category, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_city text;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sign in to manage your seller profile.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot update seller details.'
      using errcode = '42501';
  end if;

  select sp.onboarding_status into v_status
  from public.seller_profiles sp
  where sp.user_id = v_uid
  for update;

  if v_status in ('suspended', 'revoked') then
    raise exception 'Suspended or revoked seller accounts cannot update details.'
      using errcode = '42501';
  end if;

  if v_type is null or v_type not in ('individual', 'business') then
    raise exception 'Choose whether you are an individual seller or a business.'
      using errcode = '22023';
  end if;

  if v_store is null or char_length(v_store) not between 2 and 120 then
    raise exception 'Enter your store or business name (2 to 120 characters).'
      using errcode = '22023';
  end if;

  if v_legal is null or char_length(v_legal) not between 2 and 120 then
    raise exception 'Enter your full legal name (2 to 120 characters).'
      using errcode = '22023';
  end if;

  if v_phone is null
     or char_length(v_phone) > 30
     or v_phone !~ '^\+?[0-9][0-9[:space:]()-]{6,19}$' then
    raise exception 'Enter a valid contact phone number.'
      using errcode = '22023';
  end if;

  if p_district_id is null or not exists (
    select 1 from public.districts d
    where d.id = p_district_id and d.is_active
  ) then
    raise exception 'Choose the district where you operate.'
      using errcode = '22023';
  end if;

  if p_locality_id is null or not exists (
    select 1 from public.localities l
    where l.id = p_locality_id
      and l.district_id = p_district_id
      and l.is_active
  ) then
    raise exception 'Choose the town, city or community where you operate.'
      using errcode = '22023';
  end if;

  select l.name into v_city
  from public.localities l
  where l.id = p_locality_id;

  if v_area is not null and char_length(v_area) > 80 then
    raise exception 'Keep the area under 80 characters.'
      using errcode = '22023';
  end if;

  if v_address is null or char_length(v_address) not between 5 and 240 then
    raise exception 'Enter your physical business address (5 to 240 characters).'
      using errcode = '22023';
  end if;

  if v_category is null or char_length(v_category) not between 2 and 80 then
    raise exception 'Enter your business category (2 to 80 characters).'
      using errcode = '22023';
  end if;

  if v_description is null or char_length(v_description) not between 20 and 1200 then
    raise exception 'Describe what you sell in 20 to 1,200 characters.'
      using errcode = '22023';
  end if;

  if v_status is null then
    insert into public.seller_profiles (
      user_id, seller_type, store_name, legal_name, contact_phone, city, area,
      description, business_address, district_id, locality_id,
      business_category, onboarding_status, verification_status
    )
    values (
      v_uid, v_type, v_store, v_legal, v_phone, v_city, v_area,
      v_description, v_address, p_district_id, p_locality_id,
      v_category, 'incomplete', 'pending'
    );
  else
    update public.seller_profiles
    set seller_type = v_type,
        store_name = v_store,
        legal_name = v_legal,
        contact_phone = v_phone,
        city = v_city,
        area = v_area,
        description = v_description,
        business_address = v_address,
        district_id = p_district_id,
        locality_id = p_locality_id,
        business_category = v_category
    where user_id = v_uid;
  end if;
end;
$$;

comment on function public.seller_save_onboarding_details(
  text, text, text, text, uuid, uuid, text, text, text, text
) is
  'Saves seller business information for the signed-in seller. Never changes onboarding or verification status.';

revoke all on function public.seller_save_onboarding_details(
  text, text, text, text, uuid, uuid, text, text, text, text
) from public, anon;
grant execute on function public.seller_save_onboarding_details(
  text, text, text, text, uuid, uuid, text, text, text, text
) to authenticated, service_role;

create or replace function public.seller_complete_onboarding(
  p_photo_path text,
  p_consent boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_seller public.seller_profiles%rowtype;
  v_email text;
  v_now timestamptz := now();
  v_published integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in to complete seller onboarding.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot complete seller onboarding.'
      using errcode = '42501';
  end if;

  select * into v_seller
  from public.seller_profiles sp
  where sp.user_id = v_uid
  for update;

  if not found then
    raise exception 'Save your seller business information before completing onboarding.'
      using errcode = 'P0002';
  end if;

  if v_seller.onboarding_status in ('suspended', 'revoked') then
    raise exception 'Suspended or revoked seller accounts cannot complete onboarding.'
      using errcode = '42501';
  end if;

  select p.email into v_email
  from public.profiles p
  where p.id = v_uid;

  if v_seller.legal_name is null
     or char_length(btrim(v_seller.legal_name)) not between 2 and 120
     or v_seller.store_name is null
     or char_length(btrim(v_seller.store_name)) not between 2 and 120
     or v_seller.contact_phone is null
     or v_seller.contact_phone !~ '^\+?[0-9][0-9[:space:]()-]{6,19}$'
     or v_email is null
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'
     or v_seller.district_id is null
     or v_seller.locality_id is null
     or not exists (
       select 1 from public.districts d
       where d.id = v_seller.district_id and d.is_active
     )
     or not exists (
       select 1 from public.localities l
       where l.id = v_seller.locality_id
         and l.district_id = v_seller.district_id
         and l.is_active
     )
     or v_seller.business_address is null
     or char_length(btrim(v_seller.business_address)) not between 5 and 240
     or v_seller.business_category is null
     or char_length(btrim(v_seller.business_category)) not between 2 and 80
     or v_seller.description is null
     or char_length(btrim(v_seller.description)) not between 20 and 1200 then
    raise exception 'Complete all mandatory seller information before submitting onboarding.'
      using errcode = '22023';
  end if;

  if p_consent is not true then
    raise exception 'You must give explicit consent to store your seller photograph.'
      using errcode = '22023';
  end if;

  if not public.verification_photo_path_valid(p_photo_path, v_uid) then
    raise exception 'The seller photograph path is not valid for your account.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'seller-verification-photos'
      and o.name = p_photo_path
  ) then
    raise exception 'The seller photograph was not uploaded successfully. Take the photograph again.'
      using errcode = '22023';
  end if;

  perform set_config('app.onboarding_transition', '1', true);

  update public.seller_profiles
  set profile_photo_path = p_photo_path,
      profile_photo_consent = true,
      profile_photo_consent_at = v_now,
      profile_photo_submitted_at = v_now,
      onboarding_submitted_at = v_now,
      onboarding_status = 'approved',
      verification_status = 'verified',
      verified_at = coalesce(verified_at, v_now),
      onboarding_approved_at = v_now
  where id = v_seller.id;

  perform set_config('app.onboarding_transition', '', true);

  v_published := public.publish_eligible_pending_listings(v_uid);

  insert into public.seller_notifications (user_id, kind, title, body)
  values (
    v_uid,
    'onboarding_approved',
    'Seller account approved',
    'Congratulations! Your seller account is approved and your eligible products are now available to buyers.'
  );

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    'seller.onboarding_approved',
    'seller',
    v_seller.id::text,
    jsonb_build_object(
      'automatic', true,
      'photo_submitted_at', v_now,
      'listings_published', v_published
    )
  );

  return jsonb_build_object(
    'onboarding_status', 'approved',
    'approved_at', v_now,
    'listings_published', v_published
  );
end;
$$;

comment on function public.seller_complete_onboarding(text, boolean) is
  'Validates all mandatory onboarding information, the private live photograph and consent, then automatically approves onboarding and publishes eligible held listings.';

revoke all on function public.seller_complete_onboarding(text, boolean)
  from public, anon;
grant execute on function public.seller_complete_onboarding(text, boolean)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. Founder seller administration (suspend / reinstate / revoke + audit)
-- ---------------------------------------------------------------------------

create or replace function public.admin_review_seller(
  p_seller_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_seller public.seller_profiles%rowtype;
  v_published integer := 0;
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can review sellers.'
      using errcode = '42501';
  end if;

  if p_seller_id is null then
    raise exception 'Seller application not found.' using errcode = 'P0002';
  end if;

  if p_decision is null or p_decision not in ('verified', 'rejected', 'suspended') then
    raise exception 'Choose a valid seller decision.' using errcode = '22023';
  end if;

  select * into v_seller
  from public.seller_profiles sp
  where sp.id = p_seller_id
  for update;

  if not found then
    raise exception 'Seller application not found.' using errcode = 'P0002';
  end if;

  perform set_config('app.onboarding_transition', '1', true);

  if p_decision = 'verified' then
    update public.seller_profiles
    set onboarding_status = 'approved',
        verification_status = 'verified',
        verified_at = coalesce(verified_at, now()),
        onboarding_approved_at = coalesce(onboarding_approved_at, now())
    where id = p_seller_id;

    perform set_config('app.onboarding_transition', '', true);

    v_published := public.publish_eligible_pending_listings(v_seller.user_id);

    insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (
      v_uid, 'seller.approve', 'seller', p_seller_id::text,
      jsonb_build_object(
        'previous_status', v_seller.onboarding_status,
        'listings_published', v_published
      )
    );

    insert into public.seller_notifications (user_id, kind, title, body)
    values (
      v_seller.user_id,
      'onboarding_approved',
      'Seller account approved',
      'Your seller account has been approved by CTMarket and your eligible products are now available to buyers.'
    );
  elsif p_decision = 'suspended' then
    update public.seller_profiles
    set onboarding_status = 'suspended',
        verification_status = 'suspended'
    where id = p_seller_id;

    perform set_config('app.onboarding_transition', '', true);

    insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (
      v_uid, 'seller.suspend', 'seller', p_seller_id::text,
      jsonb_build_object('previous_status', v_seller.onboarding_status)
    );

    insert into public.seller_notifications (user_id, kind, title, body)
    values (
      v_seller.user_id,
      'seller_suspended',
      'Seller account suspended',
      'Your seller account has been suspended. Contact CTMarket support for help.'
    );
  else
    update public.seller_profiles
    set onboarding_status = 'incomplete',
        verification_status = 'rejected',
        verified_at = null
    where id = p_seller_id;

    perform set_config('app.onboarding_transition', '', true);

    insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (
      v_uid, 'seller.reject', 'seller', p_seller_id::text,
      jsonb_build_object('previous_status', v_seller.onboarding_status)
    );

    insert into public.seller_notifications (user_id, kind, title, body)
    values (
      v_seller.user_id,
      'seller_rejected',
      'Seller profile needs attention',
      'CTMarket reviewed your seller profile and it needs attention. Review your details and complete onboarding again.'
    );
  end if;
end;
$$;

revoke all on function public.admin_review_seller(uuid, text) from public, anon;
grant execute on function public.admin_review_seller(uuid, text)
  to authenticated, service_role;

create or replace function public.admin_suspend_seller(
  p_seller_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_seller public.seller_profiles%rowtype;
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can suspend sellers.'
      using errcode = '42501';
  end if;

  if p_seller_id is null then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  if v_reason is null or char_length(v_reason) not between 3 and 500 then
    raise exception 'Enter a suspension reason between 3 and 500 characters.'
      using errcode = '22023';
  end if;

  select * into v_seller
  from public.seller_profiles sp
  where sp.id = p_seller_id
  for update;

  if not found then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  perform set_config('app.onboarding_transition', '1', true);

  update public.seller_profiles
  set onboarding_status = 'suspended',
      verification_status = 'suspended'
  where id = p_seller_id;

  perform set_config('app.onboarding_transition', '', true);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid, 'seller.suspend', 'seller', p_seller_id::text,
    jsonb_build_object(
      'reason', v_reason,
      'previous_status', v_seller.onboarding_status,
      'store_name', v_seller.store_name
    )
  );

  insert into public.seller_notifications (user_id, kind, title, body)
  values (
    v_seller.user_id,
    'seller_suspended',
    'Seller account suspended',
    'Your seller account has been suspended. Contact CTMarket support for help.'
  );
end;
$$;

revoke all on function public.admin_suspend_seller(uuid, text) from public, anon;
grant execute on function public.admin_suspend_seller(uuid, text)
  to authenticated, service_role;

create or replace function public.admin_reinstate_seller(
  p_seller_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_seller public.seller_profiles%rowtype;
  v_published integer := 0;
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can reinstate sellers.'
      using errcode = '42501';
  end if;

  if p_seller_id is null then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  if char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters.'
      using errcode = '22023';
  end if;

  select * into v_seller
  from public.seller_profiles sp
  where sp.id = p_seller_id
  for update;

  if not found then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  if v_seller.onboarding_status not in ('suspended', 'revoked') then
    raise exception 'Only suspended or revoked sellers can be reinstated.'
      using errcode = '22023';
  end if;

  perform set_config('app.onboarding_transition', '1', true);

  update public.seller_profiles
  set onboarding_status = 'approved',
      verification_status = 'verified',
      verified_at = coalesce(verified_at, now()),
      onboarding_approved_at = coalesce(onboarding_approved_at, now())
  where id = p_seller_id;

  perform set_config('app.onboarding_transition', '', true);

  v_published := public.publish_eligible_pending_listings(v_seller.user_id);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid, 'seller.reinstate', 'seller', p_seller_id::text,
    jsonb_build_object(
      'reason', v_reason,
      'previous_status', v_seller.onboarding_status,
      'store_name', v_seller.store_name,
      'listings_published', v_published
    )
  );

  insert into public.seller_notifications (user_id, kind, title, body)
  values (
    v_seller.user_id,
    'seller_reinstated',
    'Seller account reinstated',
    'Your seller account has been reinstated and your eligible products are visible to buyers again.'
  );
end;
$$;

comment on function public.admin_reinstate_seller(uuid, text) is
  'Founder-only reinstatement of a suspended or revoked seller with audit logging and automatic visibility restoration.';

revoke all on function public.admin_reinstate_seller(uuid, text) from public, anon;
grant execute on function public.admin_reinstate_seller(uuid, text)
  to authenticated, service_role;

create or replace function public.admin_revoke_seller(
  p_seller_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_seller public.seller_profiles%rowtype;
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can revoke sellers.'
      using errcode = '42501';
  end if;

  if p_seller_id is null then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  if v_reason is null or char_length(v_reason) not between 3 and 500 then
    raise exception 'Enter a revocation reason between 3 and 500 characters.'
      using errcode = '22023';
  end if;

  select * into v_seller
  from public.seller_profiles sp
  where sp.id = p_seller_id
  for update;

  if not found then
    raise exception 'Seller not found.' using errcode = 'P0002';
  end if;

  perform set_config('app.onboarding_transition', '1', true);

  update public.seller_profiles
  set onboarding_status = 'revoked',
      verification_status = 'rejected',
      verified_at = null
  where id = p_seller_id;

  perform set_config('app.onboarding_transition', '', true);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid, 'seller.revoke', 'seller', p_seller_id::text,
    jsonb_build_object(
      'reason', v_reason,
      'previous_status', v_seller.onboarding_status,
      'store_name', v_seller.store_name
    )
  );

  insert into public.seller_notifications (user_id, kind, title, body)
  values (
    v_seller.user_id,
    'seller_revoked',
    'Seller privileges revoked',
    'Your seller privileges have been revoked. Contact CTMarket support if you believe this was a mistake.'
  );
end;
$$;

comment on function public.admin_revoke_seller(uuid, text) is
  'Founder-only revocation of seller privileges with audit logging. Listings are hidden immediately.';

revoke all on function public.admin_revoke_seller(uuid, text) from public, anon;
grant execute on function public.admin_revoke_seller(uuid, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 13. Audit log target support for seller events (table already allows 'seller')
-- ---------------------------------------------------------------------------

comment on table public.seller_notifications is
  'In-app seller notifications written automatically by onboarding and founder administration RPCs.';
