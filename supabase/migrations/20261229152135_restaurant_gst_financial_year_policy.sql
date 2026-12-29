begin;
-- Explicit restaurant-service policy by hotel and financial year. No existing invoices or KOT lines are rewritten.
create table dm_private.food_gst_policy (
 hotel_id uuid not null references dm_private.hotels(id),
 start_year integer not null check (start_year between 2025 and 2200),
 classification text not null check (classification in ('ordinary','specified','unregistered')),
 confirmed_by uuid not null,
 confirmed_at timestamptz not null default now(),
 primary key(hotel_id,start_year)
);
alter table dm_private.food_gst_policy enable row level security;
revoke all on table dm_private.food_gst_policy from public,anon,authenticated;

create function dm_private.food_gst_year() returns integer
language sql stable set search_path='' as $$
select extract(year from now() at time zone 'Asia/Kolkata')::int - case when extract(month from now() at time zone 'Asia/Kolkata')<4 then 1 else 0 end
$$;
create function dm_private.food_gst_rate(p_hotel uuid) returns integer
language plpgsql stable set search_path='' as $$
declare v text; policy dm_private.core_tax_policy; settings jsonb; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 -- Existing per-item operation remains unchanged until an owner confirms a restaurant service policy.
 if not exists(select 1 from dm_private.food_gst_policy where hotel_id=p_hotel) then return null; end if;
 select classification into v from dm_private.food_gst_policy where hotel_id=p_hotel and start_year=dm_private.food_gst_year();
 if not found then raise exception 'DM_VALIDATION:Confirm F&B GST settings for the current financial year.'; end if;
 select * into policy from dm_private.core_tax_policy where hotel_id=p_hotel;
 if not found or policy.policy_version is distinct from 'IN-ACCOM-2025-09-22' or today not between policy.effective_from and policy.effective_to then raise exception 'DM_VALIDATION:Confirm GST registration in Business Settings first.';end if;
 settings:=dm_private.workspace_data(p_hotel)->'settings';
 if policy.enabled then
  if v='unregistered' then raise exception 'DM_VALIDATION:GST registration changed. Confirm F&B GST settings again.';end if;
  if coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2) then raise exception 'DM_VALIDATION:Save supplier GSTIN and the matching property state first.';end if;
  return case v when 'specified' then 1800 else 500 end;
 else
  if v<>'unregistered' or length(trim(coalesce(settings->>'gstin','')))>0 then raise exception 'DM_VALIDATION:GST registration changed. Confirm F&B GST settings again.';end if;
  return 0;
 end if;
end $$;

