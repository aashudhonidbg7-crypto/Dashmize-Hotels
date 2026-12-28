begin;
create or replace function public.dm_core_command(p_hotel uuid,p_request uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior dm_private.core_requests; result jsonb; rev bigint; mod text; act text; bid bigint; advance_amt bigint; input_hash text; bulk_row jsonb; bulk_count integer;
begin
 if p_request is null or p_action is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>30000 then raise exception 'Invalid command';end if;
 perform dm_private.require_member(p_hotel,false);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 -- Recheck after lock so a concurrent deactivation cannot authorize a later write.
 perform dm_private.require_member(p_hotel,false);
 mod:=case split_part(p_action,'.',1) when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'bulk' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
 if p_action='tax.configure' then perform dm_private.require_member(p_hotel,true);
 elsif split_part(p_action,'.',1) in ('menu','fnb','vendor','expense','stock','purchase','gst','bank') then perform dm_private.ops_access(p_hotel,p_action);
 elsif mod is not null then perform dm_private.core_permission(p_hotel,mod,act);
 else raise exception 'Unknown command';end if;
 input_hash:=encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
 select * into prior from dm_private.core_requests where hotel_id=p_hotel and request_id=p_request;
 if found then
  if prior.actor_id<>auth.uid() or prior.action<>p_action or prior.input_sha256<>input_hash then raise exception 'Request ID already used' using errcode='23505';end if;
  return prior.result;
 end if;
 if p_action in ('booking.cancel','booking.edit') then
  bid:=dm_private.core_int(p_input,'id',1,9007199254740991);
  if dm_private.core_paid(p_hotel,bid)>0 then raise exception 'Reservation has receipts; correction or refund approval is required before editing or cancelling';end if;
 end if;
 if p_action in ('tax.configure','invoice.issue','payment.advance','payment.record') then result:=dm_private.core_finance(p_hotel,p_action,p_input);
 elsif p_action in ('room.bulk','guest.bulk') then
  perform dm_private.core_only_keys(p_input,array['rows']);
  if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter between 1 and 100 rows.';end if;
  bulk_count:=0;
  for bulk_row in select * from jsonb_array_elements(p_input->'rows') loop
    perform dm_private.core_ops(p_hotel,split_part(p_action,'.',1)||'.create',bulk_row);bulk_count:=bulk_count+1;
  end loop;
  result:=jsonb_build_object('count',bulk_count);
 elsif p_action='booking.create' then
  advance_amt:=dm_private.core_int(p_input,'advancePaise',0,1000000000000,0);
  if advance_amt=0 and (p_input ? 'advanceMode' or p_input ? 'advanceReference') then raise exception 'Advance details require a positive amount';end if;
  result:=dm_private.core_ops(p_hotel,p_action,p_input-'advancePaise'-'advanceMode'-'advanceReference');
  if advance_amt>0 then
   perform dm_private.core_finance(p_hotel,'payment.advance',jsonb_build_object('bookingId',result->'id','amountPaise',advance_amt,'mode',p_input->'advanceMode','reference',coalesce(p_input->'advanceReference','""'::jsonb)));
  end if;
 elsif split_part(p_action,'.',1) in ('menu','fnb','vendor','expense','stock','purchase','gst','bank') then result:=dm_private.ops_command(p_hotel,p_action,p_input);
 else result:=dm_private.core_ops(p_hotel,p_action,p_input);end if;
 update dm_private.hotels set revision=revision+1 where id=p_hotel returning revision into rev;
 result:=result||jsonb_build_object('revision',rev);
 insert into dm_private.core_requests(hotel_id,request_id,actor_id,action,input_sha256,result) values(p_hotel,p_request,auth.uid(),p_action,input_hash,result);
 perform dm_private.audit(p_hotel,'core.'||p_action,jsonb_build_object('recordId',result->'id','requestId',p_request,'revision',rev));
 return result;
end $$;
create or replace function public.dm_ops_summary(p_hotel uuid,p_from date default null,p_to date default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; m dm_private.memberships; f date:=coalesce(p_from,date '0001-01-01'); t date:=coalesce(p_to,(now() at time zone 'Asia/Kolkata')::date); today date:=(now() at time zone 'Asia/Kolkata')::date;begin
 m:=dm_private.require_member(p_hotel,false);
 if m.role<>'Owner' then perform dm_private.core_permission(p_hotel,'reports','view');end if;
 if t<f then raise exception 'DM_VALIDATION:Select a valid reporting period.';end if;
 select jsonb_build_object(
 'roomRevenuePaise',coalesce((select sum(taxable_paise-fnb_net_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0),
 'fnbRevenuePaise',coalesce((select sum(fnb_net_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0)+coalesce((select sum(net_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'taxPaise',coalesce((select sum(cgst_paise+sgst_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0)+coalesce((select sum(tax_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'todayRevenuePaise',coalesce((select sum(taxable_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date=today),0)+coalesce((select sum(net_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date=today),0),
 'todayTaxPaise',coalesce((select sum(cgst_paise+sgst_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date=today),0)+coalesce((select sum(tax_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date=today),0),
 'expenseTaxablePaise',coalesce((select sum(taxable_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status in ('approved','paid') and (approved_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'expensePaise',coalesce((select sum(total_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status in ('approved','paid') and (approved_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'expensePaymentsPaise',coalesce((select sum(amount_paise) from dm_private.ops_expense_payments where hotel_id=p_hotel and (created_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'receiptsPaise',coalesce((select sum(amount_paise) from dm_private.core_receipts where hotel_id=p_hotel and (recorded_at at time zone 'Asia/Kolkata')::date between f and t),0)+coalesce((select sum(total_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'receivablesPaise',coalesce((select sum(total_paise-dm_private.core_paid(p_hotel,booking_id)) from dm_private.core_invoice where hotel_id=p_hotel),0),
 'payablesPaise',coalesce((select sum(total_paise-paid_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status='approved'),0),
 'pendingOrders',(select count(*) from dm_private.ops_orders where hotel_id=p_hotel and status in ('pending','preparing','ready')),
 'pendingBills',(select count(*) from dm_private.ops_expenses where hotel_id=p_hotel and status='submitted'),
 'lowStock',(select count(*) from dm_private.ops_stock where hotel_id=p_hotel and active and on_hand_milli<=reorder_milli)
 ) into result;return result;
end $$;
commit;
