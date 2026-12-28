create or replace function public.admin_storage_usage()
returns table (
  database_bytes bigint,
  database_limit_bytes bigint,
  storage_bytes bigint,
  storage_limit_bytes bigint,
  storage_objects bigint,
  database_percent numeric,
  storage_percent numeric,
  alert_level text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, storage
as $function$
declare
  v_database_bytes bigint;
  v_storage_bytes bigint;
  v_storage_objects bigint;
  v_database_percent numeric;
  v_storage_percent numeric;
  v_alert_level text;
begin
  if auth.uid() is null or not public.is_founder() then
    raise exception 'Founder access required'
      using errcode = '42501';
  end if;

  v_database_bytes := pg_database_size(current_database());

  select
    coalesce(sum(
      case
        when (o.metadata->>'size') ~ '^[0-9]+$'
          then (o.metadata->>'size')::bigint
        else 0
      end
    ), 0)::bigint,
    count(*)::bigint
  into v_storage_bytes, v_storage_objects
  from storage.objects as o;

  v_database_percent := round((v_database_bytes::numeric / 524288000) * 100, 2);
  v_storage_percent := round((v_storage_bytes::numeric / 1073741824) * 100, 2);

  v_alert_level := case
    when greatest(v_database_percent, v_storage_percent) >= 90 then 'critical'
    when greatest(v_database_percent, v_storage_percent) >= 80 then 'high'
    when greatest(v_database_percent, v_storage_percent) >= 70 then 'warning'
    else 'normal'
  end;

  return query select
    v_database_bytes,
    524288000::bigint,
    v_storage_bytes,
    1073741824::bigint,
    v_storage_objects,
    v_database_percent,
    v_storage_percent,
    v_alert_level;
end;
$function$;

revoke all on function public.admin_storage_usage() from public;
revoke all on function public.admin_storage_usage() from anon;
grant execute on function public.admin_storage_usage() to authenticated;