create function public.dm_food_gst_settings(p_hotel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare y integer:=dm_private.food_gst_year(); pol dm_private.core_tax_policy; configs jsonb; v integer; msg text;
begin
 perform dm_private.core_permission(p_hotel,'fnb','view');
 select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
 select coalesce(jsonb_agg(jsonb_build_object('year',start_year,'classification',classification,'confirmedAt',confirmed_at) order by start_year desc),'[]') into configs from dm_private.food_gst_policy where hotel_id=p_hotel;
 begin v:=dm_private.food_gst_rate(p_hotel);exception when raise_exception then msg:=sqlerrm;end;
 return jsonb_build_object('currentYear',y,'registration',case when pol.policy_version is distinct from 'IN-ACCOM-2025-09-22' then 'unconfirmed' when pol.enabled then 'regular' else 'unregistered' end,'policies',configs,'currentRateBps',v,'validation',msg);
end $$;

create function public.dm_set_food_gst_settings(p_hotel uuid,p_year integer,p_classification text,p_confirm_scope boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare y integer:=dm_private.food_gst_year(); pol dm_private.core_tax_policy; selected text; rate integer;
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 if p_year is null or p_year not in (y,y-1) or p_year<2025 then raise exception 'DM_VALIDATION:Choose the current or previous financial year from 2025–26.';end if;
 if p_confirm_scope is distinct from true or coalesce(p_classification,'') not in ('ordinary','specified','unregistered') then raise exception 'DM_VALIDATION:Confirm the premises classification and restaurant-service scope.';end if;
 select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
 if p_year=y then
  if not found or pol.policy_version is distinct from 'IN-ACCOM-2025-09-22' or (now() at time zone 'Asia/Kolkata')::date not between pol.effective_from and pol.effective_to then raise exception 'DM_VALIDATION:Confirm GST registration in Business Settings first.';end if;
  if pol.enabled=(p_classification='unregistered') then raise exception 'DM_VALIDATION:Classification must match the confirmed GST registration.';end if;
 end if;
 select classification into selected from dm_private.food_gst_policy where hotel_id=p_hotel and start_year=p_year;
 insert into dm_private.food_gst_policy(hotel_id,start_year,classification,confirmed_by)
 values(p_hotel,p_year,p_classification,auth.uid())
 on conflict(hotel_id,start_year) do update set classification=excluded.classification,confirmed_by=excluded.confirmed_by,confirmed_at=now();
 -- Changes only future menu/order pricing; existing order lines retain their tax snapshot.
 if p_year=y then
  rate:=dm_private.food_gst_rate(p_hotel);
  update dm_private.ops_menu set tax_bps=rate where hotel_id=p_hotel and active;
 end if;
 perform dm_private.audit(p_hotel,'food_gst.changed',jsonb_build_object('year',p_year,'previous',selected,'classification',p_classification,'restaurantScopeConfirmed',true));
 return public.dm_food_gst_settings(p_hotel);
end $$;
revoke all on function dm_private.food_gst_year(),dm_private.food_gst_rate(uuid) from public,anon,authenticated;
revoke all on function public.dm_food_gst_settings(uuid),public.dm_set_food_gst_settings(uuid,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.dm_food_gst_settings(uuid),public.dm_set_food_gst_settings(uuid,integer,text,boolean) to authenticated;
CREATE OR REPLACE FUNCTION dm_private.ops_command(p_hotel uuid, p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
<<cmd>>
declare
 res_id uuid; foodRate integer;
 id bigint; bid bigint; vid bigint; mid bigint; pid bigint; qty bigint; price bigint; taxbps integer;
 net bigint; tax bigint; cg bigint; sg bigint; ig bigint; total bigint; amt bigint; n bigint; d date;
 nm text; cat text; ref text; mode text; status text; typ text; dir text; note text; rowj jsonb; line jsonb; lines jsonb:='[]'; rec jsonb; cnt integer;
 menu dm_private.ops_menu; ord dm_private.ops_orders; vend dm_private.ops_vendors; item dm_private.ops_stock; po dm_private.ops_purchases; exp dm_private.ops_expenses; bank dm_private.ops_bank_import; candidate record;
begin
 -- This function is private, called inside the locked idempotent core command.
 perform dm_private.require_member(p_hotel,false);
 case p_action
 when 'menu.create','menu.edit' then
  perform dm_private.core_permission(p_hotel,'fnb',case when p_action='menu.create' then 'create' else 'edit' end);
  perform dm_private.core_only_keys(p,array['id','name','category','unit','pricePaise','taxBps']);
  nm:=dm_private.core_text(p,'name',1,160);cat:=dm_private.core_text(p,'category',1,80);price:=dm_private.core_int(p,'pricePaise',1,1000000000);taxbps:=dm_private.core_int(p,'taxBps',0,10000);
  taxbps:=coalesce(dm_private.food_gst_rate(p_hotel),taxbps);
  if p_action='menu.create' then insert into dm_private.ops_menu(hotel_id,name,category,unit,price_paise,tax_bps) values(p_hotel,nm,cat,dm_private.core_text(p,'unit',1,24,'pcs'),price,taxbps) returning ops_menu.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_menu x set name=nm,category=cat,unit=dm_private.core_text(p,'unit',1,24,x.unit),price_paise=price,tax_bps=taxbps where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Menu item is unavailable.';end if;end if;
 when 'menu.bulk','menu.bulk_archive','fnb.bulk_status','fnb.review_order' then
  perform dm_private.core_permission(p_hotel,'fnb',case p_action when 'menu.bulk' then 'create' when 'menu.bulk_archive' then 'delete' when 'fnb.review_order' then 'create' else 'edit' end);
  if p_action='fnb.review_order' then
   perform dm_private.core_only_keys(p,array['uploadId','bookingId','reservationId','label','items']);
   select to_jsonb(u) into rec from dm_private.ops_kot_uploads u where u.hotel_id=p_hotel and u.id=(p->>'uploadId')::uuid and u.status='review' for update;
   if rec is null then raise exception 'DM_VALIDATION:Uploaded KOT is no longer available.';end if;
   if coalesce((rec->>'booking_id')::bigint,0)<>dm_private.core_int(p,'bookingId',0,9007199254740991,0) then raise exception 'DM_VALIDATION:KOT belongs to another booking.';end if;
   if (rec->>'resource_reservation_id')::uuid is distinct from nullif(p->>'reservationId','')::uuid then raise exception 'DM_VALIDATION:KOT belongs to another reservation.';end if;
   rec:=dm_private.ops_command(p_hotel,'fnb.create',p-'uploadId');
   update dm_private.ops_kot_uploads set status='saved',order_id=(rec->>'id')::bigint where hotel_id=p_hotel and id=(p->>'uploadId')::uuid;
   return rec;
  end if;
  perform dm_private.core_only_keys(p,array['rows','status']);
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Select 1–100 rows.';end if;
  cnt:=0;
  for rowj in select * from jsonb_array_elements(p->'rows') loop
   rec:=dm_private.ops_command(p_hotel,case p_action when 'menu.bulk' then 'menu.create' when 'menu.bulk_archive' then 'menu.archive' else 'fnb.status' end,case when p_action='fnb.bulk_status' then rowj||jsonb_build_object('status',p->>'status') else rowj end);
   cnt:=cnt+1;
  end loop;
  return jsonb_build_object('count',cnt);
 when 'menu.archive' then
  perform dm_private.core_permission(p_hotel,'fnb','delete');perform dm_private.core_only_keys(p,array['id']);id:=dm_private.core_int(p,'id',1,9007199254740991);
  update dm_private.ops_menu x set active=false where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Menu item is unavailable.';end if;
 when 'fnb.create' then
  perform dm_private.core_permission(p_hotel,'fnb','create');perform dm_private.core_only_keys(p,array['bookingId','reservationId','label','items']);
  bid:=dm_private.core_int(p,'bookingId',0,9007199254740991,0);note:=dm_private.core_text(p,'label',0,100,'');
  if bid<>0 and not exists(select 1 from dm_private.core_bookings b where b.hotel_id=p_hotel and b.id=bid and b.status='checked_in') then raise exception 'DM_VALIDATION:Select a checked-in room.';end if;
  if p ? 'reservationId' then
   res_id:=dm_private.core_text(p,'reservationId',36,36)::uuid;
   if bid<>0 then raise exception 'DM_VALIDATION:Select either a room or a resource reservation.';end if;
   note:=dm_private.resource_order_target(p_hotel,res_id);
  end if;
  if bid=0 and note='' then raise exception 'DM_VALIDATION:Enter a table or customer reference.';end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 30 then raise exception 'DM_VALIDATION:Add between one and 30 restaurant items.';end if;
  net:=0;tax:=0;cnt:=0;foodRate:=dm_private.food_gst_rate(p_hotel);
  for line in select * from jsonb_array_elements(p->'items') loop
   perform dm_private.core_only_keys(line,array['menuId','qty']);mid:=dm_private.core_int(line,'menuId',1,9007199254740991);qty:=dm_private.core_int(line,'qty',1,999);
   select * into menu from dm_private.ops_menu x where x.hotel_id=p_hotel and x.id=mid and x.active;
   if not found then raise exception 'DM_VALIDATION:A selected menu item is no longer available.';end if;
   taxbps:=coalesce(foodRate,menu.tax_bps);
   price:=menu.price_paise*qty;amt:=round(price::numeric*taxbps/10000)::bigint;
   net:=net+price;tax:=tax+amt;cnt:=cnt+1;
   lines:=lines||jsonb_build_array(jsonb_build_object('line',cnt,'menuId',mid,'name',menu.name,'qty',qty,'price',menu.price_paise,'rate',taxbps,'net',price,'tax',amt));
  end loop;
  if net+tax>1000000000000 then raise exception 'DM_VALIDATION:Order total exceeds the supported limit.';end if;
  if tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  insert into dm_private.ops_orders(hotel_id,booking_id,resource_reservation_id,label,net_paise,tax_paise,created_by) values(p_hotel,nullif(bid,0),res_id,note,net,tax,auth.uid()) returning ops_orders.id into id;
  for line in select * from jsonb_array_elements(lines) loop
   insert into dm_private.ops_order_lines(hotel_id,order_id,line_no,menu_id,name,qty,price_paise,tax_bps,net_paise,tax_paise)
   values(p_hotel,id,(line->>'line')::int,(line->>'menuId')::bigint,line->>'name',(line->>'qty')::int,(line->>'price')::bigint,(line->>'rate')::int,(line->>'net')::bigint,(line->>'tax')::bigint);
  end loop;
 when 'fnb.status' then
  perform dm_private.core_permission(p_hotel,'fnb','edit');perform dm_private.core_only_keys(p,array['id','status']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);status:=dm_private.core_text(p,'status',1,20);
  select * into ord from dm_private.ops_orders x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found or not ((ord.status='pending' and status in ('preparing','cancelled')) or (ord.status='preparing' and status in ('ready','cancelled')) or (ord.status='ready' and status in ('served','cancelled'))) then raise exception 'DM_VALIDATION:This restaurant order cannot move to that status.';end if;
  update dm_private.ops_orders x set status=cmd.status where x.hotel_id=p_hotel and x.id=cmd.id;
 when 'fnb.pay' then
  perform dm_private.core_permission(p_hotel,'fnb','edit');perform dm_private.core_permission(p_hotel,'paymentManagement','create');perform dm_private.core_only_keys(p,array['id','mode','reference']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);mode:=dm_private.ops_payment_mode(p);ref:=dm_private.core_text(p,'reference',0,100,'');
  select * into ord from dm_private.ops_orders x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found or ord.booking_id is not null or ord.resource_reservation_id is not null or ord.status<>'served' then raise exception 'DM_VALIDATION:Only served standalone orders can be paid here; room orders are billed with the stay.';end if;
  if ord.tax_paise>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  cg:=round(ord.tax_paise::numeric/2)::bigint;sg:=ord.tax_paise-cg;
  select 'FNB/'||extract(year from now() at time zone 'Asia/Kolkata')::int||'/'||lpad((count(*)+1)::text,greatest(6,length((count(*)+1)::text)),'0') into note from dm_private.ops_orders x where x.hotel_id=p_hotel and x.status='paid' and extract(year from x.paid_at at time zone 'Asia/Kolkata')=extract(year from now() at time zone 'Asia/Kolkata');
  select jsonb_build_object('legalName',h.legal_name,'address',s.payload->>'address','gstin',s.payload->>'gstin','propertyStateCode',s.payload->>'propertyStateCode') into rec from dm_private.hotels h left join dm_private.workspace_sections s on s.hotel_id=h.id and s.section='settings' where h.id=p_hotel;
  update dm_private.ops_orders x set status='paid',mode=cmd.mode,reference=ref,paid_at=now(),sale_no=note,supplier_snapshot=rec where x.hotel_id=p_hotel and x.id=cmd.id;
  perform dm_private.core_post(p_hotel,'fnb_sale',id,jsonb_build_array(jsonb_build_object('a',case when mode='Cash' then 'CASH' else 'PAYMENT_CLEARING' end,'d',ord.total_paise),jsonb_build_object('a','FNB_REVENUE','c',ord.net_paise),jsonb_build_object('a','CGST_PAYABLE','c',cg),jsonb_build_object('a','SGST_PAYABLE','c',sg)));
 when 'vendor.bulk' then
  perform dm_private.core_permission(p_hotel,'expenses','create');perform dm_private.core_only_keys(p,array['rows']);
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter 1–100 vendors.';end if;
  cnt:=0;for rowj in select * from jsonb_array_elements(p->'rows') loop
   perform dm_private.ops_command(p_hotel,'vendor.create',rowj);cnt:=cnt+1;
  end loop;return jsonb_build_object('count',cnt);
 when 'expense.review' then
  perform dm_private.require_member(p_hotel,true);
  select to_jsonb(u) into rec from dm_private.ops_bill_uploads u where u.hotel_id=p_hotel and u.id=(p->>'uploadId')::uuid and u.status='review' for update;
  if rec is null then raise exception 'DM_VALIDATION:Uploaded bill is no longer available.';end if;
  rec:=dm_private.ops_command(p_hotel,'expense.create',p-'uploadId');
  update dm_private.ops_bill_uploads set status='saved',expense_id=(rec->>'id')::bigint where hotel_id=p_hotel and id=(p->>'uploadId')::uuid;
  return rec;
 when 'vendor.create','vendor.edit' then
  perform dm_private.core_permission(p_hotel,'expenses',case when p_action='vendor.create' then 'create' else 'edit' end);perform dm_private.core_only_keys(p,array['id','name','company','gstin','email','phone']);
  nm:=dm_private.core_text(p,'name',1,160);ref:=upper(dm_private.core_text(p,'gstin',0,15,''));
  if ref<>'' and ref !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' then raise exception 'DM_VALIDATION:Enter a valid GSTIN format.';end if;
  if p_action='vendor.create' then insert into dm_private.ops_vendors(hotel_id,name,company,gstin,email,phone) values(p_hotel,nm,dm_private.core_text(p,'company',0,160,''),ref,dm_private.core_text(p,'email',0,254,''),dm_private.core_text(p,'phone',0,25,'')) returning ops_vendors.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_vendors x set name=nm,company=dm_private.core_text(p,'company',0,160,''),gstin=ref,email=dm_private.core_text(p,'email',0,254,''),phone=dm_private.core_text(p,'phone',0,25,'') where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Vendor is unavailable.';end if;end if;
 when 'vendor.archive' then
  perform dm_private.core_permission(p_hotel,'expenses','delete');perform dm_private.core_only_keys(p,array['id']);id:=dm_private.core_int(p,'id',1,9007199254740991);
  update dm_private.ops_vendors x set active=false where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Vendor is unavailable.';end if;
 when 'expense.create','expense.edit' then
  perform dm_private.core_permission(p_hotel,'expenses',case when p_action='expense.create' then 'create' else 'edit' end);perform dm_private.core_only_keys(p,array['id','vendorId','purchaseId','invoiceRef','invoiceDate','category','description','taxablePaise','cgstPaise','sgstPaise','igstPaise']);
  vid:=dm_private.core_int(p,'vendorId',1,9007199254740991);pid:=dm_private.core_int(p,'purchaseId',0,9007199254740991,0);
  select * into vend from dm_private.ops_vendors x where x.hotel_id=p_hotel and x.id=vid and x.active;if not found then raise exception 'DM_VALIDATION:Select an active vendor.';end if;
  if pid>0 and not exists(select 1 from dm_private.ops_purchases x where x.hotel_id=p_hotel and x.id=pid and x.vendor_id=vid and x.status='received') then raise exception 'DM_VALIDATION:Select a received purchase order for this vendor.';end if;
  ref:=upper(dm_private.core_text(p,'invoiceRef',1,100));d:=dm_private.core_date(p,'invoiceDate');
  if d>(now() at time zone 'Asia/Kolkata')::date then raise exception 'DM_VALIDATION:Bill date cannot be in the future.';end if;
  cat:=dm_private.core_text(p,'category',1,80);note:=dm_private.core_text(p,'description',0,500,'');
  net:=dm_private.core_int(p,'taxablePaise',1,1000000000000);cg:=dm_private.core_int(p,'cgstPaise',0,1000000000000,0);sg:=dm_private.core_int(p,'sgstPaise',0,1000000000000,0);ig:=dm_private.core_int(p,'igstPaise',0,1000000000000,0);
  if (ig>0 and cg+sg>0) or cg+sg+ig>net or (cg+sg+ig>0 and vend.gstin='') then raise exception 'DM_VALIDATION:Check the GST amounts and supplier GSTIN.';end if;
  if p_action='expense.create' then
   insert into dm_private.ops_expenses(hotel_id,vendor_id,purchase_id,vendor_gstin,invoice_ref,invoice_date,category,description,taxable_paise,cgst_paise,sgst_paise,igst_paise,created_by)
   values(p_hotel,vid,nullif(pid,0),vend.gstin,ref,d,cat,note,net,cg,sg,ig,auth.uid()) returning ops_expenses.id into id;
  else
   id:=dm_private.core_int(p,'id',1,9007199254740991);
   update dm_private.ops_expenses x set vendor_id=vid,purchase_id=nullif(pid,0),vendor_gstin=vend.gstin,invoice_ref=ref,invoice_date=d,category=cat,description=note,taxable_paise=net,cgst_paise=cg,sgst_paise=sg,igst_paise=ig,status='draft' where x.hotel_id=p_hotel and x.id=cmd.id and x.status in ('draft','rejected');
   if not found then raise exception 'DM_VALIDATION:Only draft or rejected bills can be edited.';end if;
  end if;
 when 'expense.submit','expense.approve','expense.reject','expense.cancel' then
  perform dm_private.core_permission(p_hotel,'expenses',case p_action when 'expense.approve' then 'approve' when 'expense.reject' then 'reject' when 'expense.cancel' then 'delete' else 'edit' end);perform dm_private.core_only_keys(p,array['id']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);select * into exp from dm_private.ops_expenses x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found then raise exception 'DM_VALIDATION:Bill not found.';end if;
  status:=case p_action when 'expense.submit' then 'submitted' when 'expense.approve' then 'approved' when 'expense.reject' then 'rejected' else 'cancelled' end;
  if not ((status='submitted' and exp.status in ('draft','rejected')) or (status in ('approved','rejected') and exp.status='submitted') or (status='cancelled' and exp.status in ('draft','rejected'))) then raise exception 'DM_VALIDATION:This bill cannot move to that status.';end if;
  update dm_private.ops_expenses x set status=cmd.status,approved_at=case when cmd.status='approved' then now() else x.approved_at end where x.hotel_id=p_hotel and x.id=cmd.id;
  if status='approved' then perform dm_private.core_post(p_hotel,'expense_approval',id,jsonb_build_array(jsonb_build_object('a','OPERATING_EXPENSE','d',exp.total_paise),jsonb_build_object('a','ACCOUNTS_PAYABLE','c',exp.total_paise)));end if;
 when 'expense.pay' then
  perform dm_private.core_permission(p_hotel,'expenses','markpaid');perform dm_private.core_only_keys(p,array['id','amountPaise','mode','reference']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);amt:=dm_private.core_int(p,'amountPaise',1,1000000000000);mode:=dm_private.ops_payment_mode(p);ref:=dm_private.core_text(p,'reference',0,100,'');
  select * into exp from dm_private.ops_expenses x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found or exp.status<>'approved' or amt>exp.total_paise-exp.paid_paise then raise exception 'DM_VALIDATION:Payment must be within the approved outstanding bill balance.';end if;
  insert into dm_private.ops_expense_payments(hotel_id,expense_id,amount_paise,mode,reference,created_by) values(p_hotel,id,amt,mode,ref,auth.uid()) returning ops_expense_payments.id into pid;
  update dm_private.ops_expenses x set paid_paise=x.paid_paise+amt,status=case when x.paid_paise+amt=x.total_paise then 'paid' else 'approved' end where x.hotel_id=p_hotel and x.id=cmd.id;
  perform dm_private.core_post(p_hotel,'expense_payment',pid,jsonb_build_array(jsonb_build_object('a','ACCOUNTS_PAYABLE','d',amt),jsonb_build_object('a',case when mode='Cash' then 'CASH' else 'PAYMENT_CLEARING' end,'c',amt)));
 when 'stock.bulk' then
  perform dm_private.core_permission(p_hotel,'inventory','create');perform dm_private.core_only_keys(p,array['rows']);
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Enter 1–100 stock items.';end if;
  cnt:=0;for rowj in select * from jsonb_array_elements(p->'rows') loop perform dm_private.ops_command(p_hotel,'stock.create',rowj);cnt:=cnt+1;end loop;return jsonb_build_object('count',cnt);
 when 'stock.create','stock.edit' then
  perform dm_private.core_permission(p_hotel,'inventory',case when p_action='stock.create' then 'create' else 'edit' end);perform dm_private.core_only_keys(p,array['id','name','unit','reorderMilli','sku','category','costPaise']);
  nm:=dm_private.core_text(p,'name',1,160);cat:=dm_private.core_text(p,'unit',1,25);qty:=dm_private.core_int(p,'reorderMilli',0,1000000000000);
  if p_action='stock.create' then insert into dm_private.ops_stock(hotel_id,name,unit,reorder_milli,sku,category,cost_paise) values(p_hotel,nm,cat,qty,dm_private.core_text(p,'sku',0,60,''),dm_private.core_text(p,'category',0,80,''),dm_private.core_int(p,'costPaise',0,1000000000,0)) returning ops_stock.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_stock x set name=nm,reorder_milli=qty,sku=dm_private.core_text(p,'sku',0,60,x.sku),category=dm_private.core_text(p,'category',0,80,x.category),cost_paise=dm_private.core_int(p,'costPaise',0,1000000000,x.cost_paise) where x.hotel_id=p_hotel and x.id=cmd.id and x.active and x.unit=cat;if not found then raise exception 'DM_VALIDATION:Stock item unavailable. Unit cannot be changed after creation.';end if;end if;
 when 'stock.move' then
  perform dm_private.core_permission(p_hotel,'inventory','edit');perform dm_private.core_only_keys(p,array['id','kind','qtyMilli','note']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);qty:=dm_private.core_int(p,'qtyMilli',1,1000000000000);typ:=dm_private.core_text(p,'kind',1,20);note:=dm_private.core_text(p,'note',1,300);
  if typ not in ('receipt','issue') then raise exception 'DM_VALIDATION:Select receipt or issue.';end if;if typ='issue' then qty:=-qty;end if;
  update dm_private.ops_stock x set on_hand_milli=x.on_hand_milli+qty where x.hotel_id=p_hotel and x.id=cmd.id and x.active and x.on_hand_milli+qty>=0;if not found then raise exception 'DM_VALIDATION:Stock item unavailable or insufficient balance.';end if;
  insert into dm_private.ops_stock_moves(hotel_id,item_id,delta_milli,kind,note,created_by) values(p_hotel,id,qty,typ,note,auth.uid());
 when 'purchase.create' then
  perform dm_private.core_permission(p_hotel,'procurement','create');perform dm_private.core_only_keys(p,array['vendorId','itemId','qtyMilli','unitCostPaise','note']);
  vid:=dm_private.core_int(p,'vendorId',1,9007199254740991);mid:=dm_private.core_int(p,'itemId',1,9007199254740991);qty:=dm_private.core_int(p,'qtyMilli',1,1000000000000);price:=dm_private.core_int(p,'unitCostPaise',1,1000000000);
  if not exists(select 1 from dm_private.ops_vendors x where x.hotel_id=p_hotel and x.id=vid and x.active) or not exists(select 1 from dm_private.ops_stock x where x.hotel_id=p_hotel and x.id=mid and x.active) then raise exception 'DM_VALIDATION:Select an active vendor and stock item.';end if;
  total:=round(qty::numeric*price/1000)::bigint;if total not between 1 and 1000000000000 then raise exception 'DM_VALIDATION:Purchase total exceeds the supported range.';end if;
  insert into dm_private.ops_purchases(hotel_id,vendor_id,item_id,qty_milli,unit_cost_paise,total_paise,note,created_by) values(p_hotel,vid,mid,qty,price,total,dm_private.core_text(p,'note',0,300,''),auth.uid()) returning ops_purchases.id into id;
 when 'purchase.submit','purchase.approve','purchase.reject','purchase.receive','purchase.cancel' then
  perform dm_private.core_permission(p_hotel,'procurement',case p_action when 'purchase.approve' then 'approve' when 'purchase.reject' then 'reject' when 'purchase.cancel' then 'delete' else 'edit' end);perform dm_private.core_only_keys(p,array['id']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);select * into po from dm_private.ops_purchases x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found then raise exception 'DM_VALIDATION:Purchase order not found.';end if;
  status:=case p_action when 'purchase.submit' then 'submitted' when 'purchase.approve' then 'approved' when 'purchase.reject' then 'rejected' when 'purchase.receive' then 'received' else 'cancelled' end;
  if not ((status='submitted' and po.status='draft') or (status in ('approved','rejected') and po.status='submitted') or (status='received' and po.status='approved') or (status='cancelled' and po.status in ('draft','rejected'))) then raise exception 'DM_VALIDATION:This purchase order cannot move to that status.';end if;
  if status='received' then
   perform dm_private.core_permission(p_hotel,'inventory','edit');
   update dm_private.ops_stock x set on_hand_milli=x.on_hand_milli+po.qty_milli where x.hotel_id=p_hotel and x.id=po.item_id and x.active;if not found then raise exception 'DM_VALIDATION:Stock item unavailable.';end if;
   insert into dm_private.ops_stock_moves(hotel_id,item_id,purchase_id,delta_milli,kind,note,created_by) values(p_hotel,po.item_id,id,po.qty_milli,'purchase_receipt','Purchase order received',auth.uid());
  end if;
  update dm_private.ops_purchases x set status=cmd.status,received_at=case when cmd.status='received' then now() else null end where x.hotel_id=p_hotel and x.id=cmd.id;
 when 'gst.import','bank.import' then
  perform dm_private.core_permission(p_hotel,case when p_action='gst.import' then 'gstReconciliation' else 'reconciliation' end,'upload');perform dm_private.core_only_keys(p,array['rows']);
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'DM_VALIDATION:Import 1 to 100 rows per batch.';end if;
  cnt:=0;
  for rowj in select * from jsonb_array_elements(p->'rows') loop
   if p_action='gst.import' then
    perform dm_private.core_only_keys(rowj,array['gstin','invoiceRef','invoiceDate','taxablePaise','cgstPaise','sgstPaise','igstPaise']);
    nm:=upper(dm_private.core_text(rowj,'gstin',15,15));ref:=upper(dm_private.core_text(rowj,'invoiceRef',1,100));d:=dm_private.core_date(rowj,'invoiceDate');
    net:=dm_private.core_int(rowj,'taxablePaise',0,1000000000000);cg:=dm_private.core_int(rowj,'cgstPaise',0,1000000000000,0);sg:=dm_private.core_int(rowj,'sgstPaise',0,1000000000000,0);ig:=dm_private.core_int(rowj,'igstPaise',0,1000000000000,0);
    if nm !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or (ig>0 and cg+sg>0) then raise exception 'DM_VALIDATION:Check GSTIN and tax values in the import.';end if;
    insert into dm_private.ops_gst_import(hotel_id,gstin,invoice_ref,invoice_date,taxable_paise,cgst_paise,sgst_paise,igst_paise,created_by) values(p_hotel,nm,ref,d,net,cg,sg,ig,auth.uid())
    on conflict(hotel_id,gstin,invoice_ref,invoice_date) do nothing;
    if not found and exists(select 1 from dm_private.ops_gst_import x where x.hotel_id=p_hotel and x.gstin=nm and x.invoice_ref=ref and x.invoice_date=d and (x.taxable_paise,x.cgst_paise,x.sgst_paise,x.igst_paise) is distinct from (net,cg,sg,ig)) then raise exception 'DM_VALIDATION:Import contains a changed invoice already recorded. Review it separately.';end if;
   else
    perform dm_private.core_only_keys(rowj,array['bankLabel','transactionDate','reference','direction','amountPaise','description']);
    nm:=dm_private.core_text(rowj,'bankLabel',1,80);ref:=dm_private.core_text(rowj,'reference',1,100);d:=dm_private.core_date(rowj,'transactionDate');dir:=dm_private.core_text(rowj,'direction',1,6);amt:=dm_private.core_int(rowj,'amountPaise',1,1000000000000);
    if dir not in ('credit','debit') then raise exception 'DM_VALIDATION:Bank direction must be credit or debit.';end if;
    insert into dm_private.ops_bank_import(hotel_id,bank_label,transaction_date,reference,direction,amount_paise,description,created_by) values(p_hotel,nm,d,ref,dir,amt,dm_private.core_text(rowj,'description',0,300,''),auth.uid()) on conflict do nothing;
   end if;
   if found then cnt:=cnt+1;end if;
  end loop;
  return jsonb_build_object('imported',cnt);
 when 'bank.match','bank.unmatch' then
  perform dm_private.core_permission(p_hotel,'reconciliation','run');perform dm_private.core_only_keys(p,array['id']);
  id:=dm_private.core_int(p,'id',1,9007199254740991);select * into bank from dm_private.ops_bank_import x where x.hotel_id=p_hotel and x.id=cmd.id for update;
  if not found then raise exception 'DM_VALIDATION:Bank row not found.';end if;
  if p_action='bank.unmatch' then
   if bank.matched_id is null then raise exception 'DM_VALIDATION:This row is not matched.';end if;
   update dm_private.ops_bank_import x set matched_source=null,matched_id=null,matched_at=null where x.hotel_id=p_hotel and x.id=cmd.id;
  else
   if bank.matched_id is not null then raise exception 'DM_VALIDATION:This row is already matched.';end if;
   select count(*) into cnt from dm_private.ops_bank_candidates(p_hotel) x where upper(trim(x.reference))=upper(trim(bank.reference)) and x.direction=bank.direction and x.amount_paise=bank.amount_paise and abs(x.record_date-bank.transaction_date)<=7;
   if cnt<>1 then raise exception 'DM_VALIDATION:No unique exact payment reference, amount and direction match within seven days.';end if;
   select * into candidate from dm_private.ops_bank_candidates(p_hotel) x where upper(trim(x.reference))=upper(trim(bank.reference)) and x.direction=bank.direction and x.amount_paise=bank.amount_paise and abs(x.record_date-bank.transaction_date)<=7;
   update dm_private.ops_bank_import x set matched_source=candidate.source,matched_id=candidate.record_id,matched_at=now() where x.hotel_id=p_hotel and x.id=cmd.id;
  end if;
 else raise exception 'Unknown module command' using errcode='22023';
 end case;
 return jsonb_build_object('id',id);
end $function$;
commit;
