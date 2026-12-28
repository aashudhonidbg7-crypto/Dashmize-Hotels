-- Authoritative operations: restaurant, vendor bills, stock, procurement, imported reconciliation.
-- Independent of browser snapshots. All writes enter dm_core_command with tenant/role checks,
-- a tenant-row lock, idempotency, and an audit event. Prices are INR integer paise.
begin;
create table dm_private.ops_menu(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 name text not null check(length(name) between 1 and 160), category text not null check(length(category) between 1 and 80),
 price_paise bigint not null check(price_paise between 1 and 1000000000), tax_bps integer not null check(tax_bps between 0 and 10000),
 active boolean not null default true, created_at timestamptz not null default now(), primary key(hotel_id,id)
);
create unique index ops_menu_name on dm_private.ops_menu(hotel_id,lower(name)) where active;
create table dm_private.ops_orders(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 booking_id bigint, label text not null default '', status text not null default 'pending' check(status in ('pending','preparing','ready','served','cancelled','invoiced','paid')),
 net_paise bigint not null check(net_paise>0), tax_paise bigint not null check(tax_paise>=0),
 total_paise bigint generated always as (net_paise+tax_paise) stored,
 mode text, reference text, paid_at timestamptz, invoice_id bigint, sale_no text, supplier_snapshot jsonb,
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), foreign key(hotel_id,booking_id) references dm_private.core_bookings(hotel_id,id),
 foreign key(hotel_id,invoice_id) references dm_private.core_invoice(hotel_id,id),
 check((status='paid')=(paid_at is not null)), check((status='paid')=(sale_no is not null)), check((status='invoiced')=(invoice_id is not null)),
 check(status<>'paid' or (booking_id is null and mode in ('Cash','UPI','Net Banking','Card') and (mode='Cash' or length(reference)>0))),
 check(status<>'invoiced' or booking_id is not null)
);
create index ops_orders_booking on dm_private.ops_orders(hotel_id,booking_id,status);
create index ops_orders_date on dm_private.ops_orders(hotel_id,created_at desc);
create index ops_orders_invoice on dm_private.ops_orders(hotel_id,invoice_id) where invoice_id is not null;
create unique index ops_orders_sale_no on dm_private.ops_orders(hotel_id,sale_no) where sale_no is not null;
create unique index ops_orders_reference on dm_private.ops_orders(hotel_id,mode,reference) where reference is not null and reference<>'';
create table dm_private.ops_order_lines(
 hotel_id uuid not null, order_id bigint not null, line_no integer not null, menu_id bigint not null,
 name text not null, qty integer not null check(qty between 1 and 999), price_paise bigint not null check(price_paise>0),
 tax_bps integer not null check(tax_bps between 0 and 10000), net_paise bigint not null check(net_paise=qty*price_paise),
 tax_paise bigint not null check(tax_paise=round(net_paise::numeric*tax_bps/10000)::bigint),
 primary key(hotel_id,order_id,line_no), foreign key(hotel_id,order_id) references dm_private.ops_orders(hotel_id,id), foreign key(hotel_id,menu_id) references dm_private.ops_menu(hotel_id,id)
);
create index ops_order_lines_menu on dm_private.ops_order_lines(hotel_id,menu_id);
create table dm_private.ops_vendors(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 name text not null, company text not null default '', gstin text not null default '' check(gstin='' or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$'),
 email text not null default '', phone text not null default '', active boolean not null default true,
 created_at timestamptz not null default now(), primary key(hotel_id,id)
);
create unique index ops_vendor_name on dm_private.ops_vendors(hotel_id,lower(name),lower(company)) where active;
create table dm_private.ops_stock(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 name text not null, unit text not null, reorder_milli bigint not null check(reorder_milli>=0), on_hand_milli bigint not null default 0 check(on_hand_milli>=0),
 active boolean not null default true, created_at timestamptz not null default now(), primary key(hotel_id,id)
);
create unique index ops_stock_name on dm_private.ops_stock(hotel_id,lower(name)) where active;
create table dm_private.ops_purchases(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 vendor_id bigint not null, item_id bigint not null, qty_milli bigint not null check(qty_milli>0),
 unit_cost_paise bigint not null check(unit_cost_paise>0), total_paise bigint not null check(total_paise=round(qty_milli::numeric*unit_cost_paise/1000)::bigint and total_paise>0),
 status text not null default 'draft' check(status in ('draft','submitted','approved','received','rejected','cancelled')),
 note text not null default '', received_at timestamptz, created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), foreign key(hotel_id,vendor_id) references dm_private.ops_vendors(hotel_id,id), foreign key(hotel_id,item_id) references dm_private.ops_stock(hotel_id,id),
 check((status='received')=(received_at is not null))
);
create index ops_purchase_vendor on dm_private.ops_purchases(hotel_id,vendor_id);
create index ops_purchase_item on dm_private.ops_purchases(hotel_id,item_id);
create table dm_private.ops_stock_moves(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 item_id bigint not null, purchase_id bigint, delta_milli bigint not null check(delta_milli<>0),
 kind text not null check(kind in ('receipt','issue','purchase_receipt')), note text not null,
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), foreign key(hotel_id,item_id) references dm_private.ops_stock(hotel_id,id), foreign key(hotel_id,purchase_id) references dm_private.ops_purchases(hotel_id,id),
 check((kind='issue')=(delta_milli<0)), check((kind='purchase_receipt')=(purchase_id is not null))
);
create index ops_stock_moves_item on dm_private.ops_stock_moves(hotel_id,item_id,id desc);
create unique index ops_stock_purchase on dm_private.ops_stock_moves(hotel_id,purchase_id) where purchase_id is not null;
create table dm_private.ops_expenses(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 vendor_id bigint not null, purchase_id bigint, vendor_gstin text not null default '', invoice_ref text not null, invoice_date date not null,
 category text not null, description text not null default '', taxable_paise bigint not null check(taxable_paise>0),
 cgst_paise bigint not null check(cgst_paise>=0), sgst_paise bigint not null check(sgst_paise>=0), igst_paise bigint not null check(igst_paise>=0),
 total_paise bigint generated always as (taxable_paise+cgst_paise+sgst_paise+igst_paise) stored,
 paid_paise bigint not null default 0 check(paid_paise>=0 and paid_paise<=taxable_paise+cgst_paise+sgst_paise+igst_paise),
 status text not null default 'draft' check(status in ('draft','submitted','approved','rejected','paid','cancelled')),
 approved_at timestamptz, created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), foreign key(hotel_id,vendor_id) references dm_private.ops_vendors(hotel_id,id),
 foreign key(hotel_id,purchase_id) references dm_private.ops_purchases(hotel_id,id),
 check(igst_paise=0 or cgst_paise+sgst_paise=0),
 check((status='paid')=(paid_paise=taxable_paise+cgst_paise+sgst_paise+igst_paise))
);
create unique index ops_expense_invoice on dm_private.ops_expenses(hotel_id,vendor_id,upper(invoice_ref),invoice_date) where status<>'cancelled';
create unique index ops_expense_purchase on dm_private.ops_expenses(hotel_id,purchase_id) where purchase_id is not null and status<>'cancelled';
create index ops_expense_status on dm_private.ops_expenses(hotel_id,status,invoice_date);
create table dm_private.ops_expense_payments(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 expense_id bigint not null, amount_paise bigint not null check(amount_paise>0), mode text not null check(mode in ('Cash','UPI','Net Banking','Card')),
 reference text not null default '', created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), foreign key(hotel_id,expense_id) references dm_private.ops_expenses(hotel_id,id), check(mode='Cash' or length(reference)>0)
);
create index ops_expense_payment_expense on dm_private.ops_expense_payments(hotel_id,expense_id);
create unique index ops_expense_payment_ref on dm_private.ops_expense_payments(hotel_id,mode,reference) where reference<>'';
create table dm_private.ops_gst_import(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity, gstin text not null check(gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$'),
 invoice_ref text not null, invoice_date date not null, taxable_paise bigint not null check(taxable_paise>=0),
 cgst_paise bigint not null check(cgst_paise>=0), sgst_paise bigint not null check(sgst_paise>=0), igst_paise bigint not null check(igst_paise>=0),
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id), primary key(hotel_id,id),
 unique(hotel_id,gstin,invoice_ref,invoice_date), check(igst_paise=0 or cgst_paise+sgst_paise=0)
);
create table dm_private.ops_bank_import(
 hotel_id uuid not null references dm_private.hotels(id), id bigint generated always as identity,
 bank_label text not null, transaction_date date not null, reference text not null, direction text not null check(direction in ('credit','debit')),
 amount_paise bigint not null check(amount_paise>0), description text not null default '',
 matched_source text check(matched_source in ('receipt','expense_payment','fnb_sale')), matched_id bigint,
 matched_at timestamptz, created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 primary key(hotel_id,id), unique(hotel_id,bank_label,transaction_date,reference,direction,amount_paise),
 check((matched_source is null)=(matched_id is null)), check((matched_id is null)=(matched_at is null))
);
create unique index ops_bank_match_unique on dm_private.ops_bank_import(hotel_id,matched_source,matched_id) where matched_id is not null;
-- Add separate F&B revenue and supplier expense posting accounts to the existing balanced subledger.
alter table dm_private.core_journal drop constraint core_journal_source_type_check;
alter table dm_private.core_journal add constraint core_journal_source_type_check check(source_type in ('invoice','advance','advance_application','receipt','fnb_sale','expense_approval','expense_payment'));
alter table dm_private.core_journal_lines drop constraint core_journal_lines_account_check;
alter table dm_private.core_journal_lines add constraint core_journal_lines_account_check check(account in ('CASH','PAYMENT_CLEARING','ACCOUNTS_RECEIVABLE','GUEST_ADVANCES','ROOM_REVENUE','CGST_PAYABLE','SGST_PAYABLE','FNB_REVENUE','OPERATING_EXPENSE','ACCOUNTS_PAYABLE'));
-- F&B on a room invoice is separately recorded, not taxed using the room rate.
alter table dm_private.core_invoice add column fnb_net_paise bigint not null default 0 check(fnb_net_paise>=0);
alter table dm_private.core_invoice add column fnb_tax_paise bigint not null default 0 check(fnb_tax_paise>=0);
alter table dm_private.core_invoice add column fnb_snapshot jsonb not null default '[]' check(jsonb_typeof(fnb_snapshot)='array');
-- Existing unnamed table check is located by its expression, not an assumed generated name.
do $$declare c text;begin
 select conname into c from pg_constraint where conrelid='dm_private.core_invoice'::regclass and contype='c' and pg_get_constraintdef(oid) like '%taxable_paise = %room_paise%';
 if c is null then raise exception 'Invoice base constraint not found';end if;
 execute format('alter table dm_private.core_invoice drop constraint %I',c);
