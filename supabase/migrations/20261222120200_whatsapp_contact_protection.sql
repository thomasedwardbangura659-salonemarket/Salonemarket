-- CITYMarket — reasonable protection for seller WhatsApp contact lookups
--
-- listing_whatsapp_contact() is required for legitimate WhatsApp ordering, but
-- without limits a signed-in account could enumerate public listings to scrape
-- seller phone numbers. This migration:
--   * blocks suspended accounts from requesting seller contact details;
--   * rate-limits contact lookups per account (20 successful lookups per 10
--     minutes), which comfortably covers multi-item carts while stopping
--     bulk enumeration;
--   * records lookup requests in a private log table with no client access.
--
-- The function signature and returned columns are unchanged.

create table if not exists public.whatsapp_contact_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null,
  requested_at timestamptz not null default now()
);

comment on table public.whatsapp_contact_requests is
  'Private rate-limit log for listing_whatsapp_contact(). No anon/authenticated table grants or policies.';

create index if not exists whatsapp_contact_requests_user_time_idx
  on public.whatsapp_contact_requests (user_id, requested_at desc);

alter table public.whatsapp_contact_requests enable row level security;
revoke all on table public.whatsapp_contact_requests from anon, authenticated;
grant select, insert, delete on table public.whatsapp_contact_requests to service_role;

create or replace function public.listing_whatsapp_contact(p_listing_id uuid)
returns table (
  listing_id uuid,
  seller_id uuid,
  store_name text,
  contact_phone text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_recent integer;
begin
  if v_uid is null then
    raise exception 'Sign in to contact sellers.' using errcode = '42501';
  end if;

  if public.account_suspended_flag(v_uid) then
    raise exception 'Suspended accounts cannot contact sellers.' using errcode = '42501';
  end if;

  if p_listing_id is null
     or not exists (
       select 1 from public.listings l
       where l.id = p_listing_id
         and public.listing_is_public(l.id)
     ) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('whatsapp_contact:' || v_uid::text));

  select count(*) into v_recent
  from public.whatsapp_contact_requests r
  where r.user_id = v_uid
    and r.requested_at > now() - interval '10 minutes';

  if v_recent >= 20 then
    raise exception 'Too many seller contact requests. Please wait a few minutes and try again.'
      using errcode = '54000';
  end if;

  insert into public.whatsapp_contact_requests (user_id, listing_id)
  values (v_uid, p_listing_id);

  delete from public.whatsapp_contact_requests r
  where r.user_id = v_uid
    and r.requested_at < now() - interval '1 day';

  return query
  select
    l.id as listing_id,
    l.seller_id,
    sp.store_name,
    sp.contact_phone
  from public.listings l
  join public.seller_profiles sp on sp.user_id = l.seller_id
  where l.id = p_listing_id
    and public.listing_is_public(l.id)
  limit 1;
end;
$$;

comment on function public.listing_whatsapp_contact(uuid) is
  'Returns the store name and contact phone of the approved seller of a publicly visible listing. Rate-limited per signed-in account and blocked for suspended accounts.';

revoke all on function public.listing_whatsapp_contact(uuid) from public, anon;
grant execute on function public.listing_whatsapp_contact(uuid)
  to authenticated, service_role;
