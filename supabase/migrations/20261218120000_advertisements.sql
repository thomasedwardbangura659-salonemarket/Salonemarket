-- CITYMarket — simple advertisements / flyers for any logged-in account
--
-- Ordinary advertisements live in their own table and are completely separate
-- from seller product listings:
--   * Any authenticated user can post, edit, pause, renew and delete their own
--     advertisement without a seller profile or seller onboarding.
--   * Flyer images are stored in the public "advertisement-images" bucket under
--     the owner's folder. Private seller verification photographs stay in the
--     separate private bucket with unrelated policies.
--   * Public visibility requires status = 'published', an unexpired expiry date,
--     an active category and an active district/locality.
--   * Spam limits, expiry rules and status transitions are enforced in the
--     database, and founders can moderate ads through a single audited RPC.
--
-- This migration is additive: existing users, sellers, products, orders and
-- storage buckets are left untouched.

-- ---------------------------------------------------------------------------
-- 1. Advertisements table
-- ---------------------------------------------------------------------------

create table if not exists public.advertisements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  subcategory_id uuid references public.categories (id),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  contact_phone text not null check (
    char_length(btrim(contact_phone)) between 7 and 30
    and btrim(contact_phone) ~ '^\+?[0-9][0-9\s()-]{6,19}$'
  ),
  contact_other text check (
    contact_other is null or char_length(btrim(contact_other)) <= 120
  ),
  district_id uuid not null references public.districts (id),
  locality_id uuid not null references public.localities (id),
  area text check (area is null or char_length(btrim(area)) <= 120),
  image_path text not null check (
    image_path ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
  ),
  status text not null default 'published' check (
    status in ('published', 'paused', 'expired', 'removed')
  ),
  expires_at timestamptz not null default (now() + interval '30 days'),
  renewed_at timestamptz,
  moderation_note text check (
    moderation_note is null or char_length(btrim(moderation_note)) <= 500
  ),
  moderated_by uuid references auth.users (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint advertisements_expiry_window check (
    expires_at > created_at
    and expires_at <= created_at + interval '90 days'
  )
);

comment on table public.advertisements is
  'Ordinary marketplace advertisements and flyers posted by any authenticated user. Separate from seller listings and seller onboarding.';

create index if not exists advertisements_user_idx
  on public.advertisements (user_id, created_at desc);
create index if not exists advertisements_public_idx
  on public.advertisements (status, expires_at desc);
create index if not exists advertisements_category_idx
  on public.advertisements (category_id);
create index if not exists advertisements_district_idx
  on public.advertisements (district_id, locality_id);

