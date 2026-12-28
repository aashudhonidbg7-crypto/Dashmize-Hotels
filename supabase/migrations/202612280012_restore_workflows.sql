begin;
alter table dm_private.ops_menu add column unit text not null default 'pcs' check(length(unit) between 1 and 24);
-- KOT attachments are immutable private files and explicit review records.
create table dm_private.ops_kot_uploads(
 hotel_id uuid not null references dm_private.hotels(id), id uuid not null, booking_id bigint,
 file_name text not null check(length(file_name) between 1 and 255), reference text not null default '',
 status text not null default 'review' check(status in ('review','saved','discarded')), order_id bigint,
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id)
);
alter table dm_private.ops_kot_uploads enable row level security;
revoke all on dm_private.ops_kot_uploads from public,anon,authenticated;
create function public.dm_kot_register(p_hotel uuid,p_id uuid,p_booking bigint,p_name text,p_reference text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 if p_booking is not null and not exists(select 1 from dm_private.core_bookings where hotel_id=p_hotel and id=p_booking and status='checked_in') then raise exception 'DM_VALIDATION:Select a checked-in booking.';end if;
 if not exists(select 1 from storage.objects where bucket_id='dashmize-private' and name=p_hotel::text||'/attachments/kot_'||p_id::text) then raise exception 'DM_VALIDATION:File was not uploaded.';end if;
 insert into dm_private.ops_kot_uploads(hotel_id,id,booking_id,file_name,reference,created_by) values(p_hotel,p_id,p_booking,p_name,left(coalesce(p_reference,''),100),auth.uid());
end $$;
create function public.dm_kot_uploads(p_hotel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 return coalesce((select jsonb_agg(to_jsonb(u)-'hotel_id'-'created_by' order by created_at) from dm_private.ops_kot_uploads u where hotel_id=p_hotel and status<>'discarded'),'[]');
end $$;
create function public.dm_kot_discard(p_hotel uuid,p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 update dm_private.ops_kot_uploads set status='discarded' where hotel_id=p_hotel and id=p_id and status='review';
 if not found then raise exception 'DM_VALIDATION:KOT is no longer available.';end if;
end $$;
revoke all on function public.dm_kot_register(uuid,uuid,bigint,text,text),public.dm_kot_uploads(uuid),public.dm_kot_discard(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dm_kot_register(uuid,uuid,bigint,text,text),public.dm_kot_uploads(uuid),public.dm_kot_discard(uuid,uuid) to authenticated;
-- Prevent checkout when a linked handwritten order needs review.
create or replace function dm_private.ops_guard_checkout() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status is distinct from new.status and new.status='checked_out' and (exists(select 1 from dm_private.ops_orders where hotel_id=new.hotel_id and booking_id=new.id and status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads where hotel_id=new.hotel_id and booking_id=new.id and status='review')) then
  raise exception 'DM_VALIDATION:Complete or cancel pending restaurant orders and KOT reviews before checkout.';
 end if;
 return new;
end $$;

create or replace function dm_private.ops_command(p_hotel uuid,p_action text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
<<cmd>>
declare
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
  if p_action='menu.create' then insert into dm_private.ops_menu(hotel_id,name,category,unit,price_paise,tax_bps) values(p_hotel,nm,cat,dm_private.core_text(p,'unit',1,24,'pcs'),price,taxbps) returning ops_menu.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_menu x set name=nm,category=cat,unit=dm_private.core_text(p,'unit',1,24,x.unit),price_paise=price,tax_bps=taxbps where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Menu item is unavailable.';end if;end if;
 when 'menu.bulk','menu.bulk_archive','fnb.bulk_status','fnb.review_order' then
  perform dm_private.core_permission(p_hotel,'fnb',case p_action when 'menu.bulk' then 'create' when 'menu.bulk_archive' then 'delete' when 'fnb.review_order' then 'create' else 'edit' end);
  if p_action='fnb.review_order' then
   perform dm_private.core_only_keys(p,array['uploadId','bookingId','label','items']);
   select to_jsonb(u) into rec from dm_private.ops_kot_uploads u where u.hotel_id=p_hotel and u.id=(p->>'uploadId')::uuid and u.status='review' for update;
   if rec is null then raise exception 'DM_VALIDATION:Uploaded KOT is no longer available.';end if;
   if coalesce((rec->>'booking_id')::bigint,0)<>dm_private.core_int(p,'bookingId',0,9007199254740991,0) then raise exception 'DM_VALIDATION:KOT belongs to another booking.';end if;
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
  perform dm_private.core_permission(p_hotel,'fnb','create');perform dm_private.core_only_keys(p,array['bookingId','label','items']);
  bid:=dm_private.core_int(p,'bookingId',0,9007199254740991,0);note:=dm_private.core_text(p,'label',0,100,'');
  if bid<>0 and not exists(select 1 from dm_private.core_bookings b where b.hotel_id=p_hotel and b.id=bid and b.status='checked_in') then raise exception 'DM_VALIDATION:Select a checked-in room.';end if;
  if bid=0 and note='' then raise exception 'DM_VALIDATION:Enter a table or customer reference.';end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 30 then raise exception 'DM_VALIDATION:Add between one and 30 restaurant items.';end if;
  net:=0;tax:=0;cnt:=0;
  for line in select * from jsonb_array_elements(p->'items') loop
   perform dm_private.core_only_keys(line,array['menuId','qty']);mid:=dm_private.core_int(line,'menuId',1,9007199254740991);qty:=dm_private.core_int(line,'qty',1,999);
   select * into menu from dm_private.ops_menu x where x.hotel_id=p_hotel and x.id=mid and x.active;
   if not found then raise exception 'DM_VALIDATION:A selected menu item is no longer available.';end if;
   price:=menu.price_paise*qty;amt:=round(price::numeric*menu.tax_bps/10000)::bigint;
   net:=net+price;tax:=tax+amt;cnt:=cnt+1;
   lines:=lines||jsonb_build_array(jsonb_build_object('line',cnt,'menuId',mid,'name',menu.name,'qty',qty,'price',menu.price_paise,'rate',menu.tax_bps,'net',price,'tax',amt));
  end loop;
  if net+tax>1000000000000 then raise exception 'DM_VALIDATION:Order total exceeds the supported limit.';end if;
  if tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  insert into dm_private.ops_orders(hotel_id,booking_id,label,net_paise,tax_paise,created_by) values(p_hotel,nullif(bid,0),note,net,tax,auth.uid()) returning ops_orders.id into id;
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
  if not found or ord.booking_id is not null or ord.status<>'served' then raise exception 'DM_VALIDATION:Only served standalone orders can be paid here; room orders are billed with the stay.';end if;
  if ord.tax_paise>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  cg:=round(ord.tax_paise::numeric/2)::bigint;sg:=ord.tax_paise-cg;
  select 'FNB/'||extract(year from now() at time zone 'Asia/Kolkata')::int||'/'||lpad((count(*)+1)::text,greatest(6,length((count(*)+1)::text)),'0') into note from dm_private.ops_orders x where x.hotel_id=p_hotel and x.status='paid' and extract(year from x.paid_at at time zone 'Asia/Kolkata')=extract(year from now() at time zone 'Asia/Kolkata');
  select jsonb_build_object('legalName',h.legal_name,'address',s.payload->>'address','gstin',s.payload->>'gstin','propertyStateCode',s.payload->>'propertyStateCode') into rec from dm_private.hotels h left join dm_private.workspace_sections s on s.hotel_id=h.id and s.section='settings' where h.id=p_hotel;
  update dm_private.ops_orders x set status='paid',mode=cmd.mode,reference=ref,paid_at=now(),sale_no=note,supplier_snapshot=rec where x.hotel_id=p_hotel and x.id=cmd.id;
  perform dm_private.core_post(p_hotel,'fnb_sale',id,jsonb_build_array(jsonb_build_object('a',case when mode='Cash' then 'CASH' else 'PAYMENT_CLEARING' end,'d',ord.total_paise),jsonb_build_object('a','FNB_REVENUE','c',ord.net_paise),jsonb_build_object('a','CGST_PAYABLE','c',cg),jsonb_build_object('a','SGST_PAYABLE','c',sg)));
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
 when 'stock.create','stock.edit' then
  perform dm_private.core_permission(p_hotel,'inventory',case when p_action='stock.create' then 'create' else 'edit' end);perform dm_private.core_only_keys(p,array['id','name','unit','reorderMilli']);
  nm:=dm_private.core_text(p,'name',1,160);cat:=dm_private.core_text(p,'unit',1,25);qty:=dm_private.core_int(p,'reorderMilli',0,1000000000000);
  if p_action='stock.create' then insert into dm_private.ops_stock(hotel_id,name,unit,reorder_milli) values(p_hotel,nm,cat,qty) returning ops_stock.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_stock x set name=nm,reorder_milli=qty where x.hotel_id=p_hotel and x.id=cmd.id and x.active and x.unit=cat;if not found then raise exception 'DM_VALIDATION:Stock item unavailable. Unit cannot be changed after creation.';end if;end if;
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
end $$;
create or replace function dm_private.ops_access(p_hotel uuid,p_action text) returns void language plpgsql stable set search_path='' as $$
declare family text:=split_part(p_action,'.',1); verb text:=split_part(p_action,'.',2); mod text; act text;
begin
 mod:=case family when 'menu' then 'fnb' when 'fnb' then 'fnb' when 'vendor' then 'expenses' when 'expense' then 'expenses' when 'stock' then 'inventory' when 'purchase' then 'procurement' when 'gst' then 'gstReconciliation' when 'bank' then 'reconciliation' else null end;
 if mod is null then raise exception 'Unknown module';end if;
 act:=case verb when 'create' then 'create' when 'bulk' then 'create' when 'bulk_archive' then 'delete' when 'review_order' then 'create' when 'archive' then 'delete' when 'cancel' then 'delete' when 'approve' then 'approve' when 'reject' then 'reject' when 'import' then 'upload' when 'match' then 'run' when 'unmatch' then 'run' when 'pay' then case when family='expense' then 'markpaid' else 'edit' end else 'edit' end;
 perform dm_private.core_permission(p_hotel,mod,act);
 if p_action='fnb.pay' then perform dm_private.core_permission(p_hotel,'paymentManagement','create');end if;
 if p_action='purchase.receive' then perform dm_private.core_permission(p_hotel,'inventory','edit');end if;
end $$;
create or replace function dm_private.core_finance(p_hotel uuid,p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i bigint; bid bigint; b dm_private.core_bookings; g dm_private.core_guests; r dm_private.core_rooms; inv dm_private.core_invoice; pol dm_private.core_tax_policy;
 n integer; basis integer; room_total bigint; extras bigint; disc bigint; taxable bigint; tax bigint; cg bigint; sg bigint; total bigint; paid bigint; amt bigint;
 fnb_net bigint:=0; fnb_tax bigint:=0; fnb_items jsonb:='[]'; room_cg bigint; room_sg bigint; mode text; ref text; account_name text; settings jsonb; no text; issued date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 case p_action
 when 'tax.configure' then
  perform dm_private.require_member(p_hotel,true);
  perform dm_private.core_only_keys(p,array['enabled','thresholdPaise','lowBps','highBps','effectiveFrom','effectiveTo']);
  if jsonb_typeof(p->'enabled') is distinct from 'boolean' then raise exception 'Tax enabled flag required';end if;
  insert into dm_private.core_tax_policy(hotel_id,enabled,threshold_paise,low_bps,high_bps,effective_from,effective_to,updated_by)
  values(p_hotel,(p->>'enabled')::boolean,dm_private.core_int(p,'thresholdPaise',0,1000000000),dm_private.core_int(p,'lowBps',0,10000),dm_private.core_int(p,'highBps',0,10000),dm_private.core_date(p,'effectiveFrom'),dm_private.core_date(p,'effectiveTo'),auth.uid())
  on conflict(hotel_id) do update set enabled=excluded.enabled,threshold_paise=excluded.threshold_paise,low_bps=excluded.low_bps,high_bps=excluded.high_bps,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=now(),updated_by=auth.uid();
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
  if not found or b.check_in<pol.effective_from or b.check_out-1>pol.effective_to or issued<pol.effective_from or issued>pol.effective_to then raise exception 'DM_VALIDATION:Configure the room tax policy for the stay and invoice date in Business Settings.';end if;
  settings:=dm_private.workspace_data(p_hotel)->'settings';
  if pol.enabled and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then raise exception 'DM_VALIDATION:Set matching supplier GSTIN and property state in Business Settings.';end if;
  select * into g from dm_private.core_guests where hotel_id=p_hotel and id=b.guest_id;
  select * into r from dm_private.core_rooms where hotel_id=p_hotel and id=b.room_id;
  n:=b.check_out-b.check_in; room_total:=b.rate_paise*n;extras:=b.extra_paise+b.early_paise;
  disc:=dm_private.core_int(p,'discountPaise',0,room_total,0);taxable:=room_total+extras-disc;
  if exists(select 1 from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and booking_id=bid and status='review') then raise exception 'DM_VALIDATION:Complete all restaurant orders before issuing the invoice.';end if;
  select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into fnb_net,fnb_tax from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  if fnb_tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  select coalesce(jsonb_agg(jsonb_build_object('name',l.name,'qty',l.qty,'rate',l.price_paise::numeric/100,'amount',l.net_paise::numeric/100,'gst',l.tax_paise::numeric/100,'gstRate',l.tax_bps::numeric/100) order by l.order_id,l.line_no),'[]') into fnb_items
    from dm_private.ops_order_lines l join dm_private.ops_orders o on o.hotel_id=l.hotel_id and o.id=l.order_id where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  basis:=case when not pol.enabled then 0 when b.rate_paise<=pol.threshold_paise then pol.low_bps else pol.high_bps end;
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
end $$;

create function public.dm_invoice_quote(p_hotel uuid,p_booking bigint,p_discount bigint default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b dm_private.core_bookings; pol dm_private.core_tax_policy; room bigint; extras bigint; rn bigint; rt bigint; fn bigint; ft bigint; paid bigint; rate int; settings jsonb; msg text; items jsonb; issued date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 perform dm_private.core_permission(p_hotel,'billing','view');
 select * into b from dm_private.core_bookings where hotel_id=p_hotel and id=p_booking and status='checked_out';
 if not found then raise exception 'DM_VALIDATION:Select a completed stay.';end if;
 room:=b.rate_paise*(b.check_out-b.check_in);extras:=b.extra_paise+b.early_paise;
 if p_discount is null or p_discount<0 or p_discount>room then raise exception 'DM_VALIDATION:Discount cannot exceed the accommodation amount.';end if;
 select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
 if not found or b.check_in<pol.effective_from or b.check_out-1>pol.effective_to or issued<pol.effective_from or issued>pol.effective_to then msg:='Configure the room tax policy in Business Settings before issuing the invoice.';end if;
 settings:=dm_private.workspace_data(p_hotel)->'settings';
 if pol.enabled and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then msg:='Set the supplier GSTIN and matching property state in Business Settings.';end if;
 if exists(select 1 from dm_private.ops_orders o where hotel_id=p_hotel and booking_id=p_booking and status in ('pending','preparing','ready')) or exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and booking_id=p_booking and status='review') then msg:='Complete pending food orders and KOT reviews first.';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'orders','[]')) o where o->>'bookingId'=p_booking::text and coalesce(o->>'status','') not in ('cancelled','void')) then msg:='Review older F&B charges before issuing the invoice.';end if;
 select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into fn,ft from dm_private.ops_orders where hotel_id=p_hotel and booking_id=p_booking and status='served';
 select coalesce(jsonb_agg(jsonb_build_object('item',l.name,'qty',l.qty,'amount',l.net_paise,'gst',l.tax_paise) order by l.order_id,l.line_no),'[]') into items from dm_private.ops_order_lines l join dm_private.ops_orders o on o.hotel_id=l.hotel_id and o.id=l.order_id where o.hotel_id=p_hotel and o.booking_id=p_booking and o.status='served';
 if ft>0 and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then msg:='Set the supplier GSTIN and matching property state in Business Settings.';end if;
 rate:=case when not pol.enabled then 0 when b.rate_paise<=pol.threshold_paise then pol.low_bps else pol.high_bps end;
 rn:=room+extras-p_discount;rt:=case when rate is null then null else round(rn::numeric*rate/10000)::bigint end;
 paid:=dm_private.core_paid(p_hotel,p_booking);
 if paid>rn+rt+fn+ft then msg:='Advance exceeds the invoice total; review the refund.';end if;
 return jsonb_build_object('room',room,'extras',extras,'discount',p_discount,'food',fn,'foodTax',ft,'roomTax',rt,'advance',paid,'total',rn+rt+fn+ft,'outstanding',rn+rt+fn+ft-paid,'items',items,'validation',msg);
end $$;
revoke all on function public.dm_invoice_quote(uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function public.dm_invoice_quote(uuid,bigint,bigint) to authenticated;

commit;
