begin;
-- Customer-facing, immutable booking references. Internal booking primary keys and OTA references stay unchanged.
alter table dm_private.core_bookings add column booking_reference text;
update dm_private.core_bookings set booking_reference='BK-'||lpad(id::text,greatest(6,length(id::text)),'0');
alter table dm_private.core_bookings alter column booking_reference set not null;
alter table dm_private.core_bookings add constraint core_booking_reference_unique unique(hotel_id,booking_reference);
create table dm_private.booking_numbering (
 hotel_id uuid primary key references dm_private.hotels(id),
 prefix text not null default 'BK-' check(prefix ~ '^[A-Z0-9][A-Z0-9/_-]{0,23}[-/_]$'),
 digits integer not null default 6 check(digits between 3 and 10),
 next_number bigint not null default 1 check(next_number between 1 and 1000000000000)
);
alter table dm_private.booking_numbering enable row level security;
revoke all on dm_private.booking_numbering from public,anon,authenticated;
insert into dm_private.booking_numbering(hotel_id,next_number)
select hotel_id,max(id)+1 from dm_private.core_bookings group by hotel_id;
create function dm_private.format_booking_reference(p_prefix text,p_digits integer,p_number bigint) returns text
language sql immutable strict set search_path='' as $$
 select p_prefix||lpad(p_number::text,greatest(p_digits,length(p_number::text)),'0')
$$;
revoke all on function dm_private.format_booking_reference(text,integer,bigint) from public,anon,authenticated;
create function dm_private.assign_booking_reference() returns trigger
language plpgsql set search_path='' as $$
declare cfg dm_private.booking_numbering;
begin
 if tg_op='UPDATE' then
  if new.booking_reference is distinct from old.booking_reference then raise exception 'Booking ID cannot be changed'; end if;
  return new;
 end if;
 insert into dm_private.booking_numbering as n(hotel_id,next_number) values(new.hotel_id,2)
 on conflict(hotel_id) do update set next_number=n.next_number+1
 returning * into cfg;
 new.booking_reference:=dm_private.format_booking_reference(cfg.prefix,cfg.digits,cfg.next_number-1);
 return new;
