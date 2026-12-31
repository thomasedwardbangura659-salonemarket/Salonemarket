-- CITYMarket delivery-agent session lifecycle hardening.
-- Additive security fix: status changes revoke existing sessions, and session
-- creation locks/rechecks the active agent to close the login/suspension race.

create or replace function public.seller_delivery_agent_revoke_sessions_on_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status <> 'active' then
    update public.seller_delivery_agent_sessions
      set revoked_at = coalesce(revoked_at, now())
    where agent_id = new.id and revoked_at is null;
  end if;
  return new;
end;
$$;

revoke all on function public.seller_delivery_agent_revoke_sessions_on_status_change()
  from public, anon, authenticated;

drop trigger if exists seller_delivery_agent_revoke_sessions on public.seller_delivery_agents;
create trigger seller_delivery_agent_revoke_sessions
  after update of status on public.seller_delivery_agents
  for each row
  when (old.status is distinct from new.status)
  execute function public.seller_delivery_agent_revoke_sessions_on_status_change();

create or replace function public.seller_delivery_agent_create_session(
  p_agent_id uuid,
  p_token_hash text,
  p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_id uuid;
  v_agent public.seller_delivery_agents%rowtype;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), auth.role(), '') <> 'service_role' then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  if p_agent_id is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at <= now() or p_expires_at > now() + interval '31 days' then
    raise exception 'Invalid session details.' using errcode = '22023';
  end if;

  select * into v_agent
  from public.seller_delivery_agents
  where id = p_agent_id
  for update;

  if not found or v_agent.status <> 'active' then
    raise exception 'Delivery agent is not active.' using errcode = '42501';
  end if;

  insert into public.seller_delivery_agent_sessions(agent_id, token_hash, expires_at)
  values (p_agent_id, p_token_hash, p_expires_at)
  returning id into v_session_id;

  return v_session_id;
end;
$$;

revoke all on function public.seller_delivery_agent_create_session(uuid,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.seller_delivery_agent_create_session(uuid,text,timestamptz)
  to service_role;
