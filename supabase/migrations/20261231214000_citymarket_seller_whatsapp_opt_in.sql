-- Explicit seller consent for automated order notifications over WhatsApp.
-- Existing sellers remain opted out; no message is sent without affirmative consent.
alter table public.seller_profiles
  add column if not exists whatsapp_order_notifications_opt_in boolean not null default false,
  add column if not exists whatsapp_order_notifications_opt_in_at timestamptz;

create or replace function public.seller_set_whatsapp_order_notifications(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  update public.seller_profiles
  set whatsapp_order_notifications_opt_in = coalesce(p_enabled, false),
      whatsapp_order_notifications_opt_in_at = case
        when coalesce(p_enabled, false) then now()
        else null
      end,
      updated_at = now()
  where user_id = auth.uid();

  if not found then
    raise exception 'Seller profile not found.' using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.seller_set_whatsapp_order_notifications(boolean)
  from public, anon;
grant execute on function public.seller_set_whatsapp_order_notifications(boolean)
  to authenticated;

comment on column public.seller_profiles.whatsapp_order_notifications_opt_in is
  'Seller explicitly consents to automated CITYMarket order notifications through WhatsApp.';
comment on column public.seller_profiles.whatsapp_order_notifications_opt_in_at is
  'Timestamp of the seller affirmative WhatsApp order-notification consent; cleared when consent is withdrawn.';
