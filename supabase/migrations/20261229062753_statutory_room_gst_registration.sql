begin;
-- Regular GST registration only; existing issued invoice snapshots are unchanged.
alter table dm_private.core_tax_policy add column policy_version text;
CREATE OR REPLACE FUNCTION dm_private.core_finance(p_hotel uuid, p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i bigint; bid bigint; b dm_private.core_bookings; g dm_private.core_guests; r dm_private.core_rooms; inv dm_private.core_invoice; pol dm_private.core_tax_policy;
 n integer; basis integer; room_total bigint; extras bigint; disc bigint; taxable bigint; tax bigint; cg bigint; sg bigint; total bigint; paid bigint; amt bigint;
 fnb_net bigint:=0; fnb_tax bigint:=0; fnb_items jsonb:='[]'; room_cg bigint; room_sg bigint; mode text; ref text; account_name text; settings jsonb; no text; issued date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 case p_action
 when 'tax.configure' then
  perform dm_private.require_member(p_hotel,true);
  perform dm_private.core_only_keys(p,array['registration','effectiveFrom']);
  if coalesce(p->>'registration','') not in ('regular','unregistered') then raise exception 'DM_VALIDATION:Select GST registration status.';end if;
  if dm_private.core_date(p,'effectiveFrom') not between date '2025-09-22' and issued then raise exception 'DM_VALIDATION:Enter an effective date from 22 September 2025 through today.';end if;
  settings:=dm_private.workspace_data(p_hotel)->'settings';
  if p->>'registration'='regular' and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then raise exception 'DM_VALIDATION:Save supplier GSTIN and matching property state in Business Profile first.';end if;
  if p->>'registration'='unregistered' and length(trim(coalesce(settings->>'gstin','')))>0 then raise exception 'DM_VALIDATION:Remove the GSTIN in Business Profile before selecting unregistered.';end if;
  insert into dm_private.core_tax_policy(hotel_id,enabled,threshold_paise,low_bps,high_bps,effective_from,effective_to,updated_by,policy_version)
  values(p_hotel,p->>'registration'='regular',750000,500,1800,dm_private.core_date(p,'effectiveFrom'),date '9999-12-31',auth.uid(),'IN-ACCOM-2025-09-22')
  on conflict(hotel_id) do update set enabled=excluded.enabled,threshold_paise=excluded.threshold_paise,low_bps=excluded.low_bps,high_bps=excluded.high_bps,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=now(),updated_by=auth.uid(),policy_version=excluded.policy_version;
  return jsonb_build_object('configured',true);
 when 'invoice.issue' then
  perform dm_private.core_permission(p_hotel,'billing','create');
  perform dm_private.core_only_keys(p,array['bookingId','discountPaise']);
  bid:=dm_private.core_int(p,'bookingId',1,9007199254740991);
  select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=bid for update;
  if not found or b.status<>'checked_out' then raise exception 'DM_VALIDATION:Select a completed stay.';end if;
  if exists(select 1 from dm_private.core_invoice where hotel_id=p_hotel and booking_id=bid) then raise exception 'DM_VALIDATION:An invoice already exists.';end if;
  -- Prevent silently omitting charges from non-authoritative legacy KOTs.
  if exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'orders','[]')) o where o->>'bookingId'=bid::text and coalesce(o->>'status','') not in ('cancelled','void')) then raise exception 'DM_VALIDATION:Review older F&B charges before invoicing.';end if;
  select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
  if not found or pol.policy_version is distinct from 'IN-ACCOM-2025-09-22' or b.check_in<pol.effective_from or b.check_out-1>pol.effective_to or issued<pol.effective_from or issued>pol.effective_to then raise exception 'DM_VALIDATION:Confirm GST registration in Business Settings for this stay and invoice date.';end if;
  settings:=dm_private.workspace_data(p_hotel)->'settings';
  if pol.enabled and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then raise exception 'DM_VALIDATION:Set matching supplier GSTIN and property state in Business Settings.';end if;
  if not pol.enabled and length(trim(coalesce(settings->>'gstin','')))>0 then raise exception 'DM_VALIDATION:Confirm GST registration in Business Settings.';end if;
  select * into g from dm_private.core_guests where hotel_id=p_hotel and id=b.guest_id;
  select * into r from dm_private.core_rooms where hotel_id=p_hotel and id=b.room_id;
  n:=b.check_out-b.check_in; room_total:=b.rate_paise*n;extras:=b.extra_paise+b.early_paise;
  disc:=dm_private.core_int(p,'discountPaise',0,room_total,0);taxable:=room_total+extras-disc;
  if exists(select 1 from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and booking_id=bid and status='review') then raise exception 'DM_VALIDATION:Complete all restaurant orders before issuing the invoice.';end if;
  select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into fnb_net,fnb_tax from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  if fnb_tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  select coalesce(jsonb_agg(jsonb_build_object('name',l.name,'qty',l.qty,'rate',l.price_paise::numeric/100,'amount',l.net_paise::numeric/100,'gst',l.tax_paise::numeric/100,'gstRate',l.tax_bps::numeric/100) order by l.order_id,l.line_no),'[]') into fnb_items
    from dm_private.ops_order_lines l join dm_private.ops_orders o on o.hotel_id=l.hotel_id and o.id=l.order_id where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  if pol.enabled and n>1 and ((b.rate_paise<=pol.threshold_paise and b.rate_paise+extras>pol.threshold_paise) or (b.rate_paise>pol.threshold_paise and b.rate_paise-disc<=pol.threshold_paise)) then raise exception 'DM_VALIDATION:Daily accommodation values cross the GST threshold. Kindly contact our support team.';end if;
  basis:=case when not pol.enabled then 0 when taxable<=pol.threshold_paise*n then pol.low_bps else pol.high_bps end;
  tax:=round(taxable::numeric*basis/10000)::bigint;room_cg:=round(tax::numeric/2)::bigint;room_sg:=tax-room_cg;
  cg:=room_cg+round(fnb_tax::numeric/2)::bigint;sg:=room_sg+fnb_tax-round(fnb_tax::numeric/2)::bigint;
  taxable:=taxable+fnb_net;total:=taxable+cg+sg;
  paid:=dm_private.core_paid(p_hotel,bid);
  if paid>total then raise exception 'DM_VALIDATION:Advance exceeds invoice total. Review refund before invoicing.';end if;
  -- This sequence is generated per hotel under the outer hotel lock; gaps from rolled-back IDs are harmless.
  select 'INV/'||extract(year from issued)::int||'/'||lpad((count(*)+1)::text,greatest(6,length((count(*)+1)::text)),'0') into no from dm_private.core_invoice where hotel_id=p_hotel and extract(year from issue_date)=extract(year from issued);
  insert into dm_private.core_invoice(hotel_id,booking_id,invoice_no,issue_date,nights,room_paise,extra_paise,discount_paise,taxable_paise,tax_bps,cgst_paise,sgst_paise,total_paise,guest_snapshot,hotel_snapshot,room_number,check_in,check_out,packs,tax_policy_snapshot,created_by,fnb_net_paise,fnb_tax_paise,fnb_snapshot)
  values(p_hotel,bid,no,issued,n,room_total,extras,disc,taxable,basis,cg,sg,total,jsonb_build_object('name',g.name,'address',g.address,'gstin',g.gstin),jsonb_build_object('legalName',settings->>'legalName','address',settings->>'address','gstin',settings->>'gstin','phone',settings->>'phone','email',settings->>'email','propertyStateCode',settings->>'propertyStateCode','companyLogo',settings->>'companyLogo','invoiceBank',settings->'invoiceBank'),r.number,b.check_in,b.check_out,b.num_guests,to_jsonb(pol)-'hotel_id'-'updated_by',auth.uid(),fnb_net,fnb_tax,fnb_items) returning id into i;
  update dm_private.ops_orders o set status='invoiced',invoice_id=i where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  if total>0 then perform dm_private.core_post(p_hotel,'invoice',i,jsonb_build_array(
   jsonb_build_object('a','ACCOUNTS_RECEIVABLE','d',total),jsonb_build_object('a','ROOM_REVENUE','c',taxable-fnb_net),jsonb_build_object('a','FNB_REVENUE','c',fnb_net),jsonb_build_object('a','CGST_PAYABLE','c',cg),jsonb_build_object('a','SGST_PAYABLE','c',sg)));end if;
  if paid>0 then perform dm_private.core_post(p_hotel,'advance_application',i,jsonb_build_array(jsonb_build_object('a','GUEST_ADVANCES','d',paid),jsonb_build_object('a','ACCOUNTS_RECEIVABLE','c',paid)));end if;
  return jsonb_build_object('id',i,'invoiceNumber',no,'totalPaise',total,'outstandingPaise',total-paid);
 when 'payment.advance','payment.record' then
  perform dm_private.core_permission(p_hotel,'paymentManagement','create');
  perform dm_private.core_only_keys(p,case when p_action='payment.advance' then array['bookingId','amountPaise','mode','reference'] else array['invoiceId','amountPaise','mode','reference'] end);
  amt:=dm_private.core_int(p,'amountPaise',1,1000000000000);mode:=dm_private.core_text(p,'mode',1,20);ref:=dm_private.core_text(p,'reference',0,100,'');
  if mode not in ('Cash','UPI','Net Banking','Card') or (mode<>'Cash' and ref='') then raise exception 'Valid payment mode and reference required';end if;
  account_name:=case when mode='Cash' then 'CASH' else 'PAYMENT_CLEARING' end;
  if p_action='payment.advance' then
   bid:=dm_private.core_int(p,'bookingId',1,9007199254740991);
   select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=bid for update;
   if not found or b.status not in ('confirmed','checked_in') then raise exception 'Advance requires an active booking';end if;
   paid:=dm_private.core_paid(p_hotel,bid);
   if paid+amt>b.rate_paise*(b.check_out-b.check_in)+b.extra_paise+b.early_paise then raise exception 'Advance exceeds untaxed stay estimate';end if;
   insert into dm_private.core_receipts(hotel_id,booking_id,kind,amount_paise,mode,reference,recorded_by) values(p_hotel,bid,'advance',amt,mode,ref,auth.uid()) returning id into i;
   perform dm_private.core_post(p_hotel,'advance',i,jsonb_build_array(jsonb_build_object('a',account_name,'d',amt),jsonb_build_object('a','GUEST_ADVANCES','c',amt)));
  else
   select * into inv from dm_private.core_invoice where hotel_id=p_hotel and id=dm_private.core_int(p,'invoiceId',1,9007199254740991) for share;
   if not found then raise exception 'Invoice not found';end if;
   bid:=inv.booking_id;paid:=dm_private.core_paid(p_hotel,bid);
   if paid+amt>inv.total_paise then raise exception 'Receipt exceeds outstanding balance';end if;
   insert into dm_private.core_receipts(hotel_id,booking_id,invoice_id,kind,amount_paise,mode,reference,recorded_by) values(p_hotel,bid,inv.id,'settlement',amt,mode,ref,auth.uid()) returning id into i;
   perform dm_private.core_post(p_hotel,'receipt',i,jsonb_build_array(jsonb_build_object('a',account_name,'d',amt),jsonb_build_object('a','ACCOUNTS_RECEIVABLE','c',amt)));
  end if;
  return jsonb_build_object('id',i,'recordedPaise',amt);
 else raise exception 'Unsupported finance operation' using errcode='22023';
 end case;
