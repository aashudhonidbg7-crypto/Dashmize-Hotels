begin;
create table dm_private.booking_uploads (
 hotel_id uuid not null references dm_private.hotels(id),id uuid not null,
 file_name text not null check(length(file_name) between 1 and 255),file_size bigint not null check(file_size between 1 and 10485760),
 mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),bulk boolean not null default false,
 status text not null default 'review' check(status in ('review','saved','discarded')),
 booking_ids jsonb not null default '[]',created_at timestamptz not null default now(),created_by uuid not null references auth.users(id),
 primary key(hotel_id,id)
);
create index booking_uploads_review on dm_private.booking_uploads(hotel_id,status,created_at);
alter table dm_private.booking_uploads enable row level security;
revoke all on dm_private.booking_uploads from public,anon,authenticated;
create function public.dm_booking_upload_register(p_hotel uuid,p_id uuid,p_name text,p_size bigint,p_type text,p_bulk boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 if not exists(select 1 from storage.objects where bucket_id='dashmize-private' and name=p_hotel::text||'/attachments/booking_'||p_id::text) then raise exception 'DM_VALIDATION:File was not uploaded.';end if;
 insert into dm_private.booking_uploads(hotel_id,id,file_name,file_size,mime_type,bulk,created_by) values(p_hotel,p_id,p_name,p_size,p_type,p_bulk,auth.uid());
end $$;
create function public.dm_booking_uploads(p_hotel uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 return coalesce((select jsonb_agg((to_jsonb(u)-'hotel_id'-'created_by')||jsonb_build_object('uploader',coalesce(p.full_name,'Hotel staff')) order by u.created_at desc) from dm_private.booking_uploads u left join dm_private.profiles p on p.user_id=u.created_by where u.hotel_id=p_hotel and u.status<>'discarded'),'[]');
end $$;
create function public.dm_booking_upload_discard(p_hotel uuid,p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 update dm_private.booking_uploads set status='discarded' where hotel_id=p_hotel and id=p_id and status='review';
 if not found then raise exception 'DM_VALIDATION:Document is no longer available for discard.';end if;
end $$;
revoke all on function public.dm_booking_upload_register(uuid,uuid,text,bigint,text,boolean),public.dm_booking_uploads(uuid),public.dm_booking_upload_discard(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dm_booking_upload_register(uuid,uuid,text,bigint,text,boolean),public.dm_booking_uploads(uuid),public.dm_booking_upload_discard(uuid,uuid) to authenticated;
create function dm_private.booking_document_review(p_hotel uuid,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare upload dm_private.booking_uploads; rowj jsonb; g jsonb; v jsonb; body jsonb; ids jsonb:='[]'; guest_id bigint;
begin
 perform dm_private.require_member(p_hotel,true);
 perform dm_private.core_only_keys(p,array['id','rows']);
 select * into upload from dm_private.booking_uploads where hotel_id=p_hotel and id=(p->>'id')::uuid and status='review' for update;
 if not found then raise exception 'DM_VALIDATION:Document is no longer available for review.';end if;
 if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 20 or (not upload.bulk and jsonb_array_length(p->'rows')<>1) then raise exception 'DM_VALIDATION:Review the correct number of booking rows.';end if;
 for rowj in select * from jsonb_array_elements(p->'rows') loop
  perform dm_private.core_only_keys(rowj,array['guestId','guest','roomId','checkIn','checkOut','numGuests']);
  guest_id:=dm_private.core_int(rowj,'guestId',0,9007199254740991,0);
  if guest_id=0 then
   g:=dm_private.core_ops(p_hotel,'guest.create',rowj->'guest');guest_id:=(g->>'id')::bigint;
  elsif rowj ? 'guest' then raise exception 'DM_VALIDATION:Choose an existing guest or create a new one.';end if;
  body:=(rowj-'guest'-'guestId')||jsonb_build_object('guestId',guest_id,'source','Walk-in');
  v:=dm_private.core_ops(p_hotel,'booking.create',body);
  ids:=ids||jsonb_build_array(v->'id');
 end loop;
 update dm_private.booking_uploads set status='saved',booking_ids=ids where hotel_id=p_hotel and id=upload.id;
 return jsonb_build_object('id',upload.id,'count',jsonb_array_length(ids),'bookings',ids);
end $$;
revoke all on function dm_private.booking_document_review(uuid,jsonb) from public,anon,authenticated;
-- Restore private storage writes only for the three supported document registers.
-- The owner must belong to the same hotel; registered and saved documents are immutable.
create policy dm_private_attachment_insert on storage.objects for insert to authenticated
 with check(bucket_id='dashmize-private' and dm_private.can_access_file(name) and name ~* '^[0-9a-f-]{36}/attachments/(booking|bill|kot)_[0-9a-f-]{36}$');
create function dm_private.can_discard_attachment(p_path text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare h uuid; k text; i uuid;
begin
 if not dm_private.can_access_file(p_path) or p_path !~* '^[0-9a-f-]{36}/attachments/(booking|bill|kot)_[0-9a-f-]{36}$' then return false;end if;
 h:=split_part(p_path,'/',1)::uuid;k:=split_part(split_part(p_path,'/',3),'_',1);i:=split_part(split_part(p_path,'/',3),'_',2)::uuid;
 return case k
 when 'booking' then not exists(select 1 from dm_private.booking_uploads where hotel_id=h and id=i and status<>'discarded')
 when 'bill' then not exists(select 1 from dm_private.ops_bill_uploads where hotel_id=h and id=i and status<>'discarded')
 when 'kot' then not exists(select 1 from dm_private.ops_kot_uploads where hotel_id=h and id=i and status<>'discarded')
 else false end;
end $$;
revoke all on function dm_private.can_discard_attachment(text) from public,anon,authenticated;
grant execute on function dm_private.can_discard_attachment(text) to authenticated;
create policy dm_private_attachment_delete on storage.objects for delete to authenticated
 using(bucket_id='dashmize-private' and dm_private.can_discard_attachment(name));
CREATE OR REPLACE FUNCTION public.dm_core_command(p_hotel uuid, p_request uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior dm_private.core_requests; result jsonb; rev bigint; mod text; act text; bid bigint; advance_amt bigint; input_hash text; bulk_row jsonb; bulk_count integer;
begin
 if p_request is null or p_action is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>30000 then raise exception 'Invalid command';end if;
 perform dm_private.require_member(p_hotel,false);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 -- Recheck after lock so a concurrent deactivation cannot authorize a later write.
 perform dm_private.require_member(p_hotel,false);
 mod:=case split_part(p_action,'.',1) when 'restaurant' then 'rooms' when 'table' then 'rooms' when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'bulk' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
 if p_action='document.review' then perform dm_private.require_member(p_hotel,true);
 elsif split_part(p_action,'.',1) in ('resource','banquet') then perform dm_private.resource_access(p_hotel,p_action);
 elsif p_action='tax.configure' then perform dm_private.require_member(p_hotel,true);
 elsif split_part(p_action,'.',1) in ('menu','fnb','vendor','expense','stock','purchase','gst','bank') then perform dm_private.ops_access(p_hotel,p_action);
 elsif mod is not null then perform dm_private.core_permission(p_hotel,mod,act);
 else raise exception 'Unknown command';end if;
 input_hash:=encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
 select * into prior from dm_private.core_requests where hotel_id=p_hotel and request_id=p_request;
 if found then
  if prior.actor_id<>auth.uid() or prior.action<>p_action or prior.input_sha256<>input_hash then raise exception 'Request ID already used' using errcode='23505';end if;
  return prior.result;
 end if;
 if p_action in ('booking.cancel','booking.edit') then
  bid:=dm_private.core_int(p_input,'id',1,9007199254740991);
  if dm_private.core_paid(p_hotel,bid)>0 then raise exception 'Reservation has receipts; correction or refund approval is required before editing or cancelling';end if;
 end if;
 if p_action in ('tax.configure','invoice.issue','payment.advance','payment.record') then result:=dm_private.core_finance(p_hotel,p_action,p_input);
 elsif p_action in ('room.bulk','guest.bulk') then
  perform dm_private.core_only_keys(p_input,array['rows']);
  if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter between 1 and 100 rows.';end if;
  bulk_count:=0;
  for bulk_row in select * from jsonb_array_elements(p_input->'rows') loop
    perform dm_private.core_ops(p_hotel,split_part(p_action,'.',1)||'.create',bulk_row);bulk_count:=bulk_count+1;
  end loop;
  result:=jsonb_build_object('count',bulk_count);
 elsif p_action='booking.create' then
  advance_amt:=dm_private.core_int(p_input,'advancePaise',0,1000000000000,0);
  if advance_amt=0 and (p_input ? 'advanceMode' or p_input ? 'advanceReference') then raise exception 'Advance details require a positive amount';end if;
  result:=dm_private.core_ops(p_hotel,p_action,p_input-'advancePaise'-'advanceMode'-'advanceReference');
  if advance_amt>0 then
   perform dm_private.core_finance(p_hotel,'payment.advance',jsonb_build_object('bookingId',result->'id','amountPaise',advance_amt,'mode',p_input->'advanceMode','reference',coalesce(p_input->'advanceReference','""'::jsonb)));
  end if;
 elsif split_part(p_action,'.',1) in ('menu','fnb','vendor','expense','stock','purchase','gst','bank') then result:=dm_private.ops_command(p_hotel,p_action,p_input);
 elsif p_action='document.review' then result:=dm_private.booking_document_review(p_hotel,p_input);
 elsif split_part(p_action,'.',1) in ('resource','banquet') then result:=dm_private.resource_command(p_hotel,p_action,p_input);
 elsif p_action in ('restaurant.create','restaurant.edit','table.create','table.edit') then result:=dm_private.restaurant_master_command(p_hotel,p_action,p_input);
 else result:=dm_private.core_ops(p_hotel,p_action,p_input);end if;
 if split_part(p_action,'.',1)='booking' and result ? 'id' then
  result:=result||jsonb_build_object('bookingReference',(select booking_reference from dm_private.core_bookings where hotel_id=p_hotel and id=(result->>'id')::bigint));
 end if;
 update dm_private.hotels set revision=revision+1 where id=p_hotel returning revision into rev;
 result:=result||jsonb_build_object('revision',rev);
 insert into dm_private.core_requests(hotel_id,request_id,actor_id,action,input_sha256,result) values(p_hotel,p_request,auth.uid(),p_action,input_hash,result);
 perform dm_private.audit(p_hotel,'core.'||p_action,jsonb_build_object('recordId',result->'id','requestId',p_request,'revision',rev));
 return result;
end $function$

;
commit;
