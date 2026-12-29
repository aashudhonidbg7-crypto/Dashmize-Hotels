-- Synthetic GST-registered hotel, rollback; no real invoices or emails.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data)
values('bb000000-0000-4000-8000-000000000098','authenticated','authenticated','room-gst-test@example.test',now(),now(),now(),'{"full_name":"GST Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000098',true);
do $$
declare h uuid:=public.dm_create_hotel('GST test');d date:=(now() at time zone 'Asia/Kolkata')::date; r jsonb; g jsonb;b jsonb;i jsonb;quote jsonb;blocked boolean:=false;rate bigint;expected bigint;
begin
 begin perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('registration','regular','effectiveFrom',d)); exception when others then blocked:=true;end;
 if not blocked then raise exception 'GSTIN was not required';end if;
 perform public.dm_save_core_settings(h,(public.dm_get_workspace(h)->>'revision')::bigint,'{"legalName":"GST test","gstin":"10ABCDE1234F1Z5","propertyStateCode":"10","address":"Synthetic address"}','{}');
 perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('registration','regular','effectiveFrom',d));
 if public.dm_core_tax_status(h)->>'policy_version'<>'IN-ACCOM-2025-09-22' then raise exception 'Wrong policy';end if;
 g:=public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Synthetic guest","mobile":"9000000000"}');
 foreach rate in array array[750000::bigint,750001::bigint] loop
  r:=public.dm_core_command(h,gen_random_uuid(),'room.create',jsonb_build_object('number',rate::text,'type','Standard','ratePaise',rate,'floor',1));
  b:=public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',r->'id','guestId',g->'id','checkIn',d,'checkOut',d+1,'numGuests',1));
  perform public.dm_core_command(h,gen_random_uuid(),'booking.checkin',jsonb_build_object('id',b->'id'));
  perform public.dm_core_command(h,gen_random_uuid(),'booking.checkout',jsonb_build_object('id',b->'id'));
  quote:=public.dm_invoice_quote(h,(b->>'id')::bigint,0);
  expected:=round(rate::numeric*(case when rate<=750000 then 500 else 1800 end)/10000);
  if quote->>'validation' is not null or (quote->>'roomTax')::bigint<>expected then raise exception 'Quote incorrect: %',quote;end if;
  i:=public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id'));
  if (i->>'totalPaise')::bigint<>rate+expected then raise exception 'Invoice incorrect';end if;
 end loop;
 blocked:=false;
 begin perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('registration','unregistered','effectiveFrom',d));exception when others then blocked:=true;end;
 if not blocked then raise exception 'Unregistered accepted despite GSTIN';end if;
end $$;
select 'PASS: GST registration, exact tariff boundary, quote matches issued invoice, no manual rates' as result;
rollback;
