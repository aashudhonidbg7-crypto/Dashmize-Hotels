-- Synthetic fixtures only; entire transaction is rolled back.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000089','authenticated','authenticated','booking-ref-test@example.test',now(),now(),now(),'{"full_name":"Reference Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000089',true);
do $$
declare h uuid:=public.dm_create_hotel('Reference test A'); h2 uuid:=public.dm_create_hotel('Reference test B'); d date:=(now() at time zone 'Asia/Kolkata')::date; r jsonb; g jsonb; b jsonb; b2 jsonb; b3 jsonb; body jsonb; req uuid:=gen_random_uuid(); denied boolean:=false;
begin
 if public.dm_get_booking_numbering(h)->>'preview'<>'BK-000001' then raise exception 'default sequence'; end if;
 perform public.dm_set_booking_numbering(h,'HBG-',4,100);
 r:=public.dm_core_command(h,gen_random_uuid(),'room.create','{"number":"101","type":"Standard","ratePaise":10000,"floor":1}');
 g:=public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Synthetic Guest","mobile":"9000000000","idLast4":"1234"}');
 body:=jsonb_build_object('roomId',r->'id','guestId',g->'id','checkIn',d,'checkOut',d+2,'numGuests',1);
 b:=public.dm_core_command(h,req,'booking.create',body);
 if b->>'bookingReference'<>'HBG-0100' or b<>public.dm_core_command(h,req,'booking.create',body) then raise exception 'first reference/idempotency';end if;
 begin perform public.dm_core_command(h,gen_random_uuid(),'booking.create',body); exception when exclusion_violation then denied:=true;end;
 if not denied or public.dm_get_booking_numbering(h)->>'preview'<>'HBG-0101' then raise exception 'failed create advanced counter';end if;
 perform public.dm_core_command(h,gen_random_uuid(),'booking.cancel',jsonb_build_object('id',b->'id'));
 b2:=public.dm_core_command(h,gen_random_uuid(),'booking.create',body);
 if b2->>'bookingReference'<>'HBG-0101' then raise exception 'cancel reused reference';end if;
 denied:=false;
 begin perform public.dm_set_booking_numbering(h,'HBG-',4,1); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'rewind allowed';end if;
 perform public.dm_set_booking_numbering(h,'HBG/2026/',5,102);
 b3:=public.dm_core_command(h,gen_random_uuid(),'booking.create',body||jsonb_build_object('checkIn',d+2,'checkOut',d+3));
 if b3->>'bookingReference'<>'HBG/2026/00102' then raise exception 'pattern change';end if;
 if not exists(select 1 from jsonb_array_elements(public.dm_read_register(h,'bookings')->'rows') x where x->>'bookingReference'='HBG-0100' and x->>'id'=b->>'id') then raise exception 'old register reference changed';end if;
 if public.dm_get_booking_numbering(h2)->>'preview'<>'BK-000001' then raise exception 'hotel sequences not isolated';end if;
 if public.dm_core_command(h,gen_random_uuid(),'booking.checkin',jsonb_build_object('id',b2->'id'))->>'bookingReference'<>'HBG-0101' then raise exception 'check-in reference';end if;
end $$;
reset role;
rollback;
select 'PASS: booking references, idempotency, failed reservations, cancellation, pattern update, hotel isolation and check-in' as result;
