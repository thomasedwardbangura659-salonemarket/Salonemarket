-- CITYMarket: minimal seller registration.
-- Seller signup collects the minimum account and location details and grants
-- immediate seller posting access. Existing seller records are not modified.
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
  provided_district_slug text := lower(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'district_slug', '')), ''));
  provided_area text := left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'area', '')), ''), 80);
  fallback_name text := left(
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'CITYMarket Member'),
    120
  );
  v_display_name text;
  v_district_id uuid;
  v_now timestamptz := now();
begin
  v_display_name := case
    when provided_name is not null and char_length(provided_name) >= 2 then provided_name
    when char_length(fallback_name) >= 2 then fallback_name
    else 'CITYMarket Member'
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
    if provided_phone is null
       or char_length(provided_phone) < 7
       or provided_phone !~ '^\+?[0-9][0-9[:space:]()-]{6,19}$' then
      raise exception 'A valid WhatsApp phone number is required for seller registration.';
    end if;

    if provided_area is null or char_length(provided_area) < 2 then
      raise exception 'Your area or community is required for seller registration.';
    end if;

    select d.id into v_district_id
    from public.districts d
    where d.slug = provided_district_slug
      and d.is_active
    limit 1;

    if v_district_id is null then
      raise exception 'Choose a valid district for seller registration.';
    end if;

    insert into public.seller_profiles (
      user_id,
      seller_type,
      store_name,
      legal_name,
      contact_phone,
      city,
      area,
      district_id,
      onboarding_status,
      verification_status,
      verified_at,
      onboarding_submitted_at,
      onboarding_approved_at
    )
    values (
      new.id,
      'individual',
      v_display_name,
      v_display_name,
      provided_phone,
      provided_area,
      provided_area,
      v_district_id,
      'approved',
      'verified',
      v_now,
      v_now,
      v_now
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
