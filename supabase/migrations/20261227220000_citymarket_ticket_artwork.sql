-- CITYMarket ticket artwork: private, owner-scoped storage for optional front artwork.
-- Additive only. No marketplace tables or existing records are changed.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'citymarket-ticket-artwork',
  'citymarket-ticket-artwork',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists citymarket_ticket_artwork_select on storage.objects;
create policy citymarket_ticket_artwork_select
on storage.objects for select to authenticated
using (
  bucket_id = 'citymarket-ticket-artwork'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.ticket_projects p
    where p.id::text = (storage.foldername(name))[2]
      and (p.owner_id = (select auth.uid()) or public.is_founder())
  )
);

drop policy if exists citymarket_ticket_artwork_insert on storage.objects;
create policy citymarket_ticket_artwork_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'citymarket-ticket-artwork'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.ticket_projects p
    where p.id::text = (storage.foldername(name))[2]
      and (p.owner_id = (select auth.uid()) or public.is_founder())
  )
);

drop policy if exists citymarket_ticket_artwork_update on storage.objects;
create policy citymarket_ticket_artwork_update
on storage.objects for update to authenticated
using (
  bucket_id = 'citymarket-ticket-artwork'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.ticket_projects p
    where p.id::text = (storage.foldername(name))[2]
      and (p.owner_id = (select auth.uid()) or public.is_founder())
  )
)
with check (
  bucket_id = 'citymarket-ticket-artwork'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.ticket_projects p
    where p.id::text = (storage.foldername(name))[2]
      and (p.owner_id = (select auth.uid()) or public.is_founder())
  )
);

create or replace function public.set_ticket_artwork(
  p_project_id uuid,
  p_object_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project_owner uuid;
begin
  if v_user is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select owner_id into v_project_owner
  from public.ticket_projects
  where id = p_project_id
  for update;

  if not found then
    raise exception 'Ticket batch not found.' using errcode = 'P0002';
  end if;
  if v_project_owner <> v_user and not public.is_founder() then
    raise exception 'You can only add artwork to a ticket batch you manage.' using errcode = '42501';
  end if;
  if p_object_path is null
    or p_object_path !~ ('^' || v_user::text || '/' || p_project_id::text || '/front\.(jpg|jpeg|png|webp)$')
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'citymarket-ticket-artwork'
        and o.name = p_object_path
        and o.owner_id = v_user::text
    )
  then
    raise exception 'The uploaded artwork could not be verified.';
  end if;

  update public.ticket_projects
  set details = jsonb_set(coalesce(details, '{}'::jsonb), '{artwork_path}', to_jsonb(p_object_path), true),
      updated_at = now()
  where id = p_project_id;
end;
$$;

revoke all on function public.set_ticket_artwork(uuid, text) from public, anon;
grant execute on function public.set_ticket_artwork(uuid, text) to authenticated;
