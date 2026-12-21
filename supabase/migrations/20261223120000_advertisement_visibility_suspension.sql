-- CITYMarket — hide advertisements from suspended accounts in public visibility
--
-- Additive only. Reuses the existing private suspension helper
-- public.account_suspended_flag(uuid) (callable only from SECURITY DEFINER
-- routines owned by the database owner) and preserves the existing visibility
-- rules: published status, unexpired, active top-level category/subcategory,
-- active district/locality. Founder/moderation-paused advertisements remain
-- hidden because moderation sets status = 'paused'.
--
-- Advertising ownership, moderation history, founder-paused protections and
-- grants are unchanged.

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
      and not public.account_suspended_flag(a.user_id)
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
