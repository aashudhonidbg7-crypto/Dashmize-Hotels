-- Release candidate. Verify on a separate UAT database before applying to production.
begin;
create table dm_private.excel_import_templates (
 hotel_id uuid not null references dm_private.hotels(id), kind text not null check(kind in ('booking','kot')),
 name text not null check(length(name) between 1 and 100), mapping jsonb not null check(jsonb_typeof(mapping)='object'),
 created_by uuid not null references auth.users(id), updated_at timestamptz not null default now(),
 primary key(hotel_id,kind,name)
);
create table dm_private.excel_import_refs (
 hotel_id uuid not null references dm_private.hotels(id), kind text not null check(kind in ('booking','kot')),
 source_system text not null, external_id text not null, record_id bigint not null,
 imported_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,kind,source_system,external_id)
);
alter table dm_private.excel_import_templates enable row level security;
alter table dm_private.excel_import_refs enable row level security;
revoke all on dm_private.excel_import_templates,dm_private.excel_import_refs from public,anon,authenticated;
create function public.dm_excel_templates(p_hotel uuid,p_kind text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_kind not in ('booking','kot') or p_kind is null then raise exception 'DM_VALIDATION:Choose an import type.';end if;
 perform dm_private.core_permission(p_hotel,case p_kind when 'booking' then 'bookings' else 'fnb' end,'create');
 return coalesce((select jsonb_agg(jsonb_build_object('name',name,'mapping',mapping) order by name) from dm_private.excel_import_templates where hotel_id=p_hotel and kind=p_kind),'[]'::jsonb);
end $$;
create function public.dm_excel_template_save(p_hotel uuid,p_kind text,p_name text,p_mapping jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_kind not in ('booking','kot') or p_kind is null then raise exception 'DM_VALIDATION:Choose an import type.';end if;
 perform dm_private.core_permission(p_hotel,case p_kind when 'booking' then 'bookings' else 'fnb' end,'create');
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.core_permission(p_hotel,case p_kind when 'booking' then 'bookings' else 'fnb' end,'create');
 if length(btrim(coalesce(p_name,''))) not between 1 and 100 or jsonb_typeof(p_mapping) is distinct from 'object' or octet_length(p_mapping::text)>10000
 or exists(select 1 from jsonb_each(p_mapping) x where x.key !~ '^[a-zA-Z][a-zA-Z0-9]{0,40}$' or jsonb_typeof(x.value)<>'string' or length(x.value#>>'{}')>200) then raise exception 'DM_VALIDATION:Invalid saved mapping.';end if;
 insert into dm_private.excel_import_templates(hotel_id,kind,name,mapping,created_by) values(p_hotel,p_kind,btrim(p_name),p_mapping,auth.uid())
 on conflict(hotel_id,kind,name) do update set mapping=excluded.mapping,updated_at=now(),created_by=auth.uid();
 perform dm_private.audit(p_hotel,'excel.template_save',jsonb_build_object('kind',p_kind,'name',p_name));
end $$;
revoke all on function public.dm_excel_templates(uuid,text),public.dm_excel_template_save(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.dm_excel_templates(uuid,text),public.dm_excel_template_save(uuid,text,text,jsonb) to authenticated;
-- The migration never backdates financial documents or treats completed prior POS sales as fresh orders.
create function dm_private.excel_import(p_hotel uuid,p_kind text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare source_name text; ext text; rowj jsonb; body jsonb; g jsonb; result jsonb; records jsonb:='[]'; n integer:=0; today date:=(now() at time zone 'Asia/Kolkata')::date; room_rate bigint; room_id bigint; guest_id bigint; guest_count bigint; linej jsonb; itemrow dm_private.ops_menu; configured_rate integer;
begin
 perform dm_private.core_permission(p_hotel,case p_kind when 'booking' then 'bookings' else 'fnb' end,'create');
 perform dm_private.core_only_keys(p,array['sourceSystem','rows']);
 source_name:=lower(dm_private.core_text(p,'sourceSystem',1,100));
 if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Import 1–100 bookings or KOT groups per batch.';end if;
 for rowj in select * from jsonb_array_elements(p->'rows') loop
  n:=n+1;ext:=dm_private.core_text(rowj,'externalId',1,100);
  if exists(select 1 from dm_private.excel_import_refs where hotel_id=p_hotel and kind=p_kind and source_system=source_name and external_id=lower(ext)) then raise exception 'DM_VALIDATION:Duplicate external reference at record %. Nothing imported.',n;end if;
  if p_kind='booking' then
   perform dm_private.core_only_keys(rowj,array['externalId','room','guest','checkIn','checkOut','numGuests','source','sourceRef','ratePaise','status']);
   if lower(dm_private.core_text(rowj,'status',1,30,'confirmed')) not in ('confirmed','reserved','booked') or dm_private.core_date(rowj,'checkIn')<today then raise exception 'DM_VALIDATION:Record % is a historical or non-confirmed booking. Migrate it separately; no room stays or bills were created.',n;end if;
   select r.id,r.rate_paise into room_id,room_rate from dm_private.core_rooms r where r.hotel_id=p_hotel and r.archived_at is null and lower(btrim(r.number))=lower(dm_private.core_text(rowj,'room',1,30));
   if room_id is null then raise exception 'DM_VALIDATION:Record %: room is not in Room Master.',n;end if;
   if rowj ? 'ratePaise' and dm_private.core_int(rowj,'ratePaise',1,1000000000)<>room_rate then raise exception 'DM_VALIDATION:Record %: imported nightly rate differs from Room Master.',n;end if;
   g:=rowj->'guest';perform dm_private.core_only_keys(g,array['name','mobile','email','address','city','state','district','idType','idLast4','gstin']);
   if dm_private.core_text(g,'mobile',1,16) !~ '^[+]?[0-9]{7,15}$' then raise exception 'DM_VALIDATION:Record %: enter a valid guest mobile.',n;end if;
   select count(*),min(x.id) into guest_count,guest_id from dm_private.core_guests x where x.hotel_id=p_hotel and x.archived_at is null and x.mobile=g->>'mobile';
   if guest_count>1 or guest_count=1 and not exists(select 1 from dm_private.core_guests x where x.hotel_id=p_hotel and x.id=guest_id and lower(btrim(x.name))=lower(dm_private.core_text(g,'name',1,160))) then raise exception 'DM_VALIDATION:Record %: guest mobile matches more than one guest or a different name. Review Guest Master.',n;end if;
   if guest_count=0 then result:=dm_private.core_ops(p_hotel,'guest.create',g);guest_id:=(result->>'id')::bigint;
   elsif exists(select 1 from dm_private.core_guests x where x.hotel_id=p_hotel and x.id=guest_id and ((coalesce(g->>'email','')<>'' and lower(x.email)<>lower(g->>'email')) or (coalesce(g->>'address','')<>'' and x.address<>g->>'address') or (coalesce(g->>'city','')<>'' and x.city<>g->>'city') or (coalesce(g->>'state','')<>'' and x.state<>g->>'state') or (coalesce(g->>'district','')<>'' and x.district<>g->>'district') or (coalesce(g->>'gstin','')<>'' and x.gstin<>upper(g->>'gstin')) or (coalesce(g->>'idType','')<>'' and x.id_type<>g->>'idType') or (coalesce(g->>'idLast4','')<>'' and x.id_last4<>g->>'idLast4'))) then raise exception 'DM_VALIDATION:Record %: guest details differ from Guest Master. Review before importing.',n;
   end if;
   body:=jsonb_build_object('roomId',room_id,'guestId',guest_id,'checkIn',rowj->'checkIn','checkOut',rowj->'checkOut','numGuests',dm_private.core_int(rowj,'numGuests',1,30,1),'source',dm_private.core_text(rowj,'source',1,60,'Walk-in'),'sourceRef',dm_private.core_text(rowj,'sourceRef',0,100,''));
   if body->>'source' in ('Booking.com','Agoda','OYO','MakeMyTrip') and body->>'sourceRef'='' then raise exception 'DM_VALIDATION:Record %: external OTA booking reference is required.',n;end if;
   result:=dm_private.core_ops(p_hotel,'booking.create',body);
  elsif p_kind='kot' then
   perform dm_private.core_only_keys(rowj,array['externalId','date','status','label','bookingReference','items']);
   if dm_private.core_date(rowj,'date')<>today or lower(dm_private.core_text(rowj,'status',1,30,'pending')) not in ('pending','new','open') then raise exception 'DM_VALIDATION:KOT % is not a current pending order. Prior or billed sales require separate historical migration.',n;end if;
   guest_id:=0;
   if coalesce(rowj->>'bookingReference','')<>'' then
    select b.id into guest_id from dm_private.core_bookings b where b.hotel_id=p_hotel and b.booking_reference=rowj->>'bookingReference' and b.status='checked_in';
    if guest_id is null then raise exception 'DM_VALIDATION:KOT %: select an existing checked-in booking reference.',n;end if;
   end if;
   if jsonb_typeof(rowj->'items') is distinct from 'array' or jsonb_array_length(rowj->'items') not between 1 and 30 then raise exception 'DM_VALIDATION:KOT %: use 1–30 item lines.',n;end if;
   body:='[]';configured_rate:=dm_private.food_gst_rate(p_hotel);
   for linej in select * from jsonb_array_elements(rowj->'items') loop
    perform dm_private.core_only_keys(linej,array['name','qty','ratePaise','taxBps']);
    select * into itemrow from dm_private.ops_menu x where x.hotel_id=p_hotel and x.active and lower(btrim(x.name))=lower(dm_private.core_text(linej,'name',1,160));
    if not found then raise exception 'DM_VALIDATION:KOT %: an item is missing from Menu Master.',n;end if;
    if linej ? 'ratePaise' and dm_private.core_int(linej,'ratePaise',1,1000000000)<>itemrow.price_paise or linej ? 'taxBps' and dm_private.core_int(linej,'taxBps',0,10000)<>coalesce(configured_rate,itemrow.tax_bps) then raise exception 'DM_VALIDATION:KOT %: rate or GST differs from the current menu; no KOTs imported.',n;end if;
    body:=body||jsonb_build_array(jsonb_build_object('menuId',itemrow.id,'qty',dm_private.core_int(linej,'qty',1,999)));
   end loop;
   result:=dm_private.ops_command(p_hotel,'fnb.create',jsonb_build_object('bookingId',guest_id,'label',dm_private.core_text(rowj,'label',0,100,''),'items',body));
  else raise exception 'Unknown import type';end if;
  insert into dm_private.excel_import_refs(hotel_id,kind,source_system,external_id,record_id,created_by) values(p_hotel,p_kind,source_name,lower(ext),(result->>'id')::bigint,auth.uid());
  records:=records||jsonb_build_array(jsonb_build_object('externalId',ext,'id',result->'id'));
 end loop;
 return jsonb_build_object('count',n,'records',records);
end $$;
revoke all on function dm_private.excel_import(uuid,text,jsonb) from public,anon,authenticated;


-- Additional guest identity details are masked and stored separately from the legacy name list.
create table dm_private.booking_guest_details (
 hotel_id uuid not null, booking_id bigint not null, slot int not null check(slot between 2 and 30),
 name text not null check(length(name) between 1 and 160),
 mobile text not null default '' check(mobile='' or mobile ~ '^[+]?[0-9]{7,15}$'),
 address text not null default '' check(length(address)<=300),
 id_type text not null default '' check(length(id_type)<=40),
 id_last4 text not null default '' check(id_last4='' or id_last4 ~ '^[A-Za-z0-9]{4}$'),
 primary key(hotel_id,booking_id,slot),
 foreign key(hotel_id,booking_id) references dm_private.core_bookings(hotel_id,id)
);
alter table dm_private.booking_guest_details enable row level security;
revoke all on dm_private.booking_guest_details from public,anon,authenticated;
create function public.dm_booking_guest_details(p_hotel uuid,p_booking bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.core_permission(p_hotel,'bookings','view');
 if not exists(select 1 from dm_private.core_bookings b where b.hotel_id=p_hotel and b.id=p_booking) then raise exception 'DM_VALIDATION:Booking not found.';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('slot',slot,'name',name,'mobile',mobile,'address',address,'idType',id_type,'idLast4',id_last4) order by slot) from dm_private.booking_guest_details where hotel_id=p_hotel and booking_id=p_booking),'[]');
end $$;
create function dm_private.replace_booking_guest_details(p_hotel uuid,p_booking bigint,p jsonb) returns void
language plpgsql set search_path='' as $$
declare r jsonb; n int; names jsonb; collected jsonb:='[]'; pos int; last4 text; idtype text;
begin
 select num_guests,additional_guests into n,names from dm_private.core_bookings where hotel_id=p_hotel and id=p_booking;
 if not found or jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p)>n-1 then raise exception 'DM_VALIDATION:Review additional guest details.';end if;
 delete from dm_private.booking_guest_details where hotel_id=p_hotel and booking_id=p_booking;
 for r in select value from jsonb_array_elements(p) order by (value->>'slot')::int loop
  perform dm_private.core_only_keys(r,array['slot','name','mobile','address','idType','idLast4']);
  pos:=dm_private.core_int(r,'slot',2,n);last4:=dm_private.core_text(r,'idLast4',0,4,'');idtype:=dm_private.core_text(r,'idType',0,40,'');
  if last4<>'' and (last4!~'^[A-Za-z0-9]{4}$' or idtype='') then raise exception 'DM_VALIDATION:Select ID type and only the last four ID characters.';end if;
  if exists(select 1 from dm_private.booking_guest_details where hotel_id=p_hotel and booking_id=p_booking and slot=pos) then raise exception 'DM_VALIDATION:Additional guest slot is repeated.';end if;
  insert into dm_private.booking_guest_details(hotel_id,booking_id,slot,name,mobile,address,id_type,id_last4)
  values(p_hotel,p_booking,pos,dm_private.core_text(r,'name',1,160),dm_private.core_text(r,'mobile',0,16,''),dm_private.core_text(r,'address',0,300,''),idtype,last4);
  collected:=collected||jsonb_build_array(dm_private.core_text(r,'name',1,160));
 end loop;
 if collected<>names then raise exception 'DM_VALIDATION:Additional guest names do not match the booking.';end if;
end $$;
revoke all on function public.dm_booking_guest_details(uuid,bigint),dm_private.replace_booking_guest_details(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.dm_booking_guest_details(uuid,bigint) to authenticated;

-- Booking charges: explicit owner configuration, server-side calculation and per-booking snapshot.
create table dm_private.booking_charge_policy (
 hotel_id uuid primary key references dm_private.hotels(id),
 version uuid not null default gen_random_uuid(),
 included_guests int not null check(included_guests between 1 and 30),
 extra_paise bigint not null check(extra_paise between 0 and 1000000000),
 extra_basis text not null check(extra_basis in ('stay','night')),
 early_paise bigint not null check(early_paise between 0 and 1000000000),
 cutoff text not null check(cutoff ~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$')
);
create table dm_private.booking_charge_snapshot (
 hotel_id uuid not null, booking_id bigint not null, policy jsonb not null, arrival_time text not null default '',
 primary key(hotel_id,booking_id), foreign key(hotel_id,booking_id) references dm_private.core_bookings(hotel_id,id)
);
alter table dm_private.booking_charge_policy enable row level security;
alter table dm_private.booking_charge_snapshot enable row level security;
revoke all on dm_private.booking_charge_policy,dm_private.booking_charge_snapshot from public,anon,authenticated;
create function public.dm_booking_charge_policy(p_hotel uuid,p_booking bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform dm_private.core_permission(p_hotel,'bookings','view');
 if p_booking is not null then
  select policy||jsonb_build_object('arrivalTime',arrival_time) into result from dm_private.booking_charge_snapshot where hotel_id=p_hotel and booking_id=p_booking;
 else
  select to_jsonb(p)-'hotel_id' into result from dm_private.booking_charge_policy p where hotel_id=p_hotel;
 end if;
 return result;
end $$;
create function public.dm_booking_charge_policy_save(p_hotel uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 perform dm_private.core_only_keys(p,array['includedGuests','extraPaise','extraBasis','earlyPaise','cutoff']);
 insert into dm_private.booking_charge_policy(hotel_id,included_guests,extra_paise,extra_basis,early_paise,cutoff)
 values(p_hotel,dm_private.core_int(p,'includedGuests',1,30),dm_private.core_int(p,'extraPaise',0,1000000000),dm_private.core_text(p,'extraBasis',4,5),dm_private.core_int(p,'earlyPaise',0,1000000000),dm_private.core_text(p,'cutoff',5,5))
 on conflict(hotel_id) do update set included_guests=excluded.included_guests,extra_paise=excluded.extra_paise,extra_basis=excluded.extra_basis,early_paise=excluded.early_paise,cutoff=excluded.cutoff,version=gen_random_uuid()
 returning to_jsonb(booking_charge_policy)-'hotel_id' into result;
 perform dm_private.audit(p_hotel,'booking.charge_policy',result);
 return result;
end $$;
create function dm_private.booking_charge_input(p_hotel uuid,p_action text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare cfg jsonb; arrival text; early bigint; extra bigint; n bigint; nights int; bid bigint;
begin
 if p_action='booking.edit' then
  bid:=dm_private.core_int(p,'id',1,9007199254740991);select policy into cfg from dm_private.booking_charge_snapshot where hotel_id=p_hotel and booking_id=bid;
 else select to_jsonb(x)-'hotel_id' into cfg from dm_private.booking_charge_policy x where hotel_id=p_hotel;end if;
 if cfg is null then return jsonb_build_object('body',p-'chargePolicyVersion'-'arrivalTime','policy',null);end if;
 if coalesce(p->>'chargePolicyVersion','')<>cfg->>'version' then raise exception 'DM_VALIDATION:Booking charge settings changed. Reopen the booking to review the updated charges.';end if;
 arrival:=dm_private.core_text(p,'arrivalTime',0,5,'');
 if arrival<>'' and arrival !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'DM_VALIDATION:Select a valid planned arrival time.';end if;
 n:=dm_private.core_int(p,'numGuests',1,30,1);nights:=dm_private.core_date(p,'checkOut')-dm_private.core_date(p,'checkIn');
 if nights not between 1 and 365 then raise exception 'DM_VALIDATION:Select valid booking dates.';end if;
 extra:=greatest(0,n-(cfg->>'included_guests')::int)*(cfg->>'extra_paise')::bigint*(case when cfg->>'extra_basis'='night' then nights else 1 end);
 early:=case when arrival<>'' and arrival<cfg->>'cutoff' then (cfg->>'early_paise')::bigint else 0 end;
 if extra>1000000000 or early>1000000000 then raise exception 'DM_VALIDATION:Calculated charge exceeds the supported amount.';end if;
 if dm_private.core_int(p,'extraPaise',0,1000000000,0)<>extra or dm_private.core_int(p,'earlyPaise',0,1000000000,0)<>early then raise exception 'DM_VALIDATION:Booking charge preview changed. Review the updated charges before saving.';end if;
 return jsonb_build_object('body',(p-'chargePolicyVersion'-'arrivalTime')||jsonb_build_object('extraPaise',extra,'earlyPaise',early),'policy',cfg,'arrivalTime',arrival);
end $$;
revoke all on function public.dm_booking_charge_policy(uuid,bigint),public.dm_booking_charge_policy_save(uuid,jsonb),dm_private.booking_charge_input(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.dm_booking_charge_policy(uuid,bigint),public.dm_booking_charge_policy_save(uuid,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION public.dm_core_command(p_hotel uuid, p_request uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior dm_private.core_requests; result jsonb; rev bigint; mod text; act text; bid bigint; advance_amt bigint; input_hash text; bulk_row jsonb; bulk_count integer; charge_input jsonb;
begin
 if p_request is null or p_action is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>30000 then raise exception 'Invalid command';end if;
 perform dm_private.require_member(p_hotel,false);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 -- Recheck after lock so a concurrent deactivation cannot authorize a later write.
 perform dm_private.require_member(p_hotel,false);
 mod:=case split_part(p_action,'.',1) when 'restaurant' then 'rooms' when 'table' then 'rooms' when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'bulk' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
 if p_action in ('booking.excel_import','fnb.excel_import') then perform dm_private.core_permission(p_hotel,case p_action when 'booking.excel_import' then 'bookings' else 'fnb' end,'create');
 elsif p_action in ('restaurant.bulk','table.bulk','banquet.bulk') then perform dm_private.core_permission(p_hotel,'rooms','create');
 elsif p_action='document.review' then perform dm_private.require_member(p_hotel,true);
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
 if p_action in ('booking.excel_import','fnb.excel_import') then result:=dm_private.excel_import(p_hotel,case p_action when 'booking.excel_import' then 'booking' else 'kot' end,p_input);
 elsif p_action in ('tax.configure','invoice.issue','payment.advance','payment.record') then result:=dm_private.core_finance(p_hotel,p_action,p_input);
 elsif p_action in ('room.bulk','guest.bulk') then
  perform dm_private.core_only_keys(p_input,array['rows']);
  if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter between 1 and 100 rows.';end if;
  bulk_count:=0;
  for bulk_row in select * from jsonb_array_elements(p_input->'rows') loop
    perform dm_private.core_ops(p_hotel,split_part(p_action,'.',1)||'.create',bulk_row);bulk_count:=bulk_count+1;
  end loop;
  result:=jsonb_build_object('count',bulk_count);
 elsif p_action in ('restaurant.bulk','table.bulk','banquet.bulk') then
  perform dm_private.core_only_keys(p_input,array['rows']);
  if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter between 1 and 100 rows.';end if;
  bulk_count:=0;
  for bulk_row in select * from jsonb_array_elements(p_input->'rows') loop
   if p_action='banquet.bulk' then perform dm_private.resource_command(p_hotel,'banquet.create',bulk_row);
   else perform dm_private.restaurant_master_command(p_hotel,split_part(p_action,'.',1)||'.create',bulk_row);end if;
   bulk_count:=bulk_count+1;
  end loop;
  result:=jsonb_build_object('count',bulk_count);
 elsif p_action='booking.create' then
  advance_amt:=dm_private.core_int(p_input,'advancePaise',0,1000000000000,0);
  if advance_amt=0 and (p_input ? 'advanceMode' or p_input ? 'advanceReference') then raise exception 'Advance details require a positive amount';end if;
  charge_input:=dm_private.booking_charge_input(p_hotel,p_action,p_input-'advancePaise'-'advanceMode'-'advanceReference'-'guestDetails');
  result:=dm_private.core_ops(p_hotel,p_action,charge_input->'body');
  if advance_amt>0 then
   perform dm_private.core_finance(p_hotel,'payment.advance',jsonb_build_object('bookingId',result->'id','amountPaise',advance_amt,'mode',p_input->'advanceMode','reference',coalesce(p_input->'advanceReference','""'::jsonb)));
  end if;
 elsif p_action='booking.edit' then
  if not (p_input ? 'guestDetails') and exists(select 1 from dm_private.booking_guest_details where hotel_id=p_hotel and booking_id=bid) then raise exception 'DM_VALIDATION:Reload Dashmize before editing companion guest details.';end if;
  charge_input:=dm_private.booking_charge_input(p_hotel,p_action,p_input-'guestDetails');result:=dm_private.core_ops(p_hotel,p_action,charge_input->'body');
 elsif split_part(p_action,'.',1) in ('menu','fnb','vendor','expense','stock','purchase','gst','bank') then result:=dm_private.ops_command(p_hotel,p_action,p_input);
 elsif p_action='document.review' then result:=dm_private.booking_document_review(p_hotel,p_input);
 elsif split_part(p_action,'.',1) in ('resource','banquet') then result:=dm_private.resource_command(p_hotel,p_action,p_input);
 elsif p_action in ('restaurant.create','restaurant.edit','table.create','table.edit') then result:=dm_private.restaurant_master_command(p_hotel,p_action,p_input);
 else result:=dm_private.core_ops(p_hotel,p_action,p_input);end if;
 if p_action in ('booking.create','booking.edit') and charge_input->'policy' is not null and charge_input->'policy'<>'null'::jsonb then
  insert into dm_private.booking_charge_snapshot(hotel_id,booking_id,policy,arrival_time) values(p_hotel,(result->>'id')::bigint,charge_input->'policy',coalesce(charge_input->>'arrivalTime','')) on conflict(hotel_id,booking_id) do update set arrival_time=excluded.arrival_time;
 end if;
 if p_action in ('booking.create','booking.edit') and p_input ? 'guestDetails' then perform dm_private.replace_booking_guest_details(p_hotel,(result->>'id')::bigint,p_input->'guestDetails');end if;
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

