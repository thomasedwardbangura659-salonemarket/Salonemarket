-- Explicit seller consent for automated order notifications over WhatsApp.
-- Existing sellers remain opted out; no message is sent without affirmative consent.
alter table public.seller_profiles
  add column if not exists whatsapp_order_notifications_opt_in boolean not null default false,
  add column if not exists whatsapp_order_notifications_opt_in_at timestamptz;

alter table public.citymarket_whatsapp_notification_outbox
  drop constraint if exists citymarket_whatsapp_notification_outbox_status_check;
alter table public.citymarket_whatsapp_notification_outbox
  add constraint citymarket_whatsapp_notification_outbox_status_check
  check (status in ('pending', 'processing', 'sent', 'failed', 'skipped'));

create or replace function public.finish_citymarket_seller_whatsapp_notification(
  p_order_id uuid,
  p_status text,
  p_provider_message_id text default null,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'Invalid notification state.' using errcode = '22023';
  end if;

  update public.citymarket_whatsapp_notification_outbox
  set status = p_status,
      provider_message_id = case when p_status = 'sent' then p_provider_message_id else provider_message_id end,
      last_error_code = case when p_status = 'failed' then left(coalesce(p_error_code, 'provider_error'), 80) else null end,
      available_at = case when p_status = 'failed'
        then now() + make_interval(mins => least(60, greatest(1, attempt_count * 5)))
        else available_at end,
      locked_at = null,
      updated_at = now()
  where order_id = p_order_id;
end;
$function$;

revoke all on function public.finish_citymarket_seller_whatsapp_notification(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.finish_citymarket_seller_whatsapp_notification(uuid, text, text, text)
  to service_role;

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
