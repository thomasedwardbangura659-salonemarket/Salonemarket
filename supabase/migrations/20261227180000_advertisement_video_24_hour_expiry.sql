-- CITYMarket advertisements: optional classification/location, 24-hour lifetime and short video media.
-- Additive schema change. Existing advertisement rows and customer data are preserved.
alter table public.advertisements
  alter column category_id drop not null,
  alter column district_id drop not null,
  alter column locality_id drop not null,
  alter column expires_at set default (now() + interval '24 hours');

alter table public.advertisements
  drop constraint if exists advertisements_image_path_check,
  add constraint advertisements_image_path_check
    check (image_path ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp|mp4|webm)$');

alter table public.advertisements
  drop constraint if exists advertisements_expiry_window,
  add constraint advertisements_expiry_window check (
    expires_at > created_at
    and expires_at <= created_at + interval '3650 days'
  );

create or replace function public.advertisement_is_public(p_ad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.advertisements a
    where a.id = p_ad_id
      and a.status = 'published'
      and a.expires_at > now()
      and not public.account_suspended_flag(a.user_id)
      and (
        a.category_id is null
        or exists (
          select 1 from public.categories c
          where c.id = a.category_id and c.parent_id is null and c.is_active
        )
      )
      and (
        a.subcategory_id is null
        or exists (
          select 1 from public.categories sc
          where sc.id = a.subcategory_id
            and sc.parent_id = a.category_id and sc.is_active
        )
      )
      and (
        a.district_id is null
        or exists (
          select 1 from public.districts d
          where d.id = a.district_id and d.is_active
        )
      )
      and (
        a.locality_id is null
        or exists (
          select 1 from public.localities loc
          where loc.id = a.locality_id
            and loc.is_active
            and loc.district_id = a.district_id
        )
      )
  );
$$;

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
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;
  if public.is_founder() then return new; end if;
  if current_setting('app.ad_moderation', true) = '1'
     and public.has_admin_permission('advertisement_moderation') then
    return new;
  end if;

  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'Advertisements can only be created for your own account.' using errcode = '42501';
  end if;
  if public.account_suspended_flag(auth.uid()) then
    raise exception 'Suspended accounts cannot manage advertisements.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    raise exception 'An advertisement cannot be transferred to another account.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'removed' then
    raise exception 'Removed advertisements cannot be changed.' using errcode = '42501';
  end if;

  -- Owners cannot write moderation metadata or alter advertisement identity/creation time.
  if tg_op = 'INSERT' then
    new.moderation_note := null;
    new.moderated_by := null;
    new.moderated_at := null;
    new.paused_by_moderation := false;
    new.renewed_at := null;
    new.created_at := now();
  else
    if new.id is distinct from old.id
       or new.created_at is distinct from old.created_at
       or new.moderation_note is distinct from old.moderation_note
       or new.moderated_by is distinct from old.moderated_by
       or new.moderated_at is distinct from old.moderated_at
       or new.paused_by_moderation is distinct from old.paused_by_moderation then
      raise exception 'Only marketplace staff can change moderation details.' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' and new.status not in ('published', 'paused') then
    raise exception 'New advertisements must start published.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'removed' then
    raise exception 'Advertisements can only be removed by marketplace staff.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'expired' then
    raise exception 'Advertisements expire automatically.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.paused_by_moderation and new.status = 'published' then
    raise exception 'This advertisement was paused by marketplace staff and cannot be resumed here.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'published'
     and old.status = 'expired' and not v_transition then
    raise exception 'Renew an expired advertisement before publishing it again.' using errcode = '42501';
  end if;

  if new.image_path !~ ('^' || auth.uid()::text || '/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp|mp4|webm)$') then
    raise exception 'The advertisement media must be uploaded by your own account.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.expires_at is null then
      new.expires_at := now() + interval '24 hours';
    elsif new.expires_at <= now() + interval '23 hours'
       or new.expires_at > now() + interval '25 hours' then
      raise exception 'Advertisements must expire within 24 hours.' using errcode = '22023';
    else
      new.expires_at := now() + interval '24 hours';
    end if;
  elsif new.expires_at is distinct from old.expires_at then
    if not v_transition then
      raise exception 'Use advertisement renewal to extend the expiry date.' using errcode = '42501';
    end if;
    if new.expires_at is distinct from greatest(now(), old.expires_at) + interval '24 hours' then
      raise exception 'Renewal can add exactly 24 hours.' using errcode = '22023';
    end if;
  end if;

  if new.title ~* '<\s*/?\s*(script|iframe|object|embed|style)'
     or new.description ~* '<\s*/?\s*(script|iframe|object|embed|style)'
     or coalesce(new.contact_other, '') ~* '<\s*/?\s*(script|iframe|object|embed|style)' then
    raise exception 'Remove HTML or script code from the advertisement.' using errcode = '22023';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.parent_id is null and c.is_active
  ) then
    raise exception 'Choose an active advertisement category.' using errcode = '23514';
  end if;
  if new.subcategory_id is not null and not exists (
    select 1 from public.categories sc
    where sc.id = new.subcategory_id
      and sc.parent_id = new.category_id and sc.is_active
  ) then
    raise exception 'The selected subcategory must belong to the selected category.' using errcode = '23514';
  end if;
  if new.district_id is not null and not exists (
    select 1 from public.districts d where d.id = new.district_id and d.is_active
  ) then
    raise exception 'Choose an active district.' using errcode = '23514';
  end if;
  if new.locality_id is not null and not exists (
    select 1 from public.localities l
    where l.id = new.locality_id and l.is_active
      and l.district_id = new.district_id
  ) then
    raise exception 'Choose an active town or community in the selected district.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    select count(*) into v_live_count from public.advertisements a
    where a.user_id = new.user_id and a.status in ('published', 'paused') and a.expires_at > now();
    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before posting another.' using errcode = '54000';
    end if;
    select count(*) into v_daily_count from public.advertisements a
    where a.user_id = new.user_id and a.created_at > now() - interval '24 hours';
    if v_daily_count >= 20 then
      raise exception 'You have reached the daily limit of 20 advertisements. Try again tomorrow.' using errcode = '54000';
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'expired' and new.status = 'published' then
    select count(*) into v_live_count from public.advertisements a
    where a.user_id = new.user_id and a.id <> new.id
      and a.status in ('published', 'paused') and a.expires_at > now();
    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before renewing another.' using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.advertisement_renew(
  p_ad_id uuid,
  p_days integer default 1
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
  if v_uid is null then raise exception 'Sign in to renew your advertisement.' using errcode = '42501'; end if;
  if public.account_suspended_flag(v_uid) then raise exception 'Suspended accounts cannot renew advertisements.' using errcode = '42501'; end if;
  if p_days is distinct from 1 then raise exception 'Advertisements can be renewed for 24 hours only.' using errcode = '22023'; end if;
  if p_ad_id is null then raise exception 'Advertisement not found.' using errcode = 'P0002'; end if;
  select * into v_ad from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'Advertisement not found.' using errcode = 'P0002'; end if;
  if v_ad.user_id is distinct from v_uid then raise exception 'You can only renew your own advertisements.' using errcode = '42501'; end if;
  if v_ad.status = 'removed' then raise exception 'Removed advertisements cannot be renewed.' using errcode = '42501'; end if;

  v_expires := greatest(now(), v_ad.expires_at) + interval '24 hours';
  if v_ad.paused_by_moderation then
    v_status := 'paused';
  else
    v_status := case when v_ad.status = 'expired' or v_ad.expires_at <= now() then 'published' else v_ad.status end;
  end if;
  if v_status = 'published' and (v_ad.status = 'expired' or v_ad.expires_at <= now()) then
    select count(*) into v_live_count from public.advertisements a
    where a.user_id = v_uid and a.id <> v_ad.id
      and a.status in ('published', 'paused') and a.expires_at > now();
    if v_live_count >= 10 then
      raise exception 'You already have 10 live advertisements. Pause or delete one before renewing another.' using errcode = '54000';
    end if;
  end if;
  perform set_config('app.ad_transition', '1', true);
  update public.advertisements set expires_at = v_expires, status = v_status, renewed_at = now()
  where id = v_ad.id;
  perform set_config('app.ad_transition', '', true);
  return jsonb_build_object('id', v_ad.id, 'status', v_status, 'expires_at', v_expires);
