do $test$
declare h uuid:=gen_random_uuid();u uuid;room bigint;guest bigint;bid bigint;d date:=(now() at time zone 'Asia/Kolkata')::date; fy date; q jsonb; inv jsonb;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No owner for isolated fixture';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 fy:=make_date(extract(year from d)::int-case when extract(month from d)<4 then 1 else 0 end,4,1);
 if d<=fy then raise exception 'Test requires one elapsed day in fiscal year';end if;
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback historic stay test',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"gstin":"","propertyStateCode":"10","legalName":"Test hotel"}');
 insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor) values(h,'901','Double',180000,1) returning id into room;
 insert into dm_private.core_guests(hotel_id,name) values(h,'Test guest') returning id into guest;
 begin
  perform public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',room,'guestId',guest,'checkIn',fy-1,'checkOut',fy,'numGuests',1));
  raise exception 'Previous FY accepted';
 exception when others then if sqlerrm not like 'DM_VALIDATION:Check-in must be within%' then raise;end if;end;
 q:=public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',room,'guestId',guest,'checkIn',d-1,'checkOut',d,'numGuests',1));
 bid:=(q->>'id')::bigint;
 perform public.dm_core_command(h,gen_random_uuid(),'booking.complete',jsonb_build_object('id',bid));
 if not exists(select 1 from dm_private.core_bookings where hotel_id=h and id=bid and status='checked_out' and historical_completion and actual_check_in is null and actual_check_out is null) then raise exception 'Historical completion failed';end if;
 if not exists(select 1 from dm_private.core_rooms where hotel_id=h and id=room and status='vacant') then raise exception 'Historical completion changed current room status';end if;
 perform dm_private.core_finance(h,'tax.configure',jsonb_build_object('registration','unregistered','effectiveFrom',fy));
 q:=public.dm_invoice_quote(h,bid,0);
 if q->>'validation' is not null and q->>'validation'<>'' then raise exception 'Quote validation: %',q->>'validation';end if;
 inv:=public.dm_core_command(h,gen_random_uuid(),'invoice.issue',jsonb_build_object('bookingId',bid,'discountPaise',0));
 if not exists(select 1 from dm_private.core_invoice where hotel_id=h and booking_id=bid and issue_date=d and total_paise=180000) then raise exception 'Invoice not saved';end if;
 begin
  perform public.dm_core_command(h,gen_random_uuid(),'booking.create',jsonb_build_object('roomId',room,'guestId',guest,'checkIn',d-1,'checkOut',d,'numGuests',1));
  raise exception 'Duplicate past stay accepted';
 exception when others then if sqlerrm not like 'DM_VALIDATION:This room already has a completed%' then raise;end if;end;
 raise exception 'ROLLBACK_HISTORICAL_TEST_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_HISTORICAL_TEST_OK' then raise;end if;
end $test$;
select 'passed; historical stay and invoice fixture rolled back' as result;
