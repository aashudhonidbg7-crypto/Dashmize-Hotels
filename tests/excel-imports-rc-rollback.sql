-- Run on an isolated UAT database before deployment; fixtures are rolled back.
-- All fixture data is removed at the end via the inner exception.
do $test$
declare h uuid:=gen_random_uuid();u uuid;room bigint;guest bigint;d date:=(now() at time zone 'Asia/Kolkata')::date;body jsonb; q jsonb; cfg jsonb; req uuid:=gen_random_uuid(); bid bigint; initial_count bigint; blocked boolean; other uuid:=gen_random_uuid();
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No authenticated test owner';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback Excel candidate',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"gstin":"","propertyStateCode":"10","legalName":"Test hotel"}');
 insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor) values(h,'901','Double',180000,9) returning id into room;
 insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor) values(h,'902','Double',180000,9);
 insert into dm_private.core_guests(hotel_id,name,mobile) values(h,'Test guest','9999999999') returning id into guest;
 perform public.dm_excel_template_save(h,'booking','PMS sample','{"room":"Room No","externalId":"ID"}');
 if jsonb_array_length(public.dm_excel_templates(h,'booking'))<>1 then raise exception 'Mapping was not saved';end if;
 body:=jsonb_build_object('sourceSystem','PMS','rows',jsonb_build_array(jsonb_build_object('externalId','B01','room','901','guest',jsonb_build_object('name','Test guest','mobile','9999999999'),'checkIn',d,'checkOut',d+1,'status','confirmed','numGuests',1,'ratePaise',180000)));
 q:=public.dm_core_command(h,req,'booking.excel_import',body);
 if q->>'count'<>'1' or q is distinct from public.dm_core_command(h,req,'booking.excel_import',body) then raise exception 'Booking import/idempotency failed';end if;
 begin
  perform public.dm_core_command(h,gen_random_uuid(),'booking.excel_import',body);
  raise exception 'Duplicate wrongly accepted';
 exception when raise_exception then if sqlerrm not like 'DM_VALIDATION:Duplicate%' then raise;end if; end;
 perform dm_private.core_finance(h,'tax.configure',jsonb_build_object('registration','unregistered','effectiveFrom',make_date(dm_private.food_gst_year(),4,1)));
 perform public.dm_set_food_gst_settings(h,dm_private.food_gst_year(),'unregistered',true);
 perform public.dm_core_command(h,gen_random_uuid(),'menu.create','{"name":"Test tea","category":"Drinks","unit":"Cup","pricePaise":2000,"taxBps":0}');
 body:=jsonb_build_object('sourceSystem','POS','rows',jsonb_build_array(jsonb_build_object('externalId','K01','date',d,'status','pending','label','Table 1','items',jsonb_build_array(jsonb_build_object('name','Test tea','qty',2,'ratePaise',2000,'taxBps',0)))));
 q:=public.dm_core_command(h,gen_random_uuid(),'fnb.excel_import',body);
 if q->>'count'<>'1' then raise exception 'KOT import failed';end if;
 if not exists(select 1 from dm_private.ops_orders where hotel_id=h and net_paise=4000 and status='pending') then raise exception 'KOT data mismatch';end if;
 cfg:=public.dm_booking_charge_policy_save(h,'{"includedGuests":2,"extraPaise":50000,"extraBasis":"night","earlyPaise":25000,"cutoff":"08:00"}');
 body:=jsonb_build_object('roomId',room,'guestId',guest,'checkIn',d+2,'checkOut',d+4,'numGuests',3,'source','Walk-in','sourceRef','','extraPaise',100000,'earlyPaise',25000,'chargePolicyVersion',cfg->>'version','arrivalTime','07:15','additionalGuests',jsonb_build_array('Companion'),'guestDetails',jsonb_build_array(jsonb_build_object('slot',2,'name','Companion','idType','Aadhaar','idLast4','1234','address','Test address')));
 q:=public.dm_core_command(h,gen_random_uuid(),'booking.create',body);
 bid:=(q->>'id')::bigint;
 if (select extra_paise+early_paise from dm_private.core_bookings where hotel_id=h and id=bid)<>125000 then raise exception 'Charge amount mismatch';end if;
 if public.dm_booking_guest_details(h,bid)->0->>'idLast4'<>'1234' then raise exception 'Companion not saved';end if;
 if public.dm_booking_charge_policy(h,bid)->>'arrivalTime'<>'07:15' then raise exception 'Snapshot not saved';end if;
 begin
  perform public.dm_core_command(h,gen_random_uuid(),'booking.edit',(body-'guestDetails')||jsonb_build_object('id',bid));
  raise exception 'Stale booking edit accepted';
 exception when raise_exception then if sqlerrm not like 'DM_VALIDATION:Reload Dashmize%' then raise;end if;end;
 insert into dm_private.hotels(id,legal_name,created_by) values(other,'Rollback access check',u);
 blocked:=false;begin perform public.dm_excel_templates(other,'booking');exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Cross-hotel template read accepted';end if;
 blocked:=false;begin perform public.dm_booking_guest_details(other,bid);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Cross-hotel companion read accepted';end if;
 if has_function_privilege('anon','public.dm_excel_templates(uuid,text)','EXECUTE') or has_function_privilege('anon','public.dm_booking_guest_details(uuid,bigint)','EXECUTE') then raise exception 'Anonymous access accepted';end if;
 update dm_private.memberships set role='Member',permissions='{"bookings":["view"],"fnb":["view"]}' where hotel_id=h and user_id=u;
 blocked:=false;begin perform public.dm_excel_template_save(h,'booking','Denied','{}');exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Viewer allowed to save template';end if;
 blocked:=false;begin perform public.dm_booking_charge_policy_save(h,'{}');exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Viewer allowed to set charge policy';end if;
 raise exception 'EXCEL_RC_ROLLBACK_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'EXCEL_RC_ROLLBACK_OK' then raise;end if;
end $test$;
select 'passed: booking and KOT imports, reusable mapping, duplicate prevention, charge snapshot and companion details; fixtures rolled back' as result;
