-- All synthetic users, membership changes, and hotel data are rolled back.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values
 ('bc000000-0000-4000-8000-000000000001','authenticated','authenticated','ops-owner@example.test',now(),now(),now(),'{"full_name":"Test Owner"}'),
 ('bc000000-0000-4000-8000-000000000002','authenticated','authenticated','ops-staff@example.test',now(),now(),now(),'{"full_name":"Test Staff"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bc000000-0000-4000-8000-000000000001',true);
select set_config('dm.test.ops_hotel',public.dm_create_hotel('Synthetic operations hotel')::text,true);
do $$
declare h uuid:=current_setting('dm.test.ops_hotel')::uuid; d date:=(now() at time zone 'Asia/Kolkata')::date;
 r jsonb; g jsonb; b jsonb; m jsonb; o jsonb; x jsonb; v jsonb; e jsonb; st jsonb; po jsonb; bank jsonb; inv jsonb; ref jsonb; report jsonb; caught boolean;
begin
 perform public.dm_update_profile_field('name','Synthetic renamed owner');
 perform public.dm_update_profile_field('mobile','+91 90000 00000');
 if public.dm_bootstrap()->'profile'->>'name'<>'Synthetic renamed owner' then raise exception 'PROFILE SAVE FAILED';end if;
 r:=public.dm_core_command(h,gen_random_uuid(),'room.create','{"number":"101","type":"Standard","ratePaise":10000,"floor":1}');
 g:=public.dm_core_command(h,gen_random_uuid(),'guest.create','{"name":"Synthetic Guest"}');
 b:=public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',r->'id','guestId',g->'id','checkIn',d,'checkOut',d+2,'numGuests',1));
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkin',jsonb_build_object('id',b->'id'));
 m:=public.dm_core_command(h,gen_random_uuid(),'menu.create','{"name":"Test tea","category":"Beverages","pricePaise":5000,"taxBps":0}');
 o:=public.dm_core_command(h,gen_random_uuid(),'fnb.create',jsonb_build_object('bookingId',b->'id','items',jsonb_build_array(jsonb_build_object('menuId',m->'id','qty',2))));
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'booking.checkout',jsonb_build_object('id',b->'id'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'PENDING KITCHEN CHECKOUT NOT BLOCKED';end if;
 foreach x in array array['"preparing"'::jsonb,'"ready"'::jsonb,'"served"'::jsonb] loop perform public.dm_core_command(h,gen_random_uuid(),'fnb.status',jsonb_build_object('id',o->'id','status',x));end loop;
 perform public.dm_core_command(h,gen_random_uuid(),'booking.checkout',jsonb_build_object('id',b->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'tax.configure',jsonb_build_object('enabled',false,'thresholdPaise',0,'lowBps',0,'highBps',0,'effectiveFrom',d,'effectiveTo',d+365));
 inv:=public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',b->'id'));
 if (inv->>'totalPaise')::bigint<>30000 then raise exception 'FNB INVOICE TOTAL WRONG: %',inv;end if;
 o:=public.dm_core_command(h,gen_random_uuid(),'fnb.create',jsonb_build_object('label','Table 1','items',jsonb_build_array(jsonb_build_object('menuId',m->'id','qty',1))));
 foreach x in array array['"preparing"'::jsonb,'"ready"'::jsonb,'"served"'::jsonb] loop perform public.dm_core_command(h,gen_random_uuid(),'fnb.status',jsonb_build_object('id',o->'id','status',x));end loop;
 perform public.dm_core_command(h,gen_random_uuid(),'fnb.pay',jsonb_build_object('id',o->'id','mode','UPI','reference','TEST-FNB-REF'));
 v:=public.dm_core_command(h,gen_random_uuid(),'vendor.create','{"name":"Synthetic vendor","gstin":"10ABCDE1234F1Z5"}');
 e:=public.dm_core_command(h,gen_random_uuid(),'expense.create',jsonb_build_object('vendorId',v->'id','invoiceRef','TEST-BILL-1','invoiceDate',d,'category','Supplies','taxablePaise',10000,'cgstPaise',500,'sgstPaise',500));
 perform public.dm_core_command(h,gen_random_uuid(),'expense.submit',jsonb_build_object('id',e->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'expense.approve',jsonb_build_object('id',e->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'expense.pay',jsonb_build_object('id',e->'id','amountPaise',5000,'mode','Cash'));
 perform public.dm_core_command(h,gen_random_uuid(),'expense.pay',jsonb_build_object('id',e->'id','amountPaise',6000,'mode','UPI','reference','TEST-EXP-REF'));
 if public.dm_ops_read(h,'expenses')->'rows'->0->>'status'<>'paid' then raise exception 'PAYMENT STATUS WRONG';end if;
 st:=public.dm_core_command(h,gen_random_uuid(),'stock.create','{"name":"Synthetic stock","unit":"kg","reorderMilli":1000}');
 perform public.dm_core_command(h,gen_random_uuid(),'stock.move',jsonb_build_object('id',st->'id','kind','receipt','qtyMilli',3000,'note','Opening stock'));
 po:=public.dm_core_command(h,gen_random_uuid(),'purchase.create',jsonb_build_object('vendorId',v->'id','itemId',st->'id','qtyMilli',2000,'unitCostPaise',10000));
 perform public.dm_core_command(h,gen_random_uuid(),'purchase.submit',jsonb_build_object('id',po->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'purchase.approve',jsonb_build_object('id',po->'id'));
 perform public.dm_core_command(h,gen_random_uuid(),'purchase.receive',jsonb_build_object('id',po->'id'));
 if (public.dm_ops_read(h,'stock')->'rows'->0->>'on_hand_milli')::bigint<>5000 then raise exception 'STOCK RECEIPT WRONG';end if;
 caught:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'stock.move',jsonb_build_object('id',st->'id','kind','issue','qtyMilli',6000,'note','Over issue'));exception when raise_exception then caught:=true;end;if not caught then raise exception 'NEGATIVE STOCK NOT BLOCKED';end if;
 ref:=jsonb_build_object('rows',jsonb_build_array(jsonb_build_object('gstin','10ABCDE1234F1Z5','invoiceRef','TEST-BILL-1','invoiceDate',d,'taxablePaise',10000,'cgstPaise',500,'sgstPaise',500)));
 perform public.dm_core_command(h,gen_random_uuid(),'gst.import',ref);
 perform public.dm_core_command(h,gen_random_uuid(),'gst.import',ref);
 if public.dm_ops_read(h,'gst')->'rows'->0->>'match_status'<>'Matched' then raise exception 'GST MATCH FAIL';end if;
 perform public.dm_core_command(h,gen_random_uuid(),'bank.import',jsonb_build_object('rows',jsonb_build_array(jsonb_build_object('bankLabel','Synthetic bank','transactionDate',d,'reference','TEST-FNB-REF','direction','credit','amountPaise',5000))));
 bank:=public.dm_ops_read(h,'bank')->'rows'->0;
 perform public.dm_core_command(h,gen_random_uuid(),'bank.match',jsonb_build_object('id',bank->'id'));
 if public.dm_ops_read(h,'bank')->'rows'->0->>'matched_source' is null then raise exception 'BANK MATCH FAIL';end if;
 report:=public.dm_ops_summary(h,d,d);
 if (report->>'roomRevenuePaise')::bigint<>20000 or (report->>'fnbRevenuePaise')::bigint<>15000 or (report->>'expensePaise')::bigint<>11000 then raise exception 'REPORT FAIL: %',report;end if;
 if (select sum((j->>'debit_paise')::bigint)-sum((j->>'credit_paise')::bigint) from jsonb_array_elements(public.dm_core_trial_balance(h,d)) j)<>0 then raise exception 'LEDGER NOT BALANCED';end if;
end $$;
select set_config('dm.test.ops_invite',public.dm_prepare_invite(current_setting('dm.test.ops_hotel')::uuid,'ops-staff@example.test','Staff','Member','Receptionist','{"fnb":["view"],"inventory":["view"]}')->>'id',true);
select set_config('request.jwt.claim.sub','bc000000-0000-4000-8000-000000000002',true);
select public.dm_accept_invite(current_setting('dm.test.ops_invite')::uuid);
do $$declare h uuid:=current_setting('dm.test.ops_hotel')::uuid; denied boolean:=false;begin
 perform public.dm_ops_read(h,'menu');
 begin perform public.dm_ops_read(h,'expenses');exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'STAFF EXPENSE READ LEAK';end if;
 denied:=false;begin perform public.dm_core_command(h,gen_random_uuid(),'menu.create','{"name":"Denied","category":"Test","pricePaise":100,"taxBps":0}');exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'STAFF MENU WRITE LEAK';end if;
end $$;
reset role;
set constraints all immediate;
rollback;
select 'PASS: profile, staff access, F&B, invoice, expense, stock, purchase, GST, bank, journal' as result;
