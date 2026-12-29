-- No real email is sent. Synthetic transactional fixture tests queue/claim semantics and reports.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000095','authenticated','authenticated','invoice-mail-test@example.test',now(),now(),now(),'{"full_name":"Invoice mail test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000095',true);
do $$
declare h uuid:=public.dm_create_hotel('Mail test A'); h2 uuid:=public.dm_create_hotel('Mail test B'); d date:=(now() at time zone 'Asia/Kolkata')::date; r jsonb;g jsonb;b jsonb;i jsonb;j jsonb;rep jsonb;
begin
 if (public.dm_invoice_email_settings(h)->>'enabled')::boolean then raise exception 'Email should default off';end if;
 perform public.dm_set_invoice_email(h,true);
 r:=public.dm_core_command(h,gen_random_uuid(),'room.create','{"number":"101","type":"Standard","ratePaise":10000,"floor":1}');
 g:=public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Synthetic Guest","mobile":"9000000000","email":"fixture@example.test"}');
 b:=public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',r->'id','guestId',g->'id','checkIn',d,'checkOut',d+2,'numGuests',1));
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkin',jsonb_build_object('id',b->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkout',jsonb_build_object('id',b->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('enabled',false,'thresholdPaise',0,'lowBps',0,'highBps',0,'effectiveFrom',d,'effectiveTo',d+365));
 i:=public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id'));
 if public.dm_invoice_email_settings(h)->'jobs'->0->>'status'<>'queued' then raise exception 'Invoice not queued';end if;
 j:=public.dm_invoice_email_claim(h,(i->>'id')::bigint);
 if j->>'status'<>'claimed' or j->>'recipient'<>'fixture@example.test' or (j->'invoice'->>'total_paise')::bigint<>20000 then raise exception 'Claim has wrong data';end if;
 if public.dm_invoice_email_claim(h,(i->>'id')::bigint)->>'status'<>'processing' then raise exception 'Duplicate dispatch allowed';end if;
 if public.dm_invoice_email_claim(h2,(i->>'id')::bigint)->>'status'<>'disabled' then raise exception 'Cross hotel claim';end if;
 rep:=public.dm_finance_register(h,d,d,0,200);
 if (rep->>'total')::int<2 or (select sum((x->>'debit_paise')::bigint)-sum((x->>'credit_paise')::bigint) from jsonb_array_elements(rep->'rows') x)<>0 then raise exception 'Ledger not balanced';end if;
 if (public.dm_finance_register(h2,d,d,0,200)->>'total')::int<>0 then raise exception 'Cross tenant ledger leak';end if;
end $$;
set constraints all immediate;
rollback;
select 'PASS invoice email queue, authoritative claim, duplicate prevention, balanced journal and tenant isolation' as result;
