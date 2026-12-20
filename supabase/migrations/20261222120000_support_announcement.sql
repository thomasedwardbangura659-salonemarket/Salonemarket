-- CITYMarket — donation support announcement (additive)
--
-- Tracks, per authenticated account, which of the two daily announcement
-- windows (09:00 and 18:00 Africa/Freetown) have already been shown. A slot
-- can only be claimed once per account, so refreshing, navigating or signing
-- in on another device cannot repeat an announcement, and every account has
-- its own independent schedule.
--
-- Only today's most recent due window is ever eligible. If an account was
-- offline for one or both windows, it receives a single announcement (the
-- latest due window) and never a batch of overdue announcements.
--
-- Clients cannot write directly to the tracking table: rows are created only
-- by public.claim_support_announcement(), which derives the account from
-- auth.uid() and the time from the database clock.

create table if not exists public.support_announcement_displays (
  user_id uuid not null references auth.users (id) on delete cascade,
  slot_date date not null,
  slot text not null check (slot in ('morning', 'evening')),
  shown_at timestamptz not null default now(),
  primary key (user_id, slot_date, slot)
);

comment on table public.support_announcement_displays is
  'Per-account log of donation support announcement windows already shown. Written only through claim_support_announcement(); readable only by the owning account.';

alter table public.support_announcement_displays enable row level security;

revoke all on table public.support_announcement_displays from public, anon, authenticated;
grant select on table public.support_announcement_displays to authenticated;
grant all on table public.support_announcement_displays to service_role;

drop policy if exists "support_announcement_displays_select_own"
  on public.support_announcement_displays;
create policy "support_announcement_displays_select_own"
  on public.support_announcement_displays for select
  to authenticated
  using (user_id = auth.uid());

-- Internal helper, not callable by clients. p_now exists so the schedule
-- logic can be tested without changing the database clock.
create or replace function public.support_announcement_claim_internal(
  p_user_id uuid,
  p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_local timestamp := (v_now at time zone 'Africa/Freetown');
  v_date date := v_local::date;
  v_time time := v_local::time;
  v_slot text;
  v_inserted integer;
begin
  if p_user_id is null then
    return jsonb_build_object('show', false);
  end if;

  if v_time >= time '18:00:00' then
    v_slot := 'evening';
  elsif v_time >= time '09:00:00' then
    v_slot := 'morning';
  else
    return jsonb_build_object('show', false, 'slot_date', v_date);
  end if;

  insert into public.support_announcement_displays (user_id, slot_date, slot, shown_at)
  values (p_user_id, v_date, v_slot, v_now)
  on conflict (user_id, slot_date, slot) do nothing;

  get diagnostics v_inserted = row_count;

  return jsonb_build_object(
    'show', v_inserted > 0,
    'slot', v_slot,
    'slot_date', v_date
  );
end;
$$;

revoke all on function public.support_announcement_claim_internal(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.support_announcement_claim_internal(uuid, timestamptz)
  to service_role;

create or replace function public.claim_support_announcement()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'Sign in to continue.' using errcode = '42501';
  end if;

  return public.support_announcement_claim_internal(v_uid, now());
end;
$$;

comment on function public.claim_support_announcement() is
  'Atomically claims the current Africa/Freetown support-announcement window (09:00 or 18:00) for the signed-in account. Returns show = true only once per account, window and day.';

revoke all on function public.claim_support_announcement() from public, anon;
grant execute on function public.claim_support_announcement()
  to authenticated, service_role;
