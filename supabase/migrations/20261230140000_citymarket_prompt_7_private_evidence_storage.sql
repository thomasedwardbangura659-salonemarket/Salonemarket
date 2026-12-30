-- CITYMarket Prompt 7: private dispute evidence Storage.
-- Evidence files are visible only to the buyer, seller and authorised order-management admins.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'citymarket-dispute-evidence',
  'citymarket-dispute-evidence',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf','text/plain']
)
on conflict(id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "citymarket_dispute_evidence_participant_read" on storage.objects;
create policy "citymarket_dispute_evidence_participant_read"
on storage.objects for select to authenticated
using(
  bucket_id='citymarket-dispute-evidence'
  and exists(
    select 1 from public.order_disputes d
    where d.id::text=split_part(name,'/',1)
      and (d.buyer_id=auth.uid() or d.seller_id=auth.uid()
        or public.has_admin_permission('order_management'))
  )
);

drop policy if exists "citymarket_dispute_evidence_participant_insert" on storage.objects;
create policy "citymarket_dispute_evidence_participant_insert"
on storage.objects for insert to authenticated
with check(
  bucket_id='citymarket-dispute-evidence'
  and split_part(name,'/',2)=auth.uid()::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(jpg|jpeg|png|webp|pdf|txt)$'
  and exists(
    select 1 from public.order_disputes d
    where d.id::text=split_part(name,'/',1)
      and (d.buyer_id=auth.uid() or d.seller_id=auth.uid()
        or public.has_admin_permission('order_management'))
      and d.status not in ('resolved_buyer','resolved_seller','refund_approved',
        'return_required','replacement_approved','rejected','closed')
  )
);

-- Evidence metadata can only reference a completed object in the private bucket.
create or replace function public.order_dispute_add_evidence(
  p_dispute_id uuid,p_evidence_kind text,p_storage_path text,p_description text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_dispute public.order_disputes%rowtype; v_id uuid;
begin
  if v_uid is null or public.account_is_suspended(v_uid) then
    raise exception 'Not authorised.' using errcode='42501';
  end if;
  select * into v_dispute from public.order_disputes where id=p_dispute_id for update;
  if not found or (v_uid not in (v_dispute.buyer_id,v_dispute.seller_id)
      and not public.has_admin_permission('order_management')) then
    raise exception 'Dispute not found.' using errcode='P0002';
  end if;
  if v_dispute.status in ('resolved_buyer','resolved_seller','refund_approved',
       'return_required','replacement_approved','rejected','closed')
     or p_evidence_kind not in ('product_photo','delivery_photo','message','order_record','seller_description','other')
     or p_storage_path is null
     or p_storage_path !~ ('^'||p_dispute_id::text||'/'||v_uid::text||'/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(jpg|jpeg|png|webp|pdf|txt)$') then
    raise exception 'Invalid or closed dispute evidence path.' using errcode='22023';
  end if;
  if not exists(select 1 from storage.objects o
      where o.bucket_id='citymarket-dispute-evidence' and o.name=p_storage_path) then
    raise exception 'Upload the evidence file before registering its metadata.' using errcode='P0002';
  end if;
  insert into public.order_dispute_evidence(
    dispute_id,uploaded_by,evidence_kind,storage_bucket,storage_path,description
  ) values(
    p_dispute_id,v_uid,p_evidence_kind,'citymarket-dispute-evidence',
    p_storage_path,nullif(btrim(p_description),'')
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.order_dispute_add_evidence(uuid,text,text,text) from public,anon;
grant execute on function public.order_dispute_add_evidence(uuid,text,text,text) to authenticated;

comment on table public.order_dispute_evidence is
  'Private dispute evidence metadata. Files are stored in the non-public citymarket-dispute-evidence bucket and are accessible only to case participants and authorised order-management administrators.';
