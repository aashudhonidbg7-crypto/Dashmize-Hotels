-- Synthetic booking review only; no real files or customer records.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000096','authenticated','authenticated','booking-docs@example.test',now(),now(),now(),'{"full_name":"Booking Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000096',true);
select set_config('dm.test.hotel',public.dm_create_hotel('Booking docs test')::text,true);
select set_config('dm.test.hotel2',public.dm_create_hotel('Booking docs other')::text,true);
reset role;
insert into dm_private.booking_uploads(hotel_id,id,file_name,file_size,mime_type,bulk,created_by) values
(current_setting('dm.test.hotel')::uuid,'bb000000-0000-4000-8000-000000000097','fixture.pdf',1,'application/pdf',true,'bb000000-0000-4000-8000-000000000096');
set local role authenticated;
do $$
declare h uuid:=current_setting('dm.test.hotel')::uuid;h2 uuid:=current_setting('dm.test.hotel2')::uuid;u uuid:='bb000000-0000-4000-8000-000000000097';r jsonb;g jsonb;rowj jsonb;p jsonb;res jsonb;k uuid:=gen_random_uuid();d date:=(now() at time zone 'Asia/Kolkata')::date;blocked boolean:=false;path text:=h::text||'/attachments/booking_'||u::text;
begin
 r:=public.dm_core_command(h,gen_random_uuid(),'room.create','{"number":"101","type":"Standard","ratePaise":10000,"floor":1}');
 rowj:=jsonb_build_object('roomId',r->'id','guest',jsonb_build_object('name','Synthetic guest','mobile','9000000000'),'checkIn',d,'checkOut',d+2,'numGuests',1);
 p:=jsonb_build_object('id',u,'rows',jsonb_build_array(rowj,rowj));
 begin perform public.dm_core_command(h,gen_random_uuid(),'document.review',p);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Overlap accepted';end if;
 if public.dm_booking_uploads(h)->0->>'status'<>'review' then raise exception 'Failed review changed status';end if;
 blocked:=false;
 begin perform public.dm_core_command(h2,gen_random_uuid(),'document.review',jsonb_build_object('id',u,'rows',jsonb_build_array(rowj)));exception when others then blocked:=true;end;
 if not blocked then raise exception 'Cross-hotel review accepted';end if;
 p:=jsonb_build_object('id',u,'rows',jsonb_build_array(rowj));
 res:=public.dm_core_command(h,k,'document.review',p);
 if res->>'count'<>'1' or public.dm_booking_uploads(h)->0->>'status'<>'saved' then raise exception 'Review not saved';end if;
 if public.dm_core_command(h,k,'document.review',p)<>res then raise exception 'Request not idempotent';end if;
 if dm_private.can_discard_attachment(path) then raise exception 'Saved file deletable';end if;
 blocked:=false;
 begin perform public.dm_booking_upload_register(h,gen_random_uuid(),'not-present.pdf',1,'application/pdf',false);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Missing file registered';end if;
end $$;
select 'PASS: atomic review, overlapping dates rollback, hotel isolation, idempotency and registered document retention' as result;
rollback;
