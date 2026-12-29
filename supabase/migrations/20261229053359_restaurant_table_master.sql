begin;
-- Durable restaurant and table masters. No browser-only writes.
create table dm_private.restaurants (
 hotel_id uuid not null references dm_private.hotels(id),
 id uuid not null default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 100),
 floor text not null check(length(trim(floor)) between 1 and 100),
 notes text not null default '' check(length(notes)<=1000),
 primary key(hotel_id,id)
);
create unique index restaurants_name_unique on dm_private.restaurants(hotel_id,lower(name));
create table dm_private.restaurant_tables (
 hotel_id uuid not null,
 id uuid not null default gen_random_uuid(),
 restaurant_id uuid not null,
 name text not null check(length(trim(name)) between 1 and 100),
 capacity integer not null check(capacity between 1 and 1000),
 active boolean not null default true,
 notes text not null default '' check(length(notes)<=1000),
 primary key(hotel_id,id),
 foreign key(hotel_id,restaurant_id) references dm_private.restaurants(hotel_id,id)
);
create unique index restaurant_tables_name_unique on dm_private.restaurant_tables(hotel_id,restaurant_id,lower(name));
alter table dm_private.restaurants enable row level security;
alter table dm_private.restaurant_tables enable row level security;
revoke all on dm_private.restaurants,dm_private.restaurant_tables from public,anon,authenticated;
create function dm_private.restaurant_master_command(p_hotel uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare rid uuid; tid uuid; v_name text; v_floor text; v_notes text; v_capacity integer; v_active boolean;
begin
 -- Called only by the authenticated, per-hotel serialized core command wrapper.
 perform dm_private.core_permission(p_hotel,'rooms',case when p_action like '%.create' then 'create' else 'edit' end);
 v_name:=dm_private.core_text(p_input,'name',1,100);
 v_notes:=dm_private.core_text(p_input,'notes',0,1000,'');
 if p_action in ('restaurant.create','restaurant.edit') then
  perform dm_private.core_only_keys(p_input,array['id','name','floor','notes']);
  v_floor:=dm_private.core_text(p_input,'floor',1,100);
  if p_action='restaurant.create' then
   insert into dm_private.restaurants(hotel_id,name,floor,notes) values(p_hotel,v_name,v_floor,v_notes) returning id into rid;
  else
   rid:=dm_private.core_text(p_input,'id',36,36)::uuid;
   update dm_private.restaurants set name=v_name,floor=v_floor,notes=v_notes where hotel_id=p_hotel and id=rid;
   if not found then raise exception 'DM_VALIDATION:Restaurant not found. Refresh and try again.';end if;
  end if;
  return jsonb_build_object('id',rid);
 elsif p_action in ('table.create','table.edit') then
  perform dm_private.core_only_keys(p_input,array['id','name','capacity','active','notes','restaurantId','restaurantName','restaurantFloor']);
  v_capacity:=dm_private.core_int(p_input,'capacity',1,1000);
  if jsonb_typeof(p_input->'active') is distinct from 'boolean' then raise exception 'DM_VALIDATION:Select a table status.';end if;
  v_active:=(p_input->>'active')::boolean;
  if p_input ? 'restaurantId' then
   rid:=dm_private.core_text(p_input,'restaurantId',36,36)::uuid;
   if p_input ? 'restaurantName' or p_input ? 'restaurantFloor' then raise exception 'DM_VALIDATION:Select one restaurant.';end if;
   if not exists(select 1 from dm_private.restaurants where hotel_id=p_hotel and id=rid) then raise exception 'DM_VALIDATION:Restaurant not found. Refresh and try again.';end if;
  elsif p_action='table.create' then
   if exists(select 1 from dm_private.restaurants where hotel_id=p_hotel) then raise exception 'DM_VALIDATION:Restaurant list changed. Reopen Add Table.';end if;
   insert into dm_private.restaurants(hotel_id,name,floor) values(p_hotel,dm_private.core_text(p_input,'restaurantName',1,100),dm_private.core_text(p_input,'restaurantFloor',1,100)) returning id into rid;
  else raise exception 'DM_VALIDATION:Select a restaurant.';
  end if;
  if p_action='table.create' then
   insert into dm_private.restaurant_tables(hotel_id,restaurant_id,name,capacity,active,notes) values(p_hotel,rid,v_name,v_capacity,v_active,v_notes) returning id into tid;
  else
   tid:=dm_private.core_text(p_input,'id',36,36)::uuid;
   update dm_private.restaurant_tables set restaurant_id=rid,name=v_name,capacity=v_capacity,active=v_active,notes=v_notes where hotel_id=p_hotel and id=tid;
   if not found then raise exception 'DM_VALIDATION:Table not found. Refresh and try again.';end if;
  end if;
  return jsonb_build_object('id',tid,'restaurantId',rid);
 else raise exception 'Unknown restaurant command';end if;
exception when invalid_text_representation or numeric_value_out_of_range then
 raise exception 'DM_VALIDATION:Check the restaurant and table details.';
end $$;
revoke all on function dm_private.restaurant_master_command(uuid,text,jsonb) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION dm_private.workspace_data(p_hotel uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select dm_private.workspace_default() ||
 coalesce((select jsonb_object_agg(section,payload) from dm_private.workspace_sections where hotel_id=p_hotel and section not in ('rooms','guests','bookings','invoices','payments','nextId','roomAudit')),'{}'::jsonb)
 || jsonb_build_object(
 'reviewV22',coalesce((select payload from dm_private.workspace_sections where hotel_id=p_hotel and section='reviewV22'),'{}'::jsonb)||jsonb_build_object(
 'restaurantMasterConnected',true,
 'restaurants',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'floor',r.floor,'notes',r.notes) order by r.name,r.id) from dm_private.restaurants r where r.hotel_id=p_hotel),'[]'),
 'tables',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'restaurantId',t.restaurant_id,'name',t.name,'capacity',t.capacity,'active',t.active,'notes',t.notes) order by t.name,t.id) from dm_private.restaurant_tables t where t.hotel_id=p_hotel),'[]')),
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
 mod:=case split_part(p_action,'.',1) when 'restaurant' then 'rooms' when 'table' then 'rooms' when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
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

