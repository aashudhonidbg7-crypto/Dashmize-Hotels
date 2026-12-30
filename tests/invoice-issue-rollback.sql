do $test$
declare h uuid:=gen_random_uuid(); u uuid; room bigint; guest bigint; booking bigint; q jsonb; inv jsonb; d date:=(now() at time zone 'Asia/Kolkata')::date; req uuid:=gen_random_uuid();
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No owner for isolated fixture';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback invoice test',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"gstin":"10AAAAA0000A1Z1","propertyStateCode":"10","legalName":"Test hotel"}');
 insert into dm_private.core_rooms(hotel_id,number,room_type,rate_paise,floor) values(h,'901','Double',280000,1) returning id into room;
 insert into dm_private.core_guests(hotel_id,name) values(h,'Test guest') returning id into guest;
 insert into dm_private.core_bookings(hotel_id,room_id,guest_id,check_in,check_out,num_guests,rate_paise,status,actual_check_in,actual_check_out) values(h,room,guest,d,d+1,1,280000,'checked_out',now()-interval '1 hour',now()) returning id into booking;
 perform dm_private.core_finance(h,'tax.configure',jsonb_build_object('registration','regular','effectiveFrom',d));
 q:=public.dm_invoice_quote(h,booking,0);
 if q->>'validation' is not null and q->>'validation'<>'' then raise exception 'Quote validation: %',q->>'validation';end if;
 inv:=public.dm_core_command(h,req,'invoice.issue',jsonb_build_object('bookingId',booking,'discountPaise',0));
 if (inv->>'totalPaise')::bigint<>294000 then raise exception 'Invoice totals incorrect: %',inv;end if;
 if not exists(select 1 from dm_private.core_invoice where hotel_id=h and booking_id=booking) then raise exception 'Invoice not saved';end if;
 if public.dm_core_command(h,req,'invoice.issue',jsonb_build_object('bookingId',booking,'discountPaise',0))<>inv then raise exception 'Retry mismatch';end if;
 raise exception 'ROLLBACK_INVOICE_TEST_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_INVOICE_TEST_OK' then raise;end if;
end $test$;
select 'passed; invoice fixture rolled back' as result;
