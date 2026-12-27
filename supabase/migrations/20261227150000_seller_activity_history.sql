-- CITYMarket seller activity history. Additive: no existing marketplace records are deleted.
create table if not exists public.seller_listing_activity (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  listing_id uuid not null references public.listings(id) on delete restrict,
  action text not null,
  listing_title text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists seller_listing_activity_seller_created_idx
  on public.seller_listing_activity (seller_id, created_at desc);

alter table public.seller_listing_activity enable row level security;
revoke all on table public.seller_listing_activity from anon, authenticated;
grant select on table public.seller_listing_activity to authenticated;

drop policy if exists seller_listing_activity_select_own on public.seller_listing_activity;
create policy seller_listing_activity_select_own
  on public.seller_listing_activity for select
  to authenticated
  using (seller_id = auth.uid());

-- Carry forward existing moderated removals into seller activity without
-- inventing an actor or timestamp: only rows with an actual moderated_at value.
insert into public.seller_listing_activity
  (seller_id, actor_id, listing_id, action, listing_title, details, created_at)
select
  l.seller_id,
  l.moderated_by,
  l.id,
  'listing.removed',
  l.title,
  jsonb_build_object('source', 'existing_moderation_record', 'moderation_note', l.moderation_note),
  l.moderated_at
from public.listings l
where l.status = 'removed'
  and l.moderated_at is not null
  and not exists (
    select 1 from public.seller_listing_activity a
    where a.listing_id = l.id and a.action = 'listing.removed'
  );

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

  insert into public.seller_listing_activity
    (seller_id, actor_id, listing_id, action, listing_title, details)
  values
    (v_uid, v_uid, v_listing.id, 'listing.removed', v_listing.title,
     jsonb_build_object('previous_status', v_listing.status));
exception when others then
  perform set_config('app.seller_remove_listing', '', true);
  raise;
end;
$$;

revoke all on function public.seller_remove_own_listing(uuid) from public, anon;
grant execute on function public.seller_remove_own_listing(uuid)
  to authenticated, service_role;
