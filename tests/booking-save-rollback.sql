-- Exercise the exact booking-form JSON against the live command, without
-- retaining any test hotel, guest, room, reservation, receipt or audit data.
do $test$
declare h uuid:=gen_random_uuid();u uuid;room bigint;guest bigint;d date:=(now() at time zone 'Asia/Kolkata')::date; body jsonb; q jsonb; req uuid:=gen_random_uuid(); bid bigint; v jsonb;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No owner for isolated fixture';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback booking save test',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"gstin":"","propertyStateCode":"10","legalName":"Test hotel"}');
 insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor) values(h,'901','Double',180000,1) returning id into room;
 insert into dm_private.core_guests(hotel_id,name) values(h,'Test guest') returning id into guest;
 body:=jsonb_build_object('roomId',room,'guestId',guest,'checkIn',d,'checkOut',d+1,'numGuests',1,'source','Walk-in','sourceRef','','extraPaise',0,'earlyPaise',0,'additionalGuests','[]'::jsonb);
 q:=public.dm_core_command(h,req,'booking.create',body);
 bid:=(q->>'id')::bigint;
 if q is distinct from public.dm_core_command(h,req,'booking.create',body) then raise exception 'Idempotency failed';end if;
 if not exists(select 1 from dm_private.core_bookings where hotel_id=h and id=bid and status='confirmed' and check_in=d and check_out=d+1) then raise exception 'Booking not saved';end if;
 if not exists(select 1 from jsonb_array_elements(public.dm_get_workspace(h)->'data'->'bookings') b where (b->>'id')::bigint=bid) then raise exception 'Booking not visible in refreshed workspace';end if;
 begin
  perform public.dm_core_command(h,gen_random_uuid(),'booking.create',body);
  raise exception 'Overlap accepted';
 exception when exclusion_violation then null;end;
 v:=public.dm_core_command(h,gen_random_uuid(),'booking.edit',body||jsonb_build_object('id',bid,'checkOut',d+2));
 if (v->>'id')::bigint<>bid then raise exception 'Booking update failed';end if;
 v:=public.dm_core_command(h,gen_random_uuid(),'booking.create',body||jsonb_build_object('checkIn',d+2,'checkOut',d+3,'advancePaise',50000,'advanceMode','Cash','advanceReference',''));
 if dm_private.core_paid(h,(v->>'id')::bigint)<>50000 then raise exception 'Advance not recorded';end if;
 raise exception 'ROLLBACK_BOOKING_SAVE_TEST_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_BOOKING_SAVE_TEST_OK' then raise;end if;
end $test$;
select 'passed; normal booking, idempotent retry, workspace refresh, overlap, edit and advance fixture rolled back' as result;