end $$;
revoke all on function dm_private.assign_booking_reference() from public,anon,authenticated;
create trigger dm_booking_reference_assign before insert or update of booking_reference on dm_private.core_bookings
for each row execute function dm_private.assign_booking_reference();
create function public.dm_get_booking_numbering(p_hotel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cfg dm_private.booking_numbering;
begin
 perform dm_private.require_member(p_hotel,true);
 select * into cfg from dm_private.booking_numbering where hotel_id=p_hotel;
 return jsonb_build_object('prefix',coalesce(cfg.prefix,'BK-'),'digits',coalesce(cfg.digits,6),'nextNumber',coalesce(cfg.next_number,1),'preview',dm_private.format_booking_reference(coalesce(cfg.prefix,'BK-'),coalesce(cfg.digits,6),coalesce(cfg.next_number,1)));
end $$;
create function public.dm_set_booking_numbering(p_hotel uuid,p_prefix text,p_digits integer,p_next_number bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg dm_private.booking_numbering;
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 p_prefix:=upper(btrim(p_prefix));
 if p_prefix is null or p_prefix !~ '^[A-Z0-9][A-Z0-9/_-]{0,23}[-/_]$' or p_digits is null or p_digits not between 3 and 10 or p_next_number is null or p_next_number not between 1 and 999999999999 then
  raise exception 'DM_VALIDATION:Enter a prefix ending in -, / or _, 3 to 10 digits and a valid next number.';
 end if;
 insert into dm_private.booking_numbering(hotel_id) values(p_hotel) on conflict do nothing;
 select * into cfg from dm_private.booking_numbering where hotel_id=p_hotel for update;
 if p_next_number<cfg.next_number then raise exception 'DM_VALIDATION:Next booking number cannot be lower than the current sequence. Reopen settings and try again.'; end if;
 update dm_private.booking_numbering set prefix=p_prefix,digits=p_digits,next_number=p_next_number where hotel_id=p_hotel;
 perform dm_private.audit(p_hotel,'booking.numbering.updated',jsonb_build_object('prefix',p_prefix,'digits',p_digits,'nextNumber',p_next_number));
 return public.dm_get_booking_numbering(p_hotel);
end $$;
revoke all on function public.dm_get_booking_numbering(uuid), public.dm_set_booking_numbering(uuid,text,integer,bigint) from public,anon,authenticated;
grant execute on function public.dm_get_booking_numbering(uuid), public.dm_set_booking_numbering(uuid,text,integer,bigint) to authenticated;

CREATE OR REPLACE FUNCTION dm_private.workspace_data(p_hotel uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select dm_private.workspace_default() ||
 coalesce((select jsonb_object_agg(section,payload) from dm_private.workspace_sections where hotel_id=p_hotel and section not in ('rooms','guests','bookings','invoices','payments','nextId','roomAudit')),'{}'::jsonb)
 || jsonb_build_object(
 'settings',coalesce((select payload from dm_private.workspace_sections where hotel_id=p_hotel and section='settings'),'{}')||jsonb_build_object('legalName',(select legal_name from dm_private.hotels where id=p_hotel)),
 'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate_paise::numeric/100,'floor',r.floor,'details',r.details,'status',case when r.archived_at is not null then 'maintenance' else r.status end,'archived',r.archived_at is not null) order by r.id) from dm_private.core_rooms r where r.hotel_id=p_hotel),'[]'),
 'guests',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'mobile',g.mobile,'email',g.email,'address',g.address,'city',g.city,'state',g.state,'district',g.district,'idType',g.id_type,'idNum',case when g.id_last4='' then '' else '****'||g.id_last4 end,'gstin',g.gstin,'createdAt',g.created_at,'archived',g.archived_at is not null) order by g.id) from dm_private.core_guests g where g.hotel_id=p_hotel),'[]'),
 'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'bookingReference',b.booking_reference,'guestId',b.guest_id,'roomId',b.room_id,'source',b.source,'sourceBookingId',b.source_ref,'checkIn',b.check_in,'checkOut',b.check_out,'numGuests',b.num_guests,'rate',b.rate_paise::numeric/100,'extraPersonCharge',b.extra_paise::numeric/100,'earlyMorningCharge',b.early_paise::numeric/100,'status',b.status,'actualCheckIn',b.actual_check_in,'actualCheckOut',b.actual_check_out,'gstApplicable',coalesce((select enabled from dm_private.core_tax_policy where hotel_id=p_hotel),false),'advanceAmount',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=b.id and kind='advance'),'advancePaymentMode','Cash','additionalGuests',coalesce((select jsonb_agg(jsonb_build_object('name',x#>>'{}','idNum','','address','')) from jsonb_array_elements(b.additional_guests) x),'[]')) order by b.id) from dm_private.core_bookings b where b.hotel_id=p_hotel),'[]'),
 'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'bookingId',i.booking_id,'invoiceNumber',i.invoice_no,'date',i.issue_date,'guestName',i.guest_snapshot->>'name','guestAddress',i.guest_snapshot->>'address','guestGSTIN',i.guest_snapshot->>'gstin','roomNumber',i.room_number,'checkIn',i.check_in,'checkOut',i.check_out,'nights',i.nights,'packs',i.packs,'roomCharges',i.room_paise::numeric/100,'extraCharges',i.extra_paise::numeric/100,'discount',i.discount_paise::numeric/100,'laundry',0,'taxable',i.taxable_paise::numeric/100,'roomTax',(i.cgst_paise+i.sgst_paise-i.fnb_tax_paise)::numeric/100,'fnbTax',i.fnb_tax_paise::numeric/100,'roomGSTRate',i.tax_bps::numeric/100,'cgst',i.cgst_paise::numeric/100,'sgst',i.sgst_paise::numeric/100,'igst',0,'total',i.total_paise::numeric/100,'advancePaid',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id and kind='advance'),'outstanding',(i.total_paise-dm_private.core_paid(p_hotel,i.booking_id))::numeric/100,'paymentMode',coalesce((select mode from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id order by id desc limit 1),'Not specified'),'fnbItems',i.fnb_snapshot,'otherCharges','[]'::jsonb,'hotelSnapshot',i.hotel_snapshot,'placeOfSupplyCode',i.hotel_snapshot->>'propertyStateCode') order by i.id) from dm_private.core_invoice i where i.hotel_id=p_hotel),'[]'),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'bookingId',r.booking_id,'invoiceId',r.invoice_id,'amount',r.amount_paise::numeric/100,'type',case when r.kind='advance' then 'advance' else 'final' end,'mode',r.mode,'reference',r.reference,'date',(r.recorded_at at time zone 'Asia/Kolkata')::date,'verification','manual') order by r.id) from dm_private.core_receipts r where r.hotel_id=p_hotel),'[]')
 );
$function$
;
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
 mod:=case split_part(p_action,'.',1) when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'bulk' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
 if p_action='tax.configure' then perform dm_private.require_member(p_hotel,true);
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

