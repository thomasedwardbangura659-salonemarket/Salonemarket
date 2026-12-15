-- Salone Market — listing photographs and admin moderation
-- Adds listing photo metadata (stored in Supabase Storage bucket
-- "listing-photos"), founder moderation fields on listings, the founder-only
-- moderation RPC, and a public category count helper. Additive to
-- 20261214120200_listings.sql; it does not change existing listing rows,
-- constraints or grants.

-- ---------------------------------------------------------------------------
-- Moderation fields on listings
-- ---------------------------------------------------------------------------

alter table public.listings
  add column if not exists moderation_note text,
  add column if not exists moderated_by uuid references auth.users (id) on delete set null,
  add column if not exists moderated_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'listings_moderation_note_length'
      and conrelid = 'public.listings'::regclass
  ) then
    alter table public.listings
      add constraint listings_moderation_note_length
      check (
        moderation_note is null
        or char_length(btrim(moderation_note)) <= 500
      );
  end if;
end;
$$;

comment on column public.listings.moderation_note is
  'Latest administrator moderation note. Only written by the founder moderation RPC.';
comment on column public.listings.moderated_by is
  'Founder account that last moderated this listing.';
comment on column public.listings.moderated_at is
  'Timestamp of the latest moderation decision.';

-- ---------------------------------------------------------------------------
-- Listing photographs metadata
-- ---------------------------------------------------------------------------

create table if not exists public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  storage_path text not null unique check (
    storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
  ),
  sort_order integer not null default 0 check (sort_order between 0 and 5),
  created_at timestamptz not null default now()
);

create index if not exists listing_photos_listing_idx
  on public.listing_photos (listing_id, sort_order);

comment on table public.listing_photos is
  'Photo metadata for seller listings. Files live in the listing-photos Storage bucket under <seller uuid>/<file>.';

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

  -- service_role and database owners bypass the seller checks.
  if coalesce(auth.role(), '') <> 'authenticated' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  -- Founders may moderate photos from the SQL console.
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
        and sp.verification_status = 'verified'
    ) then
      raise exception 'Only verified sellers can upload listing photos.'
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

drop trigger if exists listing_photos_guard_write on public.listing_photos;
create trigger listing_photos_guard_write
  before insert or delete on public.listing_photos
  for each row execute function public.guard_listing_photo_write();

alter table public.listing_photos enable row level security;

revoke all on table public.listing_photos from anon, authenticated;
grant select on table public.listing_photos to anon, authenticated;
grant insert (listing_id, storage_path, sort_order)
  on table public.listing_photos to authenticated;
grant delete on table public.listing_photos to authenticated;
grant all on table public.listing_photos to service_role;

drop policy if exists "listing_photos_select_public" on public.listing_photos;
create policy "listing_photos_select_public"
  on public.listing_photos for select
  to anon, authenticated
  using (public.listing_is_public(listing_id));

drop policy if exists "listing_photos_select_own" on public.listing_photos;
create policy "listing_photos_select_own"
  on public.listing_photos for select
  to authenticated
  using (
    exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
    )
  );

drop policy if exists "listing_photos_select_founder" on public.listing_photos;
create policy "listing_photos_select_founder"
  on public.listing_photos for select
  to authenticated
  using (public.is_founder());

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
        and sp.verification_status = 'verified'
    )
  );

drop policy if exists "listing_photos_delete_own" on public.listing_photos;
create policy "listing_photos_delete_own"
  on public.listing_photos for delete
  to authenticated
  using (
    exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
        and l.status <> 'removed'
    )
  );

drop policy if exists "listing_photos_delete_founder" on public.listing_photos;
create policy "listing_photos_delete_founder"
  on public.listing_photos for delete
  to authenticated
  using (public.is_founder());

-- ---------------------------------------------------------------------------
-- Storage bucket and policies for listing photographs
-- ---------------------------------------------------------------------------

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
) values (
  'listing-photos',
  'listing-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Hosted storage.objects is owned by supabase_storage_admin and RLS is already
-- enabled; ALTER TABLE fails for the migration role unless RLS is off.
do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage'
      and c.relname = 'objects'
      and c.relrowsecurity
  ) then
    alter table storage.objects enable row level security;
  end if;
end;
$$;

drop policy if exists "listing_photos_public_read" on storage.objects;
create policy "listing_photos_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'listing-photos');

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
        and sp.verification_status = 'verified'
    )
  );

drop policy if exists "listing_photos_owner_delete" on storage.objects;
create policy "listing_photos_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "listing_photos_founder_delete" on storage.objects;
create policy "listing_photos_founder_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'listing-photos'
    and public.is_founder()
  );

-- ---------------------------------------------------------------------------
-- Founder listing moderation
-- ---------------------------------------------------------------------------

create or replace function public.admin_moderate_listing(
  p_listing_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Only marketplace founders can moderate listings.'
      using errcode = '42501';
  end if;

  if p_listing_id is null then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;

  if p_status is null
     or p_status not in ('published', 'unpublished', 'removed') then
    raise exception 'Choose a valid moderation status.'
      using errcode = '22023';
  end if;

  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the moderation note under 500 characters.'
      using errcode = '22023';
  end if;

  update public.listings
  set status = p_status,
      moderation_note = v_note,
      moderated_by = auth.uid(),
      moderated_at = now()
  where id = p_listing_id;

  if not found then
    raise exception 'Listing not found.' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_moderate_listing(uuid, text, text) is
  'Founder-only listing moderation (published, unpublished or removed) with an optional note.';

revoke all on function public.admin_moderate_listing(uuid, text, text)
  from public, anon;
grant execute on function public.admin_moderate_listing(uuid, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public category counts (RLS-aware, avoids loading every listing row)
-- ---------------------------------------------------------------------------

create or replace function public.public_listing_category_counts()
returns table(category_id uuid, subcategory_id uuid, listing_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select l.category_id, l.subcategory_id, count(*)::bigint
  from public.listings l
  where l.status = 'published'
  group by l.category_id, l.subcategory_id;
$$;

revoke all on function public.public_listing_category_counts() from public, anon;
grant execute on function public.public_listing_category_counts()
  to anon, authenticated, service_role;
