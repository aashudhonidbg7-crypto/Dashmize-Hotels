-- Current fiscal-year stay dates, with explicit historical completion.
-- Existing live check-in/out timestamps retain their meaning. Historical stays
-- have unknown actual timestamps, an audit event, and no room-status change.
alter table dm_private.core_bookings add column if not exists historical_completion boolean not null default false;
alter table dm_private.core_bookings drop constraint core_bookings_check1;
alter table dm_private.core_bookings add constraint core_bookings_check1 check (
 (not historical_completion and (
 (status in ('confirmed','cancelled') and actual_check_in is null and actual_check_out is null)
 or (status='checked_in' and actual_check_in is not null and actual_check_out is null)
 or (status='checked_out' and actual_check_in is not null and actual_check_out is not null and actual_check_out>=actual_check_in)))
 or (historical_completion and status='checked_out' and actual_check_in is null and actual_check_out is null)
);
CREATE OR REPLACE FUNCTION dm_private.core_ops(p_hotel uuid, p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i bigint; r bigint; g bigint; a date; z date; n integer; guest_names jsonb; v_room dm_private.core_rooms; b dm_private.core_bookings; fmt text; v_now timestamptz:=clock_timestamp(); local_day date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 case p_action
 when 'room.create','room.edit' then
  perform dm_private.core_permission(p_hotel,'rooms',case when p_action='room.create' then 'create' else 'edit' end);
  perform dm_private.core_only_keys(p,array['id','number','type','ratePaise','floor','details']);
  if p_action='room.create' then
   if p ? 'id' then raise exception 'IDs are allocated by the server';end if;
   insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor,details) values
   (p_hotel,dm_private.core_text(p,'number',1,30),dm_private.core_text(p,'type',1,80),dm_private.core_int(p,'ratePaise',1,1000000000),dm_private.core_int(p,'floor',0,200,1),dm_private.core_text(p,'details',0,1000,'')) returning id into i;
  else
   i:=dm_private.core_int(p,'id',1,9007199254740991);
   update dm_private.core_rooms set number=dm_private.core_text(p,'number',1,30),room_type=dm_private.core_text(p,'type',1,80),rate_paise=dm_private.core_int(p,'ratePaise',1,1000000000),floor=dm_private.core_int(p,'floor',0,200,1),details=dm_private.core_text(p,'details',0,1000,''),updated_at=v_now
   where hotel_id=p_hotel and id=i and archived_at is null;
   if not found then raise exception 'Room not found';end if;
  end if;
 when 'room.archive','room.status' then
  perform dm_private.core_permission(p_hotel,'rooms',case when p_action='room.archive' then 'delete' else 'edit' end);
  perform dm_private.core_only_keys(p,case when p_action='room.archive' then array['id'] else array['id','status'] end);
  i:=dm_private.core_int(p,'id',1,9007199254740991);
  select * into v_room from dm_private.core_rooms where hotel_id=p_hotel and id=i and archived_at is null for update;
  if not found then raise exception 'Room not found';end if;
  if p_action='room.archive' then
   if exists(select 1 from dm_private.core_bookings where hotel_id=p_hotel and room_id=i and status in ('confirmed','checked_in')) then raise exception 'Room has active reservations';end if;
   update dm_private.core_rooms set archived_at=v_now,updated_at=v_now where hotel_id=p_hotel and id=i;
  else
   fmt:=dm_private.core_text(p,'status',1,20);
   if fmt not in ('vacant','cleaning','maintenance') then raise exception 'Occupied status requires a check-in';end if;
   if v_room.status='occupied' or exists(select 1 from dm_private.core_bookings where hotel_id=p_hotel and room_id=i and status='checked_in') then raise exception 'Check out the guest before changing room status';end if;
   update dm_private.core_rooms set status=fmt,updated_at=v_now where hotel_id=p_hotel and id=i;
  end if;
 when 'guest.create','guest.edit' then
  perform dm_private.core_permission(p_hotel,'guests',case when p_action='guest.create' then 'create' else 'edit' end);
  perform dm_private.core_only_keys(p,array['id','name','mobile','email','address','city','state','district','idType','idLast4','gstin']);
  if p_action='guest.create' then
   if p ? 'id' then raise exception 'IDs are allocated by the server';end if;
   insert into dm_private.core_guests(hotel_id,name,mobile,email,address,city,state,district,id_type,id_last4,gstin) values
   (p_hotel,dm_private.core_text(p,'name',1,160),dm_private.core_text(p,'mobile',0,16,''),lower(dm_private.core_text(p,'email',0,254,'')),dm_private.core_text(p,'address',0,300,''),dm_private.core_text(p,'city',0,80,''),dm_private.core_text(p,'state',0,80,''),dm_private.core_text(p,'district',0,80,''),dm_private.core_text(p,'idType',0,40,''),dm_private.core_text(p,'idLast4',0,4,''),upper(dm_private.core_text(p,'gstin',0,15,''))) returning id into i;
  else
   i:=dm_private.core_int(p,'id',1,9007199254740991);
   update dm_private.core_guests set name=dm_private.core_text(p,'name',1,160),mobile=dm_private.core_text(p,'mobile',0,16,''),email=lower(dm_private.core_text(p,'email',0,254,'')),address=dm_private.core_text(p,'address',0,300,''),city=dm_private.core_text(p,'city',0,80,''),state=dm_private.core_text(p,'state',0,80,''),district=dm_private.core_text(p,'district',0,80,''),id_type=dm_private.core_text(p,'idType',0,40,''),id_last4=dm_private.core_text(p,'idLast4',0,4,''),gstin=upper(dm_private.core_text(p,'gstin',0,15,'')),updated_at=v_now where hotel_id=p_hotel and id=i and archived_at is null;
   if not found then raise exception 'Guest not found';end if;
  end if;
 when 'guest.archive' then
  perform dm_private.core_permission(p_hotel,'guests','delete');
  perform dm_private.core_only_keys(p,array['id']); i:=dm_private.core_int(p,'id',1,9007199254740991);
  if exists(select 1 from dm_private.core_bookings where hotel_id=p_hotel and guest_id=i and status in ('confirmed','checked_in')) then raise exception 'Guest has an active booking';end if;
  update dm_private.core_guests set archived_at=v_now,updated_at=v_now where hotel_id=p_hotel and id=i and archived_at is null;
  if not found then raise exception 'Guest not found';end if;
 when 'booking.create','booking.edit' then
  perform dm_private.core_permission(p_hotel,'bookings',case when p_action='booking.create' then 'create' else 'edit' end);
  perform dm_private.core_only_keys(p,array['id','roomId','guestId','checkIn','checkOut','numGuests','extraPaise','earlyPaise','source','sourceRef','additionalGuests']);
  r:=dm_private.core_int(p,'roomId',1,9007199254740991);g:=dm_private.core_int(p,'guestId',1,9007199254740991);
  a:=dm_private.core_date(p,'checkIn');z:=dm_private.core_date(p,'checkOut');n:=dm_private.core_int(p,'numGuests',1,30,1);
  if a<make_date(extract(year from local_day)::integer-case when extract(month from local_day)<4 then 1 else 0 end,4,1) or z<=a or z-a>365 then raise exception 'DM_VALIDATION:Check-in must be within the current financial year or later; checkout must be after check-in (maximum 365 nights).';end if;
  select * into v_room from dm_private.core_rooms where hotel_id=p_hotel and id=r and archived_at is null for update;
  if not found or v_room.status='maintenance' or v_room.room_type ~* '(banquet|party hall|restaurant)' then raise exception 'Room unavailable';end if;
  if not exists(select 1 from dm_private.core_guests where hotel_id=p_hotel and id=g and archived_at is null) then raise exception 'Guest unavailable';end if;
  if z<=local_day and exists(select 1 from dm_private.core_bookings old where old.hotel_id=p_hotel and old.room_id=r and old.status='checked_out' and old.id<>coalesce((p->>'id')::bigint,0) and a<old.check_out and z>old.check_in) then raise exception 'DM_VALIDATION:This room already has a completed stay covering those dates.';end if;
  guest_names:=coalesce(p->'additionalGuests','[]'::jsonb);
  if jsonb_typeof(guest_names)<>'array' or jsonb_array_length(guest_names)>n-1 or exists(select 1 from jsonb_array_elements(guest_names) x where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}')) not between 1 and 160 or x#>>'{}' ~ '[<>]') then raise exception 'Invalid additional guest names';end if;
  if p_action='booking.create' then
   if p ? 'id' then raise exception 'IDs are allocated by the server';end if;
   insert into dm_private.core_bookings(hotel_id,room_id,guest_id,check_in,check_out,num_guests,rate_paise,extra_paise,early_paise,source,source_ref,additional_guests)
   values(p_hotel,r,g,a,z,n,v_room.rate_paise,dm_private.core_int(p,'extraPaise',0,1000000000,0),dm_private.core_int(p,'earlyPaise',0,1000000000,0),dm_private.core_text(p,'source',1,60,'Walk-in'),dm_private.core_text(p,'sourceRef',0,100,''),guest_names) returning id into i;
  else
   i:=dm_private.core_int(p,'id',1,9007199254740991);
   select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=i and status='confirmed' for update;
   if not found then raise exception 'Only confirmed reservations can be edited';end if;
   update dm_private.core_bookings set room_id=r,guest_id=g,check_in=a,check_out=z,num_guests=n,rate_paise=case when b.room_id=r then b.rate_paise else v_room.rate_paise end,
   extra_paise=dm_private.core_int(p,'extraPaise',0,1000000000,0),early_paise=dm_private.core_int(p,'earlyPaise',0,1000000000,0),source=dm_private.core_text(p,'source',1,60,'Walk-in'),source_ref=dm_private.core_text(p,'sourceRef',0,100,''),additional_guests=guest_names,updated_at=v_now where hotel_id=p_hotel and id=i;
  end if;
 when 'booking.complete' then
  perform dm_private.core_permission(p_hotel,'bookings','edit');
  perform dm_private.core_only_keys(p,array['id']);i:=dm_private.core_int(p,'id',1,9007199254740991);
  select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=i for update;
  if not found or b.status<>'confirmed' or b.check_out>local_day or b.check_in<make_date(extract(year from local_day)::integer-case when extract(month from local_day)<4 then 1 else 0 end,4,1) then raise exception 'DM_VALIDATION:Select a completed past reservation within the current financial year.';end if;
  if exists(select 1 from dm_private.core_bookings old where old.hotel_id=p_hotel and old.room_id=b.room_id and old.id<>i and old.status='checked_out' and old.check_in<b.check_out and old.check_out>b.check_in) then raise exception 'DM_VALIDATION:This room already has a completed stay for those dates.';end if;
  if exists(select 1 from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=i and o.status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads u where u.hotel_id=p_hotel and u.booking_id=i and u.status='review') then raise exception 'DM_VALIDATION:Complete pending food orders and KOT reviews first.';end if;
  update dm_private.core_bookings set status='checked_out',historical_completion=true,updated_at=v_now where hotel_id=p_hotel and id=i;
 when 'booking.checkin','booking.checkout','booking.cancel' then
  perform dm_private.core_permission(p_hotel,'bookings','edit');
  perform dm_private.core_only_keys(p,array['id']); i:=dm_private.core_int(p,'id',1,9007199254740991);
  select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=i for update;
  if not found then raise exception 'Booking not found';end if;
  select * into v_room from dm_private.core_rooms where hotel_id=p_hotel and id=b.room_id for update;
  if p_action='booking.checkin' then
   if b.status<>'confirmed' or local_day<b.check_in or local_day>=b.check_out or v_room.status<>'vacant' or v_room.archived_at is not null then raise exception 'Booking or room is not ready for check-in';end if;
   update dm_private.core_bookings set status='checked_in',actual_check_in=v_now,updated_at=v_now where hotel_id=p_hotel and id=i;
   update dm_private.core_rooms set status='occupied',updated_at=v_now where hotel_id=p_hotel and id=b.room_id;
  elsif p_action='booking.checkout' then
   if b.status<>'checked_in' or v_room.status<>'occupied' then raise exception 'Only checked-in stays can check out';end if;
   -- Legacy KOTs are not authoritative; block checkout if unresolved KOT uploads/orders are linked.
   if exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'orders','[]')) o where o->>'bookingId'=i::text and coalesce(o->>'status','') not in ('served','cancelled','void'))
   or exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'uploads','[]')) u where u->>'bookingId'=i::text and coalesce(u->>'status','') not in ('saved','cancelled','rejected')) then raise exception 'Resolve linked F&B orders or KOT documents first';end if;
   update dm_private.core_bookings set status='checked_out',actual_check_out=v_now,updated_at=v_now where hotel_id=p_hotel and id=i;
   update dm_private.core_rooms set status='cleaning',updated_at=v_now where hotel_id=p_hotel and id=b.room_id;
  else
   if b.status<>'confirmed' then raise exception 'Only confirmed reservations can be cancelled';end if;
   update dm_private.core_bookings set status='cancelled',updated_at=v_now where hotel_id=p_hotel and id=i;
  end if;
 else raise exception 'Unsupported operation' using errcode='22023';
 end case;
 return jsonb_build_object('id',i);
end $function$;
