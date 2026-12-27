-- Allow sellers to remove only their own listings through a narrowly scoped RPC.
-- Listings are soft-removed; orders and historical records are preserved.

create or replace function public.guard_listing_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller public.seller_profiles%rowtype;
  v_seller_removal boolean :=
    current_setting('app.seller_remove_listing', true) = '1';
begin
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
  if tg_op = 'UPDATE' and old.seller_id is distinct from new.seller_id then
    raise exception 'A listing cannot be transferred to another seller.'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'removed' then
    raise exception 'Removed listings cannot be changed by sellers.'
      using errcode = '42501';
  end if;

  -- The RPC has already checked ownership and only changes status to removed.
  if new.status = 'removed' and v_seller_removal then
    if tg_op <> 'UPDATE'
       or old.seller_id is distinct from auth.uid()
       or old.status = 'removed'
       or (new.id, new.slug, new.seller_id, new.category_id, new.subcategory_id,
           new.title, new.description, new.price, new.price_unit, new.condition,
           new.district_id, new.locality_id, new.area, new.features, new.created_at)
          is distinct from
          (old.id, old.slug, old.seller_id, old.category_id, old.subcategory_id,
           old.title, old.description, old.price, old.price_unit, old.condition,
           old.district_id, old.locality_id, old.area, old.features, old.created_at)
    then
      raise exception 'Invalid seller listing removal.'
        using errcode = '42501';
    end if;
    return new;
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
    raise exception 'Listings can only be removed by marketplace staff or their owner.'
      using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.parent_id is null and c.is_active
  ) then
    raise exception 'Choose an active top-level category.' using errcode = '23514';
  end if;
  if new.subcategory_id is not null and not exists (
    select 1 from public.categories sc
    where sc.id = new.subcategory_id
      and sc.parent_id = new.category_id and sc.is_active
  ) then
    raise exception 'The selected subcategory must belong to the selected category.'
      using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.districts d where d.id = new.district_id and d.is_active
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
    select 1 from pg_catalog.unnest(new.features) as f(value)
    where f.value is null or char_length(btrim(f.value)) = 0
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

create or replace function public.seller_remove_own_listing(p_listing_id uuid)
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
    raise exception 'Please sign in to remove your product.' using errcode = '42501';
  end if;

  select * into v_listing
  from public.listings
  where id = p_listing_id and seller_id = v_uid
  for update;

  if not found then
    raise exception 'We could not find that product in your account.'
      using errcode = 'P0002';
  end if;
  if v_listing.status = 'removed' then
    raise exception 'This product has already been removed.'
      using errcode = '22023';
  end if;

  perform set_config('app.seller_remove_listing', '1', true);
  update public.listings
  set status = 'removed'
  where id = v_listing.id and seller_id = v_uid;
  perform set_config('app.seller_remove_listing', '', true);
exception when others then
  perform set_config('app.seller_remove_listing', '', true);
  raise;
end;
$$;

revoke all on function public.seller_remove_own_listing(uuid) from public, anon;
grant execute on function public.seller_remove_own_listing(uuid) to authenticated, service_role;
