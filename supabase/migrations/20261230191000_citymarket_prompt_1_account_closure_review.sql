-- CITYMarket Prompt 1: founder-only review of account-closure requests.
-- A decision records the review outcome only. It does not suspend, delete,
-- anonymise, or otherwise alter the account or historical marketplace records.

create or replace function public.admin_review_account_closure_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Only the marketplace founder can review account-closure requests.'
      using errcode = '42501';
  end if;

  if p_request_id is null
     or p_decision is null
     or p_decision not in ('approved', 'rejected')
     or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Invalid account-closure review decision.'
      using errcode = '22023';
  end if;

  update public.account_closure_requests
  set status = p_decision,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      review_note = nullif(btrim(p_note), '')
  where id = p_request_id
    and status = 'pending';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Pending account-closure request not found.'
      using errcode = 'P0002';
  end if;

  return true;
end;
$$;

revoke all on function public.admin_review_account_closure_request(uuid, text, text)
  from public, anon;
grant execute on function public.admin_review_account_closure_request(uuid, text, text)
  to authenticated, service_role;

comment on function public.admin_review_account_closure_request(uuid, text, text) is
  'Founder-only review decision for an account-closure request. Approval is not account deletion or suspension.';