drop trigger if exists advertisements_set_updated_at on public.advertisements;
create trigger advertisements_set_updated_at
  before update on public.advertisements
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Audit log: allow advertisement moderation entries
-- ---------------------------------------------------------------------------

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_target_type_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_target_type_check
  check (
    target_type in (
      'order', 'account', 'listing', 'seller', 'staff', 'category', 'location',
      'advertisement'
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Public visibility helper
-- ---------------------------------------------------------------------------

create or replace function public.advertisement_is_public(p_ad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.advertisements a
    where a.id = p_ad_id
      and a.status = 'published'
      and a.expires_at > now()
      and exists (
        select 1 from public.categories c
        where c.id = a.category_id
          and c.parent_id is null
          and c.is_active
      )
      and (
        a.subcategory_id is null
        or exists (
          select 1 from public.categories sc
          where sc.id = a.subcategory_id
            and sc.parent_id = a.category_id
            and sc.is_active
        )
      )
      and exists (
        select 1 from public.districts d
        where d.id = a.district_id
          and d.is_active
      )
      and exists (
        select 1 from public.localities loc
        where loc.id = a.locality_id
          and loc.is_active
          and loc.district_id = a.district_id
      )
  );
$$;

revoke all on function public.advertisement_is_public(uuid) from public;
grant execute on function public.advertisement_is_public(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Write guard: ownership, content rules, expiry and spam limits
-- ---------------------------------------------------------------------------

create or replace function public.guard_advertisement_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.ad_transition', true), '') = '1';
  v_live_count integer;
  v_daily_count integer;
begin
  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Sign in to manage advertisements.' using errcode = '42501';
  end if;

  if coalesce(auth.role(), '') <> 'authenticated' then
    return new;
  end if;

  if public.is_founder() then
    return new;
  end if;

  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'Advertisements can only be created for your own account.'
      using errcode = '42501';
  end if;

  if public.account_is_suspended(auth.uid()) then
    raise exception 'Suspended accounts cannot manage advertisements.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    raise exception 'An advertisement cannot be transferred to another account.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.status = 'removed' then
    raise exception 'Removed advertisements cannot be changed.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and new.status not in ('published', 'paused') then
    raise exception 'New advertisements must start published.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.status = 'removed' then
    raise exception 'Advertisements can only be removed by marketplace staff.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.status = 'expired' then
    raise exception 'Advertisements expire automatically.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and new.status = 'published'
     and old.status = 'expired'
     and not v_transition then
    raise exception 'Renew an expired advertisement before publishing it again.'
      using errcode = '42501';
  end if;

  if new.image_path !~ ('^' || auth.uid()::text || '/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$') then
    raise exception 'The advertisement picture must be uploaded by your own account.'
      using errcode = '42501';
  end if;

  -- Expiry can only be set on creation or through advertisement_renew().
  if tg_op = 'INSERT' then
    if new.expires_at is null then
      new.expires_at := now() + interval '30 days';
    end if;
    if new.expires_at <= now() + interval '1 hour'
       or new.expires_at > now() + interval '60 days' then
      raise exception 'Choose an advertisement expiry between 1 and 60 days.'
        using errcode = '22023';
    end if;
  elsif new.expires_at is distinct from old.expires_at then
    if not v_transition then
      raise exception 'Use advertisement renewal to extend the expiry date.'
        using errcode = '42501';
    end if;
    if new.expires_at <= now()
       or new.expires_at > now() + interval '90 days' then
      raise exception 'Choose an advertisement expiry of at most 90 days.'
        using errcode = '22023';
    end if;
  end if;

  if new.title ~* '<\s*/?\s*(script|iframe|object|embed|style)'
     or new.description ~* '<\s*/?\s*(script|iframe|object|embed|style)'
     or coalesce(new.contact_other, '') ~* '<\s*/?\s*(script|iframe|object|embed|style)' then
    raise exception 'Remove HTML or script code from the advertisement.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.categories c
    where c.id = new.category_id
      and c.parent_id is null
      and c.is_active
  ) then
    raise exception 'Choose an active advertisement category.'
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

  if not exists (
    select 1 from public.localities l
    where l.id = new.locality_id
      and l.is_active
      and l.district_id = new.district_id
  ) then
    raise exception 'Choose an active town or community in the selected district.'
      using errcode = '23514';
  end if;

  -- Spam protection: cap live advertisements and daily creations per account.
  if tg_op = 'INSERT' then
    select count(*) into v_live_count
    from public.advertisements a
    where a.user_id = new.user_id
      and a.status in ('published', 'paused')
      and a.expires_at > now();

    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before posting another.'
        using errcode = '54000';
    end if;

    select count(*) into v_daily_count
    from public.advertisements a
    where a.user_id = new.user_id
      and a.created_at > now() - interval '24 hours';

    if v_daily_count >= 20 then
      raise exception 'You have reached the daily limit of 20 advertisements. Try again tomorrow.'
        using errcode = '54000';
    end if;
  elsif tg_op = 'UPDATE'
        and old.status = 'expired'
        and new.status = 'published' then
    select count(*) into v_live_count
    from public.advertisements a
    where a.user_id = new.user_id
      and a.id <> new.id
      and a.status in ('published', 'paused')
      and a.expires_at > now();

    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before renewing another.'
        using errcode = '54000';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_advertisement_write()
  from public, anon, authenticated;

drop trigger if exists advertisements_guard_write on public.advertisements;
create trigger advertisements_guard_write
  before insert or update on public.advertisements
  for each row execute function public.guard_advertisement_write();

-- ---------------------------------------------------------------------------
-- 5. Row level security
-- ---------------------------------------------------------------------------

alter table public.advertisements enable row level security;

revoke all on table public.advertisements from anon, authenticated;
grant select on table public.advertisements to anon, authenticated;
grant insert, update, delete on table public.advertisements to authenticated;
grant all on table public.advertisements to service_role;

drop policy if exists "advertisements_select_public" on public.advertisements;
create policy "advertisements_select_public"
  on public.advertisements for select
  to anon, authenticated
  using (public.advertisement_is_public(id));

drop policy if exists "advertisements_select_own" on public.advertisements;
create policy "advertisements_select_own"
  on public.advertisements for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "advertisements_select_founder" on public.advertisements;
create policy "advertisements_select_founder"
  on public.advertisements for select
  to authenticated
  using (public.is_founder());

drop policy if exists "advertisements_insert_own" on public.advertisements;
create policy "advertisements_insert_own"
  on public.advertisements for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and not public.account_is_suspended(auth.uid())
  );

drop policy if exists "advertisements_update_own" on public.advertisements;
create policy "advertisements_update_own"
  on public.advertisements for update
  to authenticated
  using (
    user_id = auth.uid()
    and status <> 'removed'
    and not public.account_is_suspended(auth.uid())
  )
  with check (
    user_id = auth.uid()
    and status <> 'removed'
  );

drop policy if exists "advertisements_delete_own" on public.advertisements;
create policy "advertisements_delete_own"
  on public.advertisements for delete
  to authenticated
  using (
    user_id = auth.uid()
    and not public.account_is_suspended(auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 6. Renewal RPC
-- ---------------------------------------------------------------------------

create or replace function public.advertisement_renew(
  p_ad_id uuid,
  p_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ad public.advertisements%rowtype;
  v_expires timestamptz;
  v_status text;
  v_live_count integer;
begin
  if v_uid is null then
    raise exception 'Sign in to renew your advertisement.' using errcode = '42501';
  end if;

  if public.account_is_suspended(v_uid) then
    raise exception 'Suspended accounts cannot renew advertisements.' using errcode = '42501';
  end if;

  if p_days is null or p_days not in (7, 14, 30) then
    raise exception 'Choose 7, 14 or 30 days to renew your advertisement.'
      using errcode = '22023';
  end if;

  if p_ad_id is null then
    raise exception 'Advertisement not found.' using errcode = 'P0002';
  end if;

  select * into v_ad
  from public.advertisements
  where id = p_ad_id
  for update;

  if not found then
    raise exception 'Advertisement not found.' using errcode = 'P0002';
  end if;

  if v_ad.user_id is distinct from v_uid then
    raise exception 'You can only renew your own advertisements.' using errcode = '42501';
  end if;

  if v_ad.status = 'removed' then
    raise exception 'Removed advertisements cannot be renewed.' using errcode = '42501';
  end if;

  v_expires := greatest(now(), v_ad.expires_at) + make_interval(days => p_days);
  if v_expires > now() + interval '90 days' then
    v_expires := now() + interval '90 days';
  end if;

  v_status := case
    when v_ad.status = 'expired' or v_ad.expires_at <= now() then 'published'
    else v_ad.status
  end;

  if v_status = 'published' and (v_ad.status = 'expired' or v_ad.expires_at <= now()) then
    select count(*) into v_live_count
    from public.advertisements a
    where a.user_id = v_uid
      and a.id <> v_ad.id
      and a.status in ('published', 'paused')
      and a.expires_at > now();

    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before renewing another.'
        using errcode = '54000';
    end if;
  end if;

  perform set_config('app.ad_transition', '1', true);
  update public.advertisements
  set expires_at = v_expires,
      status = v_status,
      renewed_at = now()
  where id = v_ad.id;
  perform set_config('app.ad_transition', '', true);

  return jsonb_build_object(
    'id', v_ad.id,
    'status', v_status,
    'expires_at', v_expires
  );
exception when others then
  perform set_config('app.ad_transition', '', true);
  raise;
end;
$$;

comment on function public.advertisement_renew(uuid, integer) is
  'Owner-only renewal for an advertisement. Extends expiry by 7, 14 or 30 days (capped at 90 days from now) and republishes expired ads.';

revoke all on function public.advertisement_renew(uuid, integer) from public, anon;
grant execute on function public.advertisement_renew(uuid, integer)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Founder moderation RPC (audited)
-- ---------------------------------------------------------------------------

create or replace function public.admin_moderate_advertisement(
  p_ad_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ad public.advertisements%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_expires timestamptz;
begin
  if v_uid is null or not public.is_founder() then
    raise exception 'Only marketplace founders can moderate advertisements.'
      using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('published', 'paused', 'removed') then
    raise exception 'Choose published, paused or removed.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the moderation note under 500 characters.'
      using errcode = '22023';
  end if;

  if p_ad_id is null then
    raise exception 'Advertisement not found.' using errcode = 'P0002';
  end if;

  select * into v_ad
  from public.advertisements
  where id = p_ad_id
  for update;

  if not found then
    raise exception 'Advertisement not found.' using errcode = 'P0002';
  end if;

  v_expires := v_ad.expires_at;
  if p_status = 'published' and v_expires <= now() then
    v_expires := now() + interval '30 days';
  end if;

  perform set_config('app.ad_transition', '1', true);
  update public.advertisements
  set status = p_status,
      moderation_note = v_note,
      moderated_by = v_uid,
      moderated_at = now(),
      expires_at = v_expires
  where id = v_ad.id;
  perform set_config('app.ad_transition', '', true);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    'advertisement.' || p_status,
    'advertisement',
    v_ad.id::text,
    jsonb_build_object('status', p_status, 'note', v_note)
  );

  return jsonb_build_object('id', v_ad.id, 'status', p_status);
exception when others then
  perform set_config('app.ad_transition', '', true);
  raise;
end;
$$;

comment on function public.admin_moderate_advertisement(uuid, text, text) is
  'Founder-only moderation for ordinary advertisements. Publishes, pauses or removes an ad and records an audit entry.';

revoke all on function public.admin_moderate_advertisement(uuid, text, text)
  from public, anon;
grant execute on function public.admin_moderate_advertisement(uuid, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Public flyer storage bucket and policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
) values (
  'advertisement-images',
  'advertisement-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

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

drop policy if exists "advertisement_images_public_read" on storage.objects;
create policy "advertisement_images_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'advertisement-images');

drop policy if exists "advertisement_images_owner_insert" on storage.objects;
create policy "advertisement_images_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'advertisement-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
    )
    and not public.account_is_suspended(auth.uid())
  );

drop policy if exists "advertisement_images_owner_delete" on storage.objects;
create policy "advertisement_images_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'advertisement-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "advertisement_images_founder_delete" on storage.objects;
create policy "advertisement_images_founder_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'advertisement-images'
    and public.is_founder()
  );
