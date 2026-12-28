-- Run ONLY after 001–007 in a disposable Supabase/Postgres test project.
-- Tests exercise real SQL functions; all synthetic users and records are rolled back.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data)
values
 ('bb000000-0000-4000-8000-000000000001','authenticated','authenticated','core-owner-a@example.test',now(),now(),now(),'{"full_name":"Core Owner A"}'),
 ('bb000000-0000-4000-8000-000000000002','authenticated','authenticated','core-owner-b@example.test',now(),now(),now(),'{"full_name":"Core Owner B"}'),
 ('bb000000-0000-4000-8000-000000000003','authenticated','authenticated','core-staff@example.test',now(),now(),now(),'{"full_name":"Core Staff"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000001',true);
select set_config('dm.test.core_a',public.dm_create_hotel('Core test hotel A')::text,true);
do $$
declare h uuid:=current_setting('dm.test.core_a')::uuid; d date:=(now() at time zone 'Asia/Kolkata')::date;
 req uuid:=gen_random_uuid(); r jsonb; g jsonb; b jsonb; inv jsonb; body jsonb; summary jsonb; bal jsonb; caught boolean;
begin
 body:='{"number":"101","type":"Standard","ratePaise":10000,"floor":1}';
 r:=public.dm_core_command(h,req,'room.create',body);
 if r<>public.dm_core_command(h,req,'room.create',body) then raise exception 'IDEMPOTENCY FAILED';end if;
 caught:=false;begin perform public.dm_core_command(h,req,'room.create',body||'{"number":"102"}');exception when unique_violation then caught:=true;end;if not caught then raise exception 'REQUEST KEY REUSE NOT BLOCKED';end if;
 g:=public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Synthetic Guest","mobile":"9000000000","idLast4":"1234"}');
 body:=jsonb_build_object('roomId',r->'id','guestId',g->'id','checkIn',d,'checkOut',d+2,'numGuests',1,'advancePaise',2000,'advanceMode','Cash');
 b:=public.dm_core_command(h,gen_random_uuid(),'booking.create',body);
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'booking.create',body-'advancePaise'-'advanceMode');exception when exclusion_violation then caught:=true;end;if not caught then raise exception 'DOUBLE BOOKING NOT BLOCKED';end if;
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'booking.cancel',jsonb_build_object('id',b->'id'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'CANCELLATION WITH ADVANCE NOT BLOCKED';end if;
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkin',jsonb_build_object('id',b->'id'));
 if public.dm_read_register(h,'rooms')->'rows'->0->>'status'<>'occupied' then raise exception 'CHECK-IN DID NOT OCCUPY ROOM';end if;
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkout',jsonb_build_object('id',b->'id'));
 if public.dm_read_register(h,'rooms')->'rows'->0->>'status'<>'cleaning' then raise exception 'CHECKOUT DID NOT RELEASE ROOM';end if;
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'UNCONFIGURED TAX POLICY NOT BLOCKED';end if;
 perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('enabled',false,'thresholdPaise',0,'lowBps',0,'highBps',0,'effectiveFrom',d,'effectiveTo',d+365));
 inv:=public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id','discountPaise',500));
 if (inv->>'totalPaise')::bigint<>19500 or (inv->>'outstandingPaise')::bigint<>17500 then raise exception 'INVOICE MATH FAILED: %',inv;end if;
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'DUPLICATE INVOICE NOT BLOCKED';end if;
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'payment.record',jsonb_build_object('invoiceId',inv->'id','amountPaise',17501,'mode','Cash'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'OVERPAYMENT NOT BLOCKED';end if;
 req:=gen_random_uuid();body:=jsonb_build_object('invoiceId',inv->'id','amountPaise',17500,'mode','Cash');
 perform public.dm_core_command(h,req,'payment.record',body);perform public.dm_core_command(h,req,'payment.record',body);
 summary:=public.dm_core_summary(h,d,d);
 if (summary->>'invoiceTotalPaise')::bigint<>19500 or (summary->>'receiptsPaise')::bigint<>19500 or (summary->>'outstandingCurrentPaise')::bigint<>0 then raise exception 'REPORT TOTALS FAILED: %',summary;end if;
 bal:=public.dm_core_trial_balance(h,d);
 if (select sum((x->>'debit_paise')::bigint)-sum((x->>'credit_paise')::bigint) from jsonb_array_elements(bal) x)<>0 then raise exception 'UNBALANCED TRIAL BALANCE';end if;
 caught:=false;begin perform public.dm_save_workspace(h,0,'{}');exception when insufficient_privilege or feature_not_supported then caught:=true;end;if not caught then raise exception 'LEGACY WRITE NOT BLOCKED';end if;
 perform set_config('dm.test.core_room',(r->>'id'),true);
end $$;
select set_config('dm.test.core_invite',public.dm_prepare_invite(current_setting('dm.test.core_a')::uuid,'core-staff@example.test','Staff','Member','Receptionist','{"rooms":["view","create"]}')->>'id',true);
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000002',true);
select public.dm_create_hotel('Independent test hotel B');
do $$declare denied boolean:=false;begin
 begin perform public.dm_core_command(current_setting('dm.test.core_a')::uuid,gen_random_uuid(),'room.status',jsonb_build_object('id',current_setting('dm.test.core_room')::bigint,'status','vacant'));exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'CROSS-HOTEL WRITE NOT BLOCKED';end if;
end $$;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000003',true);
select public.dm_accept_invite(current_setting('dm.test.core_invite')::uuid);
do $$declare h uuid:=current_setting('dm.test.core_a')::uuid;denied boolean;begin
 perform public.dm_core_command(h,gen_random_uuid(),'room.create','{"number":"201","type":"Standard","ratePaise":15000,"floor":2}');
 denied:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Unauthorized Guest"}');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'STAFF WRITE PERMISSION NOT ENFORCED';end if;
 denied:=false;begin perform public.dm_read_register(h,'invoices');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'STAFF INVOICE ACCESS NOT BLOCKED';end if;
end $$;
reset role;
-- Force deferred journal integrity checks before rollback.
set constraints all immediate;
rollback;
select 'PASS: idempotency, room overlap, lifecycle, advance + invoice + receipt, ledger, report, tenant and staff isolation' as result;