end $$;
alter table dm_private.core_invoice add constraint core_invoice_taxable_includes_fnb check(taxable_paise=room_paise+extra_paise-discount_paise+fnb_net_paise);
alter table dm_private.core_invoice add constraint core_invoice_fnb_tax_in_total check(fnb_tax_paise<=cgst_paise+sgst_paise);
create function dm_private.ops_guard_checkout() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status is distinct from new.status and new.status='checked_out' and exists(select 1 from dm_private.ops_orders where hotel_id=new.hotel_id and booking_id=new.id and status in ('pending','preparing','ready')) then
  raise exception 'DM_VALIDATION:Complete or cancel pending restaurant orders before checkout.';
 end if;
 return new;
end $$;
create trigger ops_guard_checkout before update of status on dm_private.core_bookings for each row execute function dm_private.ops_guard_checkout();
-- Internal helper: user-specified tax rates are not automatically certified as legally correct.
create function dm_private.ops_require_supplier(p_hotel uuid) returns void language plpgsql set search_path='' as $$
declare s jsonb;begin
 select payload into s from dm_private.workspace_sections where hotel_id=p_hotel and section='settings';
 if coalesce(s->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(s->>'propertyStateCode','')<>left(s->>'gstin',2) then raise exception 'DM_VALIDATION:Configure the hotel GSTIN and property state before recording taxable restaurant sales.';end if;
end $$;
-- Payment references are required for non-cash records. No external payment authorization is implied.
create function dm_private.ops_payment_mode(p jsonb) returns text language plpgsql immutable set search_path='' as $$
declare m text:=dm_private.core_text(p,'mode',1,20);r text:=dm_private.core_text(p,'reference',0,100,'');begin
 if m not in ('Cash','UPI','Net Banking','Card') or (m<>'Cash' and r='') then raise exception 'DM_VALIDATION:Select a payment mode and enter its reference.';end if;
 return m;
end $$;
-- Manual bank statement reconciliation candidates; references only, no account credentials.
create function dm_private.ops_bank_candidates(p_hotel uuid) returns table(source text,record_id bigint,reference text,direction text,amount_paise bigint,record_date date)
language sql stable set search_path='' as $$
 select 'receipt',id,reference,'credit',amount_paise,(recorded_at at time zone 'Asia/Kolkata')::date from dm_private.core_receipts where hotel_id=p_hotel and mode<>'Cash' and reference<>''
 union all select 'expense_payment',id,reference,'debit',amount_paise,(created_at at time zone 'Asia/Kolkata')::date from dm_private.ops_expense_payments where hotel_id=p_hotel and mode<>'Cash' and reference<>''
 union all select 'fnb_sale',id,reference,'credit',total_paise,(paid_at at time zone 'Asia/Kolkata')::date from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and mode<>'Cash' and reference<>'';
$$;
create function dm_private.ops_command(p_hotel uuid,p_action text,p jsonb) returns jsonb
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
  perform dm_private.core_only_keys(p,array['id','name','category','pricePaise','taxBps']);
  nm:=dm_private.core_text(p,'name',1,160);cat:=dm_private.core_text(p,'category',1,80);price:=dm_private.core_int(p,'pricePaise',1,1000000000);taxbps:=dm_private.core_int(p,'taxBps',0,10000);
  if p_action='menu.create' then insert into dm_private.ops_menu(hotel_id,name,category,price_paise,tax_bps) values(p_hotel,nm,cat,price,taxbps) returning ops_menu.id into id;
  else id:=dm_private.core_int(p,'id',1,9007199254740991);update dm_private.ops_menu x set name=nm,category=cat,price_paise=price,tax_bps=taxbps where x.hotel_id=p_hotel and x.id=cmd.id and x.active;if not found then raise exception 'DM_VALIDATION:Menu item is unavailable.';end if;end if;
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
-- Append-only records cannot be edited or deleted through future code paths.
create trigger ops_order_line_immutable before update or delete on dm_private.ops_order_lines for each row execute function dm_private.core_immutable();
create trigger ops_stock_move_immutable before update or delete on dm_private.ops_stock_moves for each row execute function dm_private.core_immutable();
create trigger ops_expense_payment_immutable before update or delete on dm_private.ops_expense_payments for each row execute function dm_private.core_immutable();
-- Private read-only, paginated, permission-scoped registers with no arbitrary client queries.
create function public.dm_ops_read(p_hotel uuid,p_register text,p_offset integer default 0,p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb; cnt bigint; mod text; q text;begin
 perform dm_private.require_member(p_hotel,false);
 if p_limit is null or p_offset is null or p_limit not between 1 and 200 or p_offset<0 or p_offset>1000000 then raise exception 'Invalid page';end if;
 mod:=case p_register when 'menu' then 'fnb' when 'orders' then 'fnb' when 'vendors' then 'expenses' when 'expenses' then 'expenses' when 'expense_payments' then 'expenses' when 'stock' then 'inventory' when 'stock_moves' then 'inventory' when 'purchases' then 'procurement' when 'purchase_vendors' then 'procurement' when 'purchase_stock' then 'procurement' when 'gst' then 'gstReconciliation' when 'bank' then 'reconciliation' else null end;
 if mod is null then raise exception 'Unknown register';end if;
 perform dm_private.core_permission(p_hotel,mod,'view');
 -- Every query is a fixed server-defined string. Only bind parameters vary.
 q:=case p_register
 when 'menu' then 'select to_jsonb(x)-''hotel_id'' as obj,x.id as sort from dm_private.ops_menu x where hotel_id=$1'
 when 'orders' then 'select (to_jsonb(x)-''hotel_id''-''created_by'')||jsonb_build_object(''items'',(select jsonb_agg(to_jsonb(l)-''hotel_id''-''order_id'' order by l.line_no) from dm_private.ops_order_lines l where l.hotel_id=x.hotel_id and l.order_id=x.id)) as obj,x.id as sort from dm_private.ops_orders x where x.hotel_id=$1'
 when 'vendors' then 'select to_jsonb(x)-''hotel_id'' as obj,x.id as sort from dm_private.ops_vendors x where hotel_id=$1'
 when 'expenses' then 'select (to_jsonb(x)-''hotel_id''-''created_by'')||jsonb_build_object(''vendor_name'',v.name) as obj,x.id as sort from dm_private.ops_expenses x join dm_private.ops_vendors v on v.hotel_id=x.hotel_id and v.id=x.vendor_id where x.hotel_id=$1'
 when 'expense_payments' then 'select to_jsonb(x)-''hotel_id''-''created_by'' as obj,x.id as sort from dm_private.ops_expense_payments x where hotel_id=$1'
 when 'stock' then 'select to_jsonb(x)-''hotel_id'' as obj,x.id as sort from dm_private.ops_stock x where hotel_id=$1'
 when 'stock_moves' then 'select (to_jsonb(x)-''hotel_id''-''created_by'')||jsonb_build_object(''item_name'',s.name,''unit'',s.unit) as obj,x.id as sort from dm_private.ops_stock_moves x join dm_private.ops_stock s on s.hotel_id=x.hotel_id and s.id=x.item_id where x.hotel_id=$1'
 when 'purchases' then 'select (to_jsonb(x)-''hotel_id''-''created_by'')||jsonb_build_object(''vendor_name'',v.name,''item_name'',s.name,''unit'',s.unit) as obj,x.id as sort from dm_private.ops_purchases x join dm_private.ops_vendors v on v.hotel_id=x.hotel_id and v.id=x.vendor_id join dm_private.ops_stock s on s.hotel_id=x.hotel_id and s.id=x.item_id where x.hotel_id=$1'
 when 'purchase_vendors' then 'select jsonb_build_object(''id'',id,''name'',name,''active'',active) as obj,id as sort from dm_private.ops_vendors where hotel_id=$1 and active'
 when 'purchase_stock' then 'select jsonb_build_object(''id'',id,''name'',name,''unit'',unit,''active'',active) as obj,id as sort from dm_private.ops_stock where hotel_id=$1 and active'
 when 'gst' then $q$select jsonb_build_object('id',coalesce(g.id,e.id),'gstin',coalesce(g.gstin,e.vendor_gstin),'invoice_ref',coalesce(g.invoice_ref,e.invoice_ref),'invoice_date',coalesce(g.invoice_date,e.invoice_date),'books_taxable',e.taxable_paise,'import_taxable',g.taxable_paise,'books_tax',e.cgst_paise+e.sgst_paise+e.igst_paise,'import_tax',g.cgst_paise+g.sgst_paise+g.igst_paise,'match_status',case when e.id is null then '2B only' when g.id is null then 'Books only' when e.cnt<>1 then 'Duplicate in books' when greatest(abs(g.taxable_paise-e.taxable_paise),abs(g.cgst_paise-e.cgst_paise),abs(g.sgst_paise-e.sgst_paise),abs(g.igst_paise-e.igst_paise))<=100 then 'Matched' else 'Amount mismatch' end) as obj,coalesce(g.id,e.id) as sort
 from (select * from dm_private.ops_gst_import where hotel_id=$1) g full join (select x.*,count(*) over(partition by vendor_gstin,invoice_ref,invoice_date) as cnt from dm_private.ops_expenses x where hotel_id=$1 and status in ('approved','paid') and vendor_gstin<>'') e on e.vendor_gstin=g.gstin and e.invoice_ref=g.invoice_ref and e.invoice_date=g.invoice_date$q$
 when 'bank' then 'select to_jsonb(x)-''hotel_id''-''created_by'' as obj,x.id as sort from dm_private.ops_bank_import x where hotel_id=$1' end;
 execute 'select count(*) from ('||q||') r' into cnt using p_hotel;
 execute 'select coalesce(jsonb_agg(obj order by sort desc),''[]''::jsonb) from (select * from ('||q||') r order by sort desc offset $2 limit $3) z' into rows_json using p_hotel,p_offset,p_limit;
 return jsonb_build_object('total',cnt,'rows',rows_json);
end $$;
-- RLS enabled with no direct grants; only explicit RPCs provide access.
do $$declare t text;begin
 foreach t in array array['ops_menu','ops_orders','ops_order_lines','ops_vendors','ops_stock','ops_purchases','ops_stock_moves','ops_expenses','ops_expense_payments','ops_gst_import','ops_bank_import'] loop
 execute format('alter table dm_private.%I enable row level security',t);
 execute format('revoke all on dm_private.%I from public,anon,authenticated',t);
 end loop;
end $$;
revoke all on all sequences in schema dm_private from public,anon,authenticated;
revoke all on function dm_private.ops_guard_checkout(),dm_private.ops_require_supplier(uuid),dm_private.ops_payment_mode(jsonb),dm_private.ops_bank_candidates(uuid),dm_private.ops_command(uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.dm_ops_read(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.dm_ops_read(uuid,text,integer,integer) to authenticated;

-- Replay requires current permissions in addition to the original actor and command key.
create function dm_private.ops_access(p_hotel uuid,p_action text) returns void language plpgsql stable set search_path='' as $$
declare family text:=split_part(p_action,'.',1); verb text:=split_part(p_action,'.',2); mod text; act text;
begin
 mod:=case family when 'menu' then 'fnb' when 'fnb' then 'fnb' when 'vendor' then 'expenses' when 'expense' then 'expenses' when 'stock' then 'inventory' when 'purchase' then 'procurement' when 'gst' then 'gstReconciliation' when 'bank' then 'reconciliation' else null end;
 if mod is null then raise exception 'Unknown module';end if;
 act:=case verb when 'create' then 'create' when 'archive' then 'delete' when 'cancel' then 'delete' when 'approve' then 'approve' when 'reject' then 'reject' when 'import' then 'upload' when 'match' then 'run' when 'unmatch' then 'run' when 'pay' then case when family='expense' then 'markpaid' else 'edit' end else 'edit' end;
 perform dm_private.core_permission(p_hotel,mod,act);
 if p_action='fnb.pay' then perform dm_private.core_permission(p_hotel,'paymentManagement','create');end if;
 if p_action='purchase.receive' then perform dm_private.core_permission(p_hotel,'inventory','edit');end if;
end $$;
revoke all on function dm_private.ops_access(uuid,text) from public,anon,authenticated;
create or replace function public.dm_core_command(p_hotel uuid,p_request uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior dm_private.core_requests; result jsonb; rev bigint; mod text; act text; bid bigint; advance_amt bigint; input_hash text;
begin
 if p_request is null or p_action is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>30000 then raise exception 'Invalid command';end if;
 perform dm_private.require_member(p_hotel,false);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 -- Recheck after lock so a concurrent deactivation cannot authorize a later write.
 perform dm_private.require_member(p_hotel,false);
 mod:=case split_part(p_action,'.',1) when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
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
  if not found or b.status<>'checked_out' then raise exception 'A completed stay is required';end if;
  if exists(select 1 from dm_private.core_invoice where hotel_id=p_hotel and booking_id=bid) then raise exception 'Invoice already issued';end if;
  -- Prevent silently omitting charges from non-authoritative legacy KOTs.
  if exists(select 1 from jsonb_array_elements(coalesce(dm_private.workspace_data(p_hotel)->'fnb'->'orders','[]')) o where o->>'bookingId'=bid::text and coalesce(o->>'status','') not in ('cancelled','void')) then raise exception 'F&B-linked stays need the authoritative F&B billing workflow';end if;
  select * into pol from dm_private.core_tax_policy where hotel_id=p_hotel;
  if not found or b.check_in<pol.effective_from or b.check_out-1>pol.effective_to or issued<pol.effective_from or issued>pol.effective_to then raise exception 'No configured tax policy covers the stay and invoice date';end if;
  settings:=dm_private.workspace_data(p_hotel)->'settings';
  if pol.enabled and (coalesce(settings->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or coalesce(settings->>'propertyStateCode','')<>left(settings->>'gstin',2)) then raise exception 'Taxable room invoice needs matching supplier GSTIN and property state code';end if;
  select * into g from dm_private.core_guests where hotel_id=p_hotel and id=b.guest_id;
  select * into r from dm_private.core_rooms where hotel_id=p_hotel and id=b.room_id;
  n:=b.check_out-b.check_in; room_total:=b.rate_paise*n;extras:=b.extra_paise+b.early_paise;
  disc:=dm_private.core_int(p,'discountPaise',0,room_total,0);taxable:=room_total+extras-disc;
  if exists(select 1 from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status in ('pending','preparing','ready')) then raise exception 'DM_VALIDATION:Complete all restaurant orders before issuing the invoice.';end if;
  select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into fnb_net,fnb_tax from dm_private.ops_orders o where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  if fnb_tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  select coalesce(jsonb_agg(jsonb_build_object('name',l.name,'qty',l.qty,'rate',l.price_paise::numeric/100,'amount',l.net_paise::numeric/100,'gst',l.tax_paise::numeric/100,'gstRate',l.tax_bps::numeric/100) order by l.order_id,l.line_no),'[]') into fnb_items
    from dm_private.ops_order_lines l join dm_private.ops_orders o on o.hotel_id=l.hotel_id and o.id=l.order_id where o.hotel_id=p_hotel and o.booking_id=bid and o.status='served';
  basis:=case when not pol.enabled then 0 when b.rate_paise<=pol.threshold_paise then pol.low_bps else pol.high_bps end;
  tax:=round(taxable::numeric*basis/10000)::bigint;room_cg:=round(tax::numeric/2)::bigint;room_sg:=tax-room_cg;
  cg:=room_cg+round(fnb_tax::numeric/2)::bigint;sg:=room_sg+fnb_tax-round(fnb_tax::numeric/2)::bigint;
  taxable:=taxable+fnb_net;total:=taxable+cg+sg;
  paid:=dm_private.core_paid(p_hotel,bid);
  if paid>total then raise exception 'Advance exceeds invoice total; refund workflow required';end if;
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
create or replace function dm_private.workspace_data(p_hotel uuid) returns jsonb
language sql stable set search_path='' as $$
 select dm_private.workspace_default() ||
 coalesce((select jsonb_object_agg(section,payload) from dm_private.workspace_sections where hotel_id=p_hotel and section not in ('rooms','guests','bookings','invoices','payments','nextId','roomAudit')),'{}'::jsonb)
 || jsonb_build_object(
 'settings',coalesce((select payload from dm_private.workspace_sections where hotel_id=p_hotel and section='settings'),'{}')||jsonb_build_object('legalName',(select legal_name from dm_private.hotels where id=p_hotel)),
 'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate_paise::numeric/100,'floor',r.floor,'details',r.details,'status',case when r.archived_at is not null then 'maintenance' else r.status end,'archived',r.archived_at is not null) order by r.id) from dm_private.core_rooms r where r.hotel_id=p_hotel),'[]'),
 'guests',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'mobile',g.mobile,'email',g.email,'address',g.address,'city',g.city,'state',g.state,'district',g.district,'idType',g.id_type,'idNum',case when g.id_last4='' then '' else '****'||g.id_last4 end,'gstin',g.gstin,'createdAt',g.created_at,'archived',g.archived_at is not null) order by g.id) from dm_private.core_guests g where g.hotel_id=p_hotel),'[]'),
 'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'guestId',b.guest_id,'roomId',b.room_id,'source',b.source,'sourceBookingId',b.source_ref,'checkIn',b.check_in,'checkOut',b.check_out,'numGuests',b.num_guests,'rate',b.rate_paise::numeric/100,'extraPersonCharge',b.extra_paise::numeric/100,'earlyMorningCharge',b.early_paise::numeric/100,'status',b.status,'actualCheckIn',b.actual_check_in,'actualCheckOut',b.actual_check_out,'gstApplicable',coalesce((select enabled from dm_private.core_tax_policy where hotel_id=p_hotel),false),'advanceAmount',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=b.id and kind='advance'),'advancePaymentMode','Cash','additionalGuests',coalesce((select jsonb_agg(jsonb_build_object('name',x#>>'{}','idNum','','address','')) from jsonb_array_elements(b.additional_guests) x),'[]')) order by b.id) from dm_private.core_bookings b where b.hotel_id=p_hotel),'[]'),
 'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'bookingId',i.booking_id,'invoiceNumber',i.invoice_no,'date',i.issue_date,'guestName',i.guest_snapshot->>'name','guestAddress',i.guest_snapshot->>'address','guestGSTIN',i.guest_snapshot->>'gstin','roomNumber',i.room_number,'checkIn',i.check_in,'checkOut',i.check_out,'nights',i.nights,'packs',i.packs,'roomCharges',i.room_paise::numeric/100,'extraCharges',i.extra_paise::numeric/100,'discount',i.discount_paise::numeric/100,'laundry',0,'taxable',i.taxable_paise::numeric/100,'roomTax',(i.cgst_paise+i.sgst_paise-i.fnb_tax_paise)::numeric/100,'fnbTax',i.fnb_tax_paise::numeric/100,'roomGSTRate',i.tax_bps::numeric/100,'cgst',i.cgst_paise::numeric/100,'sgst',i.sgst_paise::numeric/100,'igst',0,'total',i.total_paise::numeric/100,'advancePaid',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id and kind='advance'),'outstanding',(i.total_paise-dm_private.core_paid(p_hotel,i.booking_id))::numeric/100,'paymentMode',coalesce((select mode from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id order by id desc limit 1),'Not specified'),'fnbItems',i.fnb_snapshot,'otherCharges','[]'::jsonb,'hotelSnapshot',i.hotel_snapshot,'placeOfSupplyCode',i.hotel_snapshot->>'propertyStateCode') order by i.id) from dm_private.core_invoice i where i.hotel_id=p_hotel),'[]'),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'bookingId',r.booking_id,'invoiceId',r.invoice_id,'amount',r.amount_paise::numeric/100,'type',case when r.kind='advance' then 'advance' else 'final' end,'mode',r.mode,'reference',r.reference,'date',(r.recorded_at at time zone 'Asia/Kolkata')::date,'verification','manual') order by r.id) from dm_private.core_receipts r where r.hotel_id=p_hotel),'[]')
 );
$$;
create function public.dm_ops_summary(p_hotel uuid,p_from date default null,p_to date default null) returns jsonb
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
revoke all on function public.dm_ops_summary(uuid,date,date) from public,anon,authenticated;
grant execute on function public.dm_ops_summary(uuid,date,date) to authenticated;

commit;