exception when others then
  perform set_config('app.ad_transition', '', true);
  raise;
end;
$$;

comment on function public.advertisement_renew(uuid, integer) is
  'Owner-only renewal that extends an advertisement by exactly 24 hours and republishes expired advertisements.';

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
  if v_uid is null or not public.has_admin_permission('advertisement_moderation') then
    raise exception 'Not authorised to moderate advertisements.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('published', 'paused', 'removed') then
    raise exception 'Choose published, paused or removed.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Keep the moderation note under 500 characters.' using errcode = '22023';
  end if;
  if p_ad_id is null then raise exception 'Advertisement not found.' using errcode = 'P0002'; end if;
  select * into v_ad from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'Advertisement not found.' using errcode = 'P0002'; end if;

  v_expires := v_ad.expires_at;
  if p_status = 'published' and v_expires <= now() then
    v_expires := now() + interval '24 hours';
  end if;

  perform set_config('app.ad_transition', '1', true);
  perform set_config('app.ad_moderation', '1', true);
  update public.advertisements
  set status = p_status,
      paused_by_moderation = (p_status = 'paused'),
      moderation_note = v_note,
      moderated_by = v_uid,
      moderated_at = now(),
      expires_at = v_expires
  where id = v_ad.id;
  perform set_config('app.ad_moderation', '', true);
  perform set_config('app.ad_transition', '', true);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (
    v_uid, 'advertisement.' || p_status, 'advertisement', v_ad.id::text,
    jsonb_build_object(
      'result', 'success', 'status', p_status,
      'previous_status', v_ad.status, 'note', v_note
    )
  );
  return jsonb_build_object('id', v_ad.id, 'status', p_status);
exception when others then
  perform set_config('app.ad_moderation', '', true);
  perform set_config('app.ad_transition', '', true);
  raise;
end;
$$;

-- Public media remains in the existing advertisement bucket; allow photo and video MIME types up to 50 MB.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
where id = 'advertisement-images';

drop policy if exists "advertisement_images_owner_insert" on storage.objects;
create policy "advertisement_images_owner_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'advertisement-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp|mp4|webm)$'
    and exists (select 1 from public.profiles p where p.id = auth.uid())
    and not public.account_is_suspended(auth.uid())
  );