end $function$
;
CREATE OR REPLACE FUNCTION public.dm_invoice_quote(p_hotel uuid, p_booking bigint, p_discount bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b dm_private.core_bookings; pol dm_private.core_tax_policy; room bigint; extras bigint; rn bigint; rt bigint; fn bigint; ft bigint; paid bigint; rate int; settings jsonb; msg text; items jsonb; issued date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 perform dm_private.core_permission(p_hotel,'billing','view');
 select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=p_booking and status='checked_out';
 if not found then raise exception 'DM_VALIDATION:Select a completed stay.';end if;
 room:=b.rate_paise*(b.check_out-b.check_in);extras:=b.extra_paise+b.early_paise;
 if p_discount is null or p_discount<0 or p_discount>room then raise exception 'DM_VALIDATION:Discount cannot exceed the accommodation amount.';end if;
 select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
 if not found or pol.policy_version is distinct from 'IN-ACCOM-2025-09-22' or b.check_in<pol.effective_from or b.check_out-1>pol.effective_to or issued<pol.effective_from or issued>pol.effective_to then msg:='Confirm GST registration in Business Settings before issuing the invoice.';end if;
 settings:=dm_private.workspace_data(p_hotel)->'settings';
 if pol.enabled and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then msg:='Set the supplier GSTIN and matching property state in Business Settings.';end if;
 if not pol.enabled and length(trim(coalesce(settings->>'gstin','')))>0 then msg:='Confirm GST registration in Business Settings.';end if;
 if exists(select 1 from dm_private.ops_orders o where hotel_id=p_hotel and booking_id=p_booking and status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and booking_id=p_booking and status='review') then msg:='Complete pending food orders and KOT reviews first.';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'orders','[]')) o where o->>'bookingId'=p_booking::text and coalesce(o->>'status','') not in ('cancelled','void')) then msg:='Review older F&B charges before issuing the invoice.';end if;
 select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into fn,ft from dm_private.ops_orders where hotel_id=p_hotel and booking_id=p_booking and status='served';
 select coalesce(jsonb_agg(jsonb_build_object('item',l.name,'qty',l.qty,'amount',l.net_paise,'gst',l.tax_paise) order by l.order_id,l.line_no),'[]') into items from dm_private.ops_order_lines l join dm_private.ops_orders o on o.hotel_id=l.hotel_id and o.id=l.order_id where o.hotel_id=p_hotel and o.booking_id=p_booking and o.status='served';
 if ft>0 and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then msg:='Set the supplier GSTIN and matching property state in Business Settings.';end if;
 rn:=room+extras-p_discount;
 if pol.enabled and b.check_out-b.check_in>1 and ((b.rate_paise<=pol.threshold_paise and b.rate_paise+extras>pol.threshold_paise) or (b.rate_paise>pol.threshold_paise and b.rate_paise-p_discount<=pol.threshold_paise)) then msg:='Daily accommodation values cross the GST threshold. Kindly contact our support team.';end if;
 rate:=case when pol.policy_version is distinct from 'IN-ACCOM-2025-09-22' then null when not pol.enabled then 0 when rn<=pol.threshold_paise*(b.check_out-b.check_in) then pol.low_bps else pol.high_bps end;
 rt:=case when rate is null then null else round(rn::numeric*rate/10000)::bigint end;
 paid:=dm_private.core_paid(p_hotel,p_booking);
 if paid>rn+rt+fn+ft then msg:='Advance exceeds the invoice total; review the refund.';end if;
 return jsonb_build_object('room',room,'extras',extras,'discount',p_discount,'food',fn,'foodTax',ft,'roomTax',rt,'advance',paid,'total',rn+rt+fn+ft,'outstanding',rn+rt+fn+ft-paid,'items',items,'validation',msg);
end $function$
;
commit;

