-- CITYMarket Tickets: owner-scoped and founder-wide permanent deletion.
-- Deletes only explicitly selected ticket records and their dependent ticket data.
-- No marketplace listings, orders, customers, sellers, or transport records are touched.

create or replace function public.delete_ticket(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select t.owner_id into v_owner_id
  from public.tickets t
  where t.id = p_ticket_id
  for update;

  if not found then
    raise exception 'Ticket not found.' using errcode = 'P0002';
  end if;
  if v_owner_id <> auth.uid() and not public.is_founder() then
    raise exception 'You can only permanently delete tickets in a batch you manage.' using errcode = '42501';
  end if;

  delete from public.ticket_scans where ticket_id = p_ticket_id;
  delete from public.ticket_registrations where ticket_id = p_ticket_id;
  delete from public.tickets where id = p_ticket_id;
end;
$$;

create or replace function public.delete_ticket_project(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select p.owner_id into v_owner_id
  from public.ticket_projects p
  where p.id = p_project_id
  for update;

  if not found then
    raise exception 'Ticket batch not found.' using errcode = 'P0002';
  end if;
  if v_owner_id <> auth.uid() and not public.is_founder() then
    raise exception 'You can only permanently delete a ticket batch you created.' using errcode = '42501';
  end if;

  -- Remove only this batch's private uploaded artwork.
  delete from storage.objects o
  where o.bucket_id = 'citymarket-ticket-artwork'
    and (storage.foldername(o.name))[2] = p_project_id::text;

  delete from public.ticket_scans
  where ticket_id in (select t.id from public.tickets t where t.project_id = p_project_id);
  delete from public.ticket_registrations
  where ticket_id in (select t.id from public.tickets t where t.project_id = p_project_id);
  delete from public.tickets where project_id = p_project_id;
  delete from public.ticket_projects where id = p_project_id;
end;
$$;

revoke all on function public.delete_ticket(uuid) from public, anon;
revoke all on function public.delete_ticket_project(uuid) from public, anon;
grant execute on function public.delete_ticket(uuid) to authenticated;
grant execute on function public.delete_ticket_project(uuid) to authenticated;
