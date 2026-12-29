begin;
-- Resource operations use the same tenant lock, command request IDs and permissions as room bookings.
create table dm_private.banquets (
 hotel_id uuid not null references dm_private.hotels(id),id uuid not null default gen_random_uuid(),
 name text not null check(length(name) between 1 and 100),floor text not null check(length(floor) between 1 and 100),
 capacity integer not null check(capacity between 1 and 10000),rate_paise bigint not null check(rate_paise between 0 and 1000000000000),
 active boolean not null default true,notes text not null default '' check(length(notes)<=1000),primary key(hotel_id,id)
);
create unique index banquets_name on dm_private.banquets(hotel_id,lower(name));
-- Preserve existing banquet-typed room records; do not archive or delete the legacy room.
insert into dm_private.banquets(hotel_id,name,floor,capacity,rate_paise,active,notes)
select hotel_id,left('Banquet '||number,100),coalesce(nullif(floor::text,''),'Not specified'),100,rate_paise,status<>'maintenance',left(coalesce(details,''),1000)
from dm_private.core_rooms where archived_at is null and room_type ~* '(banquet|party hall)' and room_type !~* 'restaurant';

create table dm_private.resource_reservations (
 hotel_id uuid not null references dm_private.hotels(id),id uuid not null default gen_random_uuid(),kind smallint not null check(kind in (1,2)),
 banquet_id uuid,table_id uuid,guest text not null check(length(guest) between 1 and 160),phone text not null default '',
 booking_date date not null,starts time not null,ends time not null check(ends>starts),
 people integer not null check(people>0),rate_paise bigint not null check(rate_paise between 0 and 1000000000000),
 status text not null check(status in ('confirmed','in_use','cancelled','completed')),notes text not null default '',
 created_at timestamptz not null default now(),created_by uuid not null references auth.users(id),
 primary key(hotel_id,id),foreign key(hotel_id,banquet_id) references dm_private.banquets(hotel_id,id),
 foreign key(hotel_id,table_id) references dm_private.restaurant_tables(hotel_id,id),
 check((kind=1 and banquet_id is not null and table_id is null) or (kind=2 and table_id is not null and banquet_id is null))
);
create index resource_reservations_banquet on dm_private.resource_reservations(hotel_id,banquet_id,booking_date);
create index resource_reservations_table on dm_private.resource_reservations(hotel_id,table_id,booking_date);
create table dm_private.resource_tasks (
 hotel_id uuid not null references dm_private.hotels(id),id uuid not null default gen_random_uuid(),
 kind smallint not null check(kind in (0,1,2)),resource_id text not null,task_type text not null check(task_type in ('Housekeeping','Maintenance','Inspection')),
 due date not null,assigned text not null default '',notes text not null,status text not null default 'Pending' check(status in ('Pending','Completed')),
 created_at timestamptz not null default now(),primary key(hotel_id,id)
);
create index resource_tasks_resource on dm_private.resource_tasks(hotel_id,kind,resource_id);
create table dm_private.resource_bills (
 hotel_id uuid not null references dm_private.hotels(id),id bigint generated always as identity,reservation_id uuid not null,
 booking_date date not null,issue_date date not null,number text not null,guest text not null,resource text not null,
 venue_paise bigint not null check(venue_paise>=0),venue_tax_paise bigint not null check(venue_tax_paise>=0),
 food_paise bigint not null check(food_paise>=0),food_tax_paise bigint not null check(food_tax_paise>=0),
 total_paise bigint generated always as (venue_paise+venue_tax_paise+food_paise+food_tax_paise) stored,
 mode text not null check(mode in ('Cash','UPI','Net Banking','Card')),reference text not null default '',
 primary key(hotel_id,id),unique(hotel_id,reservation_id),unique(hotel_id,number),
 foreign key(hotel_id,reservation_id) references dm_private.resource_reservations(hotel_id,id),
 check(mode='Cash' or length(reference)>0),check(venue_paise+venue_tax_paise+food_paise+food_tax_paise>0)
);
create unique index resource_bill_ref on dm_private.resource_bills(hotel_id,mode,reference) where reference<>'';
create index resource_bills_date on dm_private.resource_bills(hotel_id,issue_date);
create trigger resource_bill_immutable before update or delete on dm_private.resource_bills for each row execute function dm_private.core_immutable();
alter table dm_private.ops_orders add column resource_reservation_id uuid,add column resource_bill_id bigint,
 add foreign key(hotel_id,resource_reservation_id) references dm_private.resource_reservations(hotel_id,id),
 add foreign key(hotel_id,resource_bill_id) references dm_private.resource_bills(hotel_id,id),
 add check(booking_id is null or resource_reservation_id is null),
 add check((status='resource_billed')=(resource_bill_id is not null));
alter table dm_private.ops_orders drop constraint ops_orders_status_check;
alter table dm_private.ops_orders add constraint ops_orders_status_check check(status in ('pending','preparing','ready','served','cancelled','invoiced','paid','resource_billed'));
create index ops_orders_resource on dm_private.ops_orders(hotel_id,resource_reservation_id,status);
create index ops_orders_resource_bill on dm_private.ops_orders(hotel_id,resource_bill_id) where resource_bill_id is not null;
alter table dm_private.ops_kot_uploads add column resource_reservation_id uuid,
 add foreign key(hotel_id,resource_reservation_id) references dm_private.resource_reservations(hotel_id,id),
 add check(booking_id is null or resource_reservation_id is null);
create index ops_kot_resource on dm_private.ops_kot_uploads(hotel_id,resource_reservation_id,status);
alter table dm_private.core_journal drop constraint core_journal_source_type_check;
alter table dm_private.core_journal add constraint core_journal_source_type_check check(source_type in ('invoice','advance','advance_application','receipt','fnb_sale','expense_approval','expense_payment','resource_sale'));
alter table dm_private.core_journal_lines drop constraint core_journal_lines_account_check;
alter table dm_private.core_journal_lines add constraint core_journal_lines_account_check check(account in ('CASH','PAYMENT_CLEARING','ACCOUNTS_RECEIVABLE','GUEST_ADVANCES','ROOM_REVENUE','CGST_PAYABLE','SGST_PAYABLE','FNB_REVENUE','OPERATING_EXPENSE','ACCOUNTS_PAYABLE','VENUE_REVENUE'));
alter table dm_private.ops_bank_import drop constraint ops_bank_import_matched_source_check;
alter table dm_private.ops_bank_import add constraint ops_bank_import_matched_source_check check(matched_source in ('receipt','expense_payment','fnb_sale','resource_sale'));
do $$declare t text;begin
 foreach t in array array['banquets','resource_reservations','resource_tasks','resource_bills'] loop
 execute format('alter table dm_private.%I enable row level security',t);
 execute format('revoke all on dm_private.%I from public,anon,authenticated',t);
 end loop;
end $$;
-- Require dated reservations before assigning kitchen orders, preserving free-form standalone orders.
create function dm_private.resource_order_target(p_hotel uuid,p_id uuid) returns text language plpgsql stable set search_path='' as $$
declare r dm_private.resource_reservations; nm text;
begin
 select * into r from dm_private.resource_reservations where hotel_id=p_hotel and id=p_id and status in ('confirmed','in_use') and booking_date=(now() at time zone 'Asia/Kolkata')::date;
 if not found then raise exception 'DM_VALIDATION:Select an active reservation for today.';end if;
 if r.kind=1 then select name into nm from dm_private.banquets where hotel_id=p_hotel and id=r.banquet_id and active;
 else select t.name||' · '||o.name into nm from dm_private.restaurant_tables t join dm_private.restaurants o on o.hotel_id=t.hotel_id and o.id=t.restaurant_id where t.hotel_id=p_hotel and t.id=r.table_id and t.active;end if;
 if nm is null then raise exception 'DM_VALIDATION:Resource is no longer active.';end if;
 return left(nm,100);
end $$;
revoke all on function dm_private.resource_order_target(uuid,uuid) from public,anon,authenticated;
create function dm_private.resource_access(p_hotel uuid,p_action text) returns void language plpgsql stable set search_path='' as $$
begin
 if p_action in ('banquet.create','banquet.edit') then perform dm_private.core_permission(p_hotel,'rooms',case when p_action='banquet.create' then 'create' else 'edit' end);
 elsif p_action='resource.reserve' then perform dm_private.core_permission(p_hotel,'rooms','edit');perform dm_private.core_permission(p_hotel,'bookings','create');
 elsif p_action='resource.status' then perform dm_private.core_permission(p_hotel,'rooms','edit');perform dm_private.core_permission(p_hotel,'bookings','edit');
 elsif p_action='resource.bill' then perform dm_private.core_permission(p_hotel,'rooms','view');perform dm_private.core_permission(p_hotel,'billing','create');perform dm_private.core_permission(p_hotel,'paymentManagement','create');
 elsif p_action in ('resource.task_create','resource.task_complete') then perform dm_private.core_permission(p_hotel,'rooms','edit');
 else raise exception 'Unknown resource command';end if;
end $$;
revoke all on function dm_private.resource_access(uuid,text) from public,anon,authenticated;
create function dm_private.resource_command(p_hotel uuid,p_action text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare rid uuid; x uuid; k integer; cap integer; enabled boolean; v_name text; v_status text; v_day date; v_start time; v_end time; v_people integer; v_rate bigint; r dm_private.resource_reservations; nm text; b_id bigint; v_tax bigint; f_net bigint; f_tax bigint; tot bigint; cg bigint; sg bigint; v_mode text; v_ref text; taxbps integer; v_id text; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 perform dm_private.resource_access(p_hotel,p_action);
 if p_action in ('banquet.create','banquet.edit') then
  perform dm_private.core_only_keys(p,array['id','name','floor','capacity','ratePaise','active','notes']);
  v_name:=dm_private.core_text(p,'name',1,100);cap:=dm_private.core_int(p,'capacity',1,10000);v_rate:=dm_private.core_int(p,'ratePaise',0,1000000000000);
  if jsonb_typeof(p->'active') is distinct from 'boolean' then raise exception 'DM_VALIDATION:Select a status.';end if;
  enabled:=(p->>'active')::boolean;
  if p_action='banquet.create' then
   insert into dm_private.banquets(hotel_id,name,floor,capacity,rate_paise,active,notes) values(p_hotel,v_name,dm_private.core_text(p,'floor',1,100),cap,v_rate,enabled,dm_private.core_text(p,'notes',0,1000,'')) returning id into rid;
  else
   rid:=dm_private.core_text(p,'id',36,36)::uuid;
   if exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and banquet_id=rid and status in ('confirmed','in_use') and (not enabled or people>cap)) then raise exception 'DM_VALIDATION:Resolve active reservations before changing capacity or deactivating.';end if;
   update dm_private.banquets set name=v_name,floor=dm_private.core_text(p,'floor',1,100),capacity=cap,rate_paise=v_rate,active=enabled,notes=dm_private.core_text(p,'notes',0,1000,'') where hotel_id=p_hotel and id=rid;
   if not found then raise exception 'DM_VALIDATION:Banquet not found.';end if;
  end if;return jsonb_build_object('id',rid);
 elsif p_action='resource.reserve' then
  perform dm_private.core_only_keys(p,array['kind','resourceId','guest','phone','date','start','end','people','ratePaise','status','notes']);
  k:=dm_private.core_int(p,'kind',1,2);x:=dm_private.core_text(p,'resourceId',36,36)::uuid;
  if k=1 then select capacity,active into cap,enabled from dm_private.banquets where hotel_id=p_hotel and id=x;
  else select capacity,active into cap,enabled from dm_private.restaurant_tables where hotel_id=p_hotel and id=x;end if;
  if cap is null or not enabled then raise exception 'DM_VALIDATION:Select an active resource.';end if;
  v_people:=dm_private.core_int(p,'people',1,cap);v_day:=dm_private.core_date(p,'date');v_start:=dm_private.core_text(p,'start',5,5)::time;v_end:=dm_private.core_text(p,'end',5,5)::time;
  v_status:=dm_private.core_text(p,'status',1,20);v_rate:=dm_private.core_int(p,'ratePaise',0,1000000000000,0);
  if v_day<today or v_end<=v_start or v_status not in ('confirmed','in_use') or (v_status='in_use' and v_day<>today) then raise exception 'DM_VALIDATION:Choose a valid reservation date, time and status.';end if;
  if exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and kind=k and coalesce(banquet_id,table_id)=x and booking_date=v_day and status in ('confirmed','in_use') and starts<v_end and ends>v_start) then raise exception 'DM_VALIDATION:This slot overlaps an existing reservation.';end if;
  if v_status='in_use' and exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and kind=k and coalesce(banquet_id,table_id)=x and status='in_use') then raise exception 'DM_VALIDATION:Complete the current reservation first.';end if;
  insert into dm_private.resource_reservations(hotel_id,kind,banquet_id,table_id,guest,phone,booking_date,starts,ends,people,rate_paise,status,notes,created_by) values(p_hotel,k,case when k=1 then x end,case when k=2 then x end,dm_private.core_text(p,'guest',1,160),dm_private.core_text(p,'phone',0,25,''),v_day,v_start,v_end,v_people,v_rate,v_status,dm_private.core_text(p,'notes',0,1000,''),auth.uid()) returning id into rid;
  return jsonb_build_object('id',rid);
 elsif p_action in ('resource.status','resource.bill') then
  rid:=dm_private.core_text(p,'id',36,36)::uuid;
  select * into r from dm_private.resource_reservations where hotel_id=p_hotel and id=rid for update;
  if not found or r.status not in ('confirmed','in_use') then raise exception 'DM_VALIDATION:Reservation is no longer active.';end if;
  if p_action='resource.status' then
   perform dm_private.core_only_keys(p,array['id','status']);v_status:=dm_private.core_text(p,'status',1,20);
   if v_status='in_use' then
    if r.status<>'confirmed' or r.booking_date<>today or exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and kind=r.kind and coalesce(banquet_id,table_id)=coalesce(r.banquet_id,r.table_id) and status='in_use') then raise exception 'DM_VALIDATION:Only an available reservation for today can be started.';end if;
   elsif v_status in ('cancelled','completed') then
    if exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and resource_reservation_id=rid and status='review') or exists(select 1 from dm_private.ops_orders where hotel_id=p_hotel and resource_reservation_id=rid and status<>'cancelled') then raise exception 'DM_VALIDATION:Resolve linked KOTs and orders before closing; use Create bill to settle served orders.';end if;
    if v_status='completed' and (r.rate_paise>0 or r.booking_date>today) then raise exception 'DM_VALIDATION:Settle the venue charge or wait for the reservation date.';end if;
   else raise exception 'DM_VALIDATION:Invalid reservation status.';end if;
   update dm_private.resource_reservations set status=v_status where hotel_id=p_hotel and id=rid;
   return jsonb_build_object('id',rid);
  end if;
  perform dm_private.core_only_keys(p,array['id','taxBps','paidPaise','mode','reference']);
  if r.booking_date>today then raise exception 'DM_VALIDATION:Cannot settle a future reservation.';end if;
  if exists(select 1 from dm_private.ops_kot_uploads where hotel_id=p_hotel and resource_reservation_id=rid and status='review') or exists(select 1 from dm_private.ops_orders where hotel_id=p_hotel and resource_reservation_id=rid and status in ('pending','preparing','ready')) then raise exception 'DM_VALIDATION:Resolve open KOTs before billing.';end if;
  select coalesce(sum(net_paise),0),coalesce(sum(tax_paise),0) into f_net,f_tax from dm_private.ops_orders where hotel_id=p_hotel and resource_reservation_id=rid and status='served';
  taxbps:=dm_private.core_int(p,'taxBps',0,10000);v_tax:=round(r.rate_paise::numeric*taxbps/10000)::bigint;tot:=r.rate_paise+v_tax+f_net+f_tax;
  if tot=0 then raise exception 'DM_VALIDATION:No amount due. Complete the reservation instead.';end if;
  if dm_private.core_int(p,'paidPaise',0,10000000000000)<>tot then raise exception 'DM_VALIDATION:Enter the full amount shown for settlement.';end if;
  if v_tax+f_tax>0 then perform dm_private.ops_require_supplier(p_hotel);end if;
  v_mode:=dm_private.ops_payment_mode(p);v_ref:=dm_private.core_text(p,'reference',0,100,'');
  if r.kind=1 then select name into nm from dm_private.banquets where hotel_id=p_hotel and id=r.banquet_id;
  else select name into nm from dm_private.restaurant_tables where hotel_id=p_hotel and id=r.table_id;end if;
  insert into dm_private.resource_bills(hotel_id,reservation_id,booking_date,issue_date,number,guest,resource,venue_paise,venue_tax_paise,food_paise,food_tax_paise,mode,reference)
  values(p_hotel,rid,r.booking_date,today,'RES/'||extract(year from today)::int||'/'||lpad((select (count(*)+1)::text from dm_private.resource_bills where hotel_id=p_hotel),6,'0'),r.guest,nm,r.rate_paise,v_tax,f_net,f_tax,v_mode,v_ref) returning id into b_id;
  update dm_private.ops_orders set status='resource_billed',resource_bill_id=b_id where hotel_id=p_hotel and resource_reservation_id=rid and status='served';
  update dm_private.resource_reservations set status='completed' where hotel_id=p_hotel and id=rid;
  cg:=round((v_tax+f_tax)::numeric/2)::bigint;sg:=v_tax+f_tax-cg;
  perform dm_private.core_post(p_hotel,'resource_sale',b_id,jsonb_build_array(jsonb_build_object('a',case when v_mode='Cash' then 'CASH' else 'PAYMENT_CLEARING' end,'d',tot),jsonb_build_object('a','VENUE_REVENUE','c',r.rate_paise),jsonb_build_object('a','FNB_REVENUE','c',f_net),jsonb_build_object('a','CGST_PAYABLE','c',cg),jsonb_build_object('a','SGST_PAYABLE','c',sg)));
  return jsonb_build_object('id',b_id,'totalPaise',tot);
 elsif p_action='resource.task_create' then
  perform dm_private.core_only_keys(p,array['kind','resourceId','type','due','assigned','notes']);
  k:=dm_private.core_int(p,'kind',0,2);v_id:=dm_private.core_text(p,'resourceId',1,36);
  if not (case k when 0 then exists(select 1 from dm_private.core_rooms where hotel_id=p_hotel and id=v_id::bigint and archived_at is null) when 1 then exists(select 1 from dm_private.banquets where hotel_id=p_hotel and id=v_id::uuid) when 2 then exists(select 1 from dm_private.restaurant_tables where hotel_id=p_hotel and id=v_id::uuid) else false end) then raise exception 'DM_VALIDATION:Resource not found.';end if;
  insert into dm_private.resource_tasks(hotel_id,kind,resource_id,task_type,due,assigned,notes) values(p_hotel,k,v_id,dm_private.core_text(p,'type',1,20),dm_private.core_date(p,'due'),dm_private.core_text(p,'assigned',0,160,''),dm_private.core_text(p,'notes',1,1000)) returning id into rid;
  return jsonb_build_object('id',rid);
 elsif p_action='resource.task_complete' then
  perform dm_private.core_only_keys(p,array['id']);rid:=dm_private.core_text(p,'id',36,36)::uuid;
  update dm_private.resource_tasks set status='Completed' where hotel_id=p_hotel and id=rid and status='Pending';
  if not found then raise exception 'DM_VALIDATION:Task is no longer pending.';end if;return jsonb_build_object('id',rid);
 end if;
 raise exception 'Unknown resource command';
exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then raise exception 'DM_VALIDATION:Check resource details and dates.';
end $$;
revoke all on function dm_private.resource_command(uuid,text,jsonb) from public,anon,authenticated;
-- Register only after the file exists. Registration and settlement serialize on the same hotel lock.
create function public.dm_kot_register_v2(p_hotel uuid,p_id uuid,p_booking bigint,p_reservation uuid,p_name text,p_reference text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 if p_booking is not null and p_reservation is not null then raise exception 'DM_VALIDATION:Select a single order target.';end if;
 if p_booking is not null and not exists(select 1 from dm_private.core_bookings where hotel_id=p_hotel and id=p_booking and status='checked_in') then raise exception 'DM_VALIDATION:Select a checked-in booking.';end if;
 if p_reservation is not null then perform dm_private.resource_order_target(p_hotel,p_reservation);end if;
 if not exists(select 1 from storage.objects where bucket_id='dashmize-private' and name=p_hotel::text||'/attachments/kot_'||p_id::text) then raise exception 'DM_VALIDATION:File was not uploaded.';end if;
 insert into dm_private.ops_kot_uploads(hotel_id,id,booking_id,resource_reservation_id,file_name,reference,created_by) values(p_hotel,p_id,p_booking,p_reservation,left(p_name,255),left(coalesce(p_reference,''),100),auth.uid());
end $$;
revoke all on function public.dm_kot_register_v2(uuid,uuid,bigint,uuid,text,text) from public,anon,authenticated;
grant execute on function public.dm_kot_register_v2(uuid,uuid,bigint,uuid,text,text) to authenticated;
CREATE OR REPLACE FUNCTION public.dm_core_command(p_hotel uuid, p_request uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior dm_private.core_requests; result jsonb; rev bigint; mod text; act text; bid bigint; advance_amt bigint; input_hash text; bulk_row jsonb; bulk_count integer;
begin
 if p_request is null or p_action is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>30000 then raise exception 'Invalid command';end if;
 perform dm_private.require_member(p_hotel,false);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 -- Recheck after lock so a concurrent deactivation cannot authorize a later write.
 perform dm_private.require_member(p_hotel,false);
 mod:=case split_part(p_action,'.',1) when 'restaurant' then 'rooms' when 'table' then 'rooms' when 'room' then 'rooms' when 'guest' then 'guests' when 'booking' then 'bookings' when 'invoice' then 'billing' when 'payment' then 'paymentManagement' else null end;
 act:=case split_part(p_action,'.',2) when 'create' then 'create' when 'bulk' then 'create' when 'archive' then 'delete' when 'issue' then 'create' when 'advance' then 'create' when 'record' then 'create' else 'edit' end;
 if split_part(p_action,'.',1) in ('resource','banquet') then perform dm_private.resource_access(p_hotel,p_action);
 elsif p_action='tax.configure' then perform dm_private.require_member(p_hotel,true);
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
 elsif split_part(p_action,'.',1) in ('resource','banquet') then result:=dm_private.resource_command(p_hotel,p_action,p_input);
 elsif p_action in ('restaurant.create','restaurant.edit','table.create','table.edit') then result:=dm_private.restaurant_master_command(p_hotel,p_action,p_input);
 else result:=dm_private.core_ops(p_hotel,p_action,p_input);end if;
 if split_part(p_action,'.',1)='booking' and result ? 'id' then
  result:=result||jsonb_build_object('bookingReference',(select booking_reference from dm_private.core_bookings where hotel_id=p_hotel and id=(result->>'id')::bigint));
 end if;
 update dm_private.hotels set revision=revision+1 where id=p_hotel returning revision into rev;
 result:=result||jsonb_build_object('revision',rev);
 insert into dm_private.core_requests(hotel_id,request_id,actor_id,action,input_sha256,result) values(p_hotel,p_request,auth.uid(),p_action,input_hash,result);
 perform dm_private.audit(p_hotel,'core.'||p_action,jsonb_build_object('recordId',result->'id','requestId',p_request,'revision',rev));
 return result;
end $function$
;

CREATE OR REPLACE FUNCTION dm_private.restaurant_master_command(p_hotel uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rid uuid; tid uuid; v_name text; v_floor text; v_notes text; v_capacity integer; v_active boolean;
begin
 -- Called only by the authenticated, per-hotel serialized core command wrapper.
 perform dm_private.core_permission(p_hotel,'rooms',case when p_action like '%.create' then 'create' else 'edit' end);
 v_name:=dm_private.core_text(p_input,'name',1,100);
 v_notes:=dm_private.core_text(p_input,'notes',0,1000,'');
 if p_action in ('restaurant.create','restaurant.edit') then
  perform dm_private.core_only_keys(p_input,array['id','name','floor','notes']);
  v_floor:=dm_private.core_text(p_input,'floor',1,100);
  if p_action='restaurant.create' then
   insert into dm_private.restaurants(hotel_id,name,floor,notes) values(p_hotel,v_name,v_floor,v_notes) returning id into rid;
  else
   rid:=dm_private.core_text(p_input,'id',36,36)::uuid;
   update dm_private.restaurants set name=v_name,floor=v_floor,notes=v_notes where hotel_id=p_hotel and id=rid;
   if not found then raise exception 'DM_VALIDATION:Restaurant not found. Refresh and try again.';end if;
  end if;
  return jsonb_build_object('id',rid);
 elsif p_action in ('table.create','table.edit') then
  perform dm_private.core_only_keys(p_input,array['id','name','capacity','active','notes','restaurantId','restaurantName','restaurantFloor']);
  v_capacity:=dm_private.core_int(p_input,'capacity',1,1000);
  if jsonb_typeof(p_input->'active') is distinct from 'boolean' then raise exception 'DM_VALIDATION:Select a table status.';end if;
  v_active:=(p_input->>'active')::boolean;
  if p_input ? 'restaurantId' then
   rid:=dm_private.core_text(p_input,'restaurantId',36,36)::uuid;
   if p_input ? 'restaurantName' or p_input ? 'restaurantFloor' then raise exception 'DM_VALIDATION:Select one restaurant.';end if;
   if not exists(select 1 from dm_private.restaurants where hotel_id=p_hotel and id=rid) then raise exception 'DM_VALIDATION:Restaurant not found. Refresh and try again.';end if;
  elsif p_action='table.create' then
   if exists(select 1 from dm_private.restaurants where hotel_id=p_hotel) then raise exception 'DM_VALIDATION:Restaurant list changed. Reopen Add Table.';end if;
   insert into dm_private.restaurants(hotel_id,name,floor) values(p_hotel,dm_private.core_text(p_input,'restaurantName',1,100),dm_private.core_text(p_input,'restaurantFloor',1,100)) returning id into rid;
  else raise exception 'DM_VALIDATION:Select a restaurant.';
  end if;
  if p_action='table.create' then
   insert into dm_private.restaurant_tables(hotel_id,restaurant_id,name,capacity,active,notes) values(p_hotel,rid,v_name,v_capacity,v_active,v_notes) returning id into tid;
  else
   tid:=dm_private.core_text(p_input,'id',36,36)::uuid;
   if exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and table_id=tid and status in ('confirmed','in_use') and (not v_active or people>v_capacity)) then raise exception 'DM_VALIDATION:Resolve active reservations before changing capacity or deactivating.';end if;
   update dm_private.restaurant_tables set restaurant_id=rid,name=v_name,capacity=v_capacity,active=v_active,notes=v_notes where hotel_id=p_hotel and id=tid;
   if not found then raise exception 'DM_VALIDATION:Table not found. Refresh and try again.';end if;
  end if;
  return jsonb_build_object('id',tid,'restaurantId',rid);
 else raise exception 'Unknown restaurant command';end if;
exception when invalid_text_representation or numeric_value_out_of_range then
 raise exception 'DM_VALIDATION:Check the restaurant and table details.';
end $function$
;

CREATE OR REPLACE FUNCTION dm_private.ops_command(p_hotel uuid, p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
<<cmd>>
declare
 res_id uuid;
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
end $function$
;

CREATE OR REPLACE FUNCTION dm_private.workspace_data(p_hotel uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select dm_private.workspace_default() ||
 coalesce((select jsonb_object_agg(section,payload) from dm_private.workspace_sections where hotel_id=p_hotel and section not in ('rooms','guests','bookings','invoices','payments','nextId','roomAudit')),'{}'::jsonb)
 || jsonb_build_object(
 'reviewV22',coalesce((select payload from dm_private.workspace_sections where hotel_id=p_hotel and section='reviewV22'),'{}'::jsonb)||jsonb_build_object(
 'restaurantMasterConnected',true,'resourceBackendConnected',true,'resourcesInitialised',true,
 'banquets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'floor',floor,'capacity',capacity,'rate',rate_paise::numeric/100,'active',active,'notes',notes) order by name,id) from dm_private.banquets where hotel_id=p_hotel),'[]'),
 'reservations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'resourceId',coalesce(banquet_id,table_id),'guest',guest,'phone',phone,'date',booking_date,'start',to_char(starts,'HH24:MI'),'end',to_char(ends,'HH24:MI'),'people',people,'rate',rate_paise::numeric/100,'status',status,'notes',notes,'created',created_at) order by booking_date,starts) from dm_private.resource_reservations where hotel_id=p_hotel),'[]'),
 'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'resourceId',resource_id,'type',task_type,'due',due,'assigned',assigned,'notes',notes,'status',status) order by due,id) from dm_private.resource_tasks where hotel_id=p_hotel),'[]'),
 'resourceBills',coalesce((select jsonb_agg(jsonb_build_object('id',b.id::text,'number',b.number,'date',b.issue_date,'reservationId',b.reservation_id,'kind',r.kind,'resourceId',coalesce(r.banquet_id,r.table_id),'guest',b.guest,'resource',b.resource,'base',(b.venue_paise+b.food_paise)::numeric/100,'gst',(b.venue_tax_paise+b.food_tax_paise)::numeric/100,'total',b.total_paise::numeric/100,'paid',b.total_paise::numeric/100,'mode',b.mode,'ref',b.reference,'venue',b.venue_paise::numeric/100,'venueTax',b.venue_tax_paise::numeric/100,'food',b.food_paise::numeric/100,'foodTax',b.food_tax_paise::numeric/100) order by b.id) from dm_private.resource_bills b join dm_private.resource_reservations r on r.hotel_id=b.hotel_id and r.id=b.reservation_id where b.hotel_id=p_hotel),'[]'),
 'restaurants',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'floor',r.floor,'notes',r.notes) order by r.name,r.id) from dm_private.restaurants r where r.hotel_id=p_hotel),'[]'),
 'tables',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'restaurantId',t.restaurant_id,'name',t.name,'capacity',t.capacity,'active',t.active,'notes',t.notes) order by t.name,t.id) from dm_private.restaurant_tables t where t.hotel_id=p_hotel),'[]')),
 'settings',coalesce((select payload from dm_private.workspace_sections where hotel_id=p_hotel and section='settings'),'{}')||jsonb_build_object('legalName',(select legal_name from dm_private.hotels where id=p_hotel)),
 'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate_paise::numeric/100,'floor',r.floor,'details',r.details,'status',case when r.archived_at is not null then 'maintenance' else r.status end,'archived',r.archived_at is not null) order by r.id) from dm_private.core_rooms r where r.hotel_id=p_hotel),'[]'),
 'guests',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'mobile',g.mobile,'email',g.email,'address',g.address,'city',g.city,'state',g.state,'district',g.district,'idType',g.id_type,'idNum',case when g.id_last4='' then '' else '****'||g.id_last4 end,'gstin',g.gstin,'createdAt',g.created_at,'archived',g.archived_at is not null) order by g.id) from dm_private.core_guests g where g.hotel_id=p_hotel),'[]'),
 'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'bookingReference',b.booking_reference,'guestId',b.guest_id,'roomId',b.room_id,'source',b.source,'sourceBookingId',b.source_ref,'checkIn',b.check_in,'checkOut',b.check_out,'numGuests',b.num_guests,'rate',b.rate_paise::numeric/100,'extraPersonCharge',b.extra_paise::numeric/100,'earlyMorningCharge',b.early_paise::numeric/100,'status',b.status,'actualCheckIn',b.actual_check_in,'actualCheckOut',b.actual_check_out,'gstApplicable',coalesce((select enabled from dm_private.core_tax_policy where hotel_id=p_hotel),false),'advanceAmount',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=b.id and kind='advance'),'advancePaymentMode','Cash','additionalGuests',coalesce((select jsonb_agg(jsonb_build_object('name',x#>>'{}','idNum','','address','')) from jsonb_array_elements(b.additional_guests) x),'[]')) order by b.id) from dm_private.core_bookings b where b.hotel_id=p_hotel),'[]'),
 'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'bookingId',i.booking_id,'invoiceNumber',i.invoice_no,'date',i.issue_date,'guestName',i.guest_snapshot->>'name','guestAddress',i.guest_snapshot->>'address','guestGSTIN',i.guest_snapshot->>'gstin','roomNumber',i.room_number,'checkIn',i.check_in,'checkOut',i.check_out,'nights',i.nights,'packs',i.packs,'roomCharges',i.room_paise::numeric/100,'extraCharges',i.extra_paise::numeric/100,'discount',i.discount_paise::numeric/100,'laundry',0,'taxable',i.taxable_paise::numeric/100,'roomTax',(i.cgst_paise+i.sgst_paise-i.fnb_tax_paise)::numeric/100,'fnbTax',i.fnb_tax_paise::numeric/100,'roomGSTRate',i.tax_bps::numeric/100,'cgst',i.cgst_paise::numeric/100,'sgst',i.sgst_paise::numeric/100,'igst',0,'total',i.total_paise::numeric/100,'advancePaid',(select coalesce(sum(amount_paise),0)/100 from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id and kind='advance'),'outstanding',(i.total_paise-dm_private.core_paid(p_hotel,i.booking_id))::numeric/100,'paymentMode',coalesce((select mode from dm_private.core_receipts where hotel_id=p_hotel and booking_id=i.booking_id order by id desc limit 1),'Not specified'),'fnbItems',i.fnb_snapshot,'otherCharges','[]'::jsonb,'hotelSnapshot',i.hotel_snapshot,'placeOfSupplyCode',i.hotel_snapshot->>'propertyStateCode') order by i.id) from dm_private.core_invoice i where i.hotel_id=p_hotel),'[]'),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'bookingId',r.booking_id,'invoiceId',r.invoice_id,'amount',r.amount_paise::numeric/100,'type',case when r.kind='advance' then 'advance' else 'final' end,'mode',r.mode,'reference',r.reference,'date',(r.recorded_at at time zone 'Asia/Kolkata')::date,'verification','manual') order by r.id) from dm_private.core_receipts r where r.hotel_id=p_hotel),'[]')
 );
$function$
;

CREATE OR REPLACE FUNCTION public.dm_ops_summary(p_hotel uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; m dm_private.memberships; f date:=coalesce(p_from,date '0001-01-01'); t date:=coalesce(p_to,(now() at time zone 'Asia/Kolkata')::date); today date:=(now() at time zone 'Asia/Kolkata')::date;begin
 m:=dm_private.require_member(p_hotel,false);
 if m.role<>'Owner' then perform dm_private.core_permission(p_hotel,'reports','view');end if;
 if t<f then raise exception 'DM_VALIDATION:Select a valid reporting period.';end if;
 select jsonb_build_object(
 'venueRevenuePaise',coalesce((select sum(venue_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date between f and t),0),
 'roomRevenuePaise',coalesce((select sum(taxable_paise-fnb_net_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0),
 'fnbRevenuePaise',coalesce((select sum(fnb_net_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0)+coalesce((select sum(net_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0)+coalesce((select sum(food_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date between f and t),0),
 'taxPaise',coalesce((select sum(cgst_paise+sgst_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date between f and t),0)+coalesce((select sum(tax_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0)+coalesce((select sum(venue_tax_paise+food_tax_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date between f and t),0),
 'todayRevenuePaise',coalesce((select sum(taxable_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date=today),0)+coalesce((select sum(net_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date=today),0)+coalesce((select sum(venue_paise+food_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date=today),0),
 'todayTaxPaise',coalesce((select sum(cgst_paise+sgst_paise) from dm_private.core_invoice where hotel_id=p_hotel and issue_date=today),0)+coalesce((select sum(tax_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date=today),0)+coalesce((select sum(venue_tax_paise+food_tax_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date=today),0),
 'expenseTaxablePaise',coalesce((select sum(taxable_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status in ('approved','paid') and (approved_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'expensePaise',coalesce((select sum(total_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status in ('approved','paid') and (approved_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'expensePaymentsPaise',coalesce((select sum(amount_paise) from dm_private.ops_expense_payments where hotel_id=p_hotel and (created_at at time zone 'Asia/Kolkata')::date between f and t),0),
 'receiptsPaise',coalesce((select sum(amount_paise) from dm_private.core_receipts where hotel_id=p_hotel and (recorded_at at time zone 'Asia/Kolkata')::date between f and t),0)+coalesce((select sum(total_paise) from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between f and t),0)+coalesce((select sum(total_paise) from dm_private.resource_bills where hotel_id=p_hotel and issue_date between f and t),0),
 'receivablesPaise',coalesce((select sum(total_paise-dm_private.core_paid(p_hotel,booking_id)) from dm_private.core_invoice where hotel_id=p_hotel),0),
 'payablesPaise',coalesce((select sum(total_paise-paid_paise) from dm_private.ops_expenses where hotel_id=p_hotel and status='approved'),0),
 'pendingOrders',(select count(*) from dm_private.ops_orders where hotel_id=p_hotel and status in ('pending','preparing','ready')),
 'pendingBills',(select count(*) from dm_private.ops_expenses where hotel_id=p_hotel and status='submitted'),
 'lowStock',(select count(*) from dm_private.ops_stock where hotel_id=p_hotel and active and on_hand_milli<=reorder_milli)
 ) into result;return result;
end $function$
;
CREATE OR REPLACE FUNCTION dm_private.ops_bank_candidates(p_hotel uuid)
 RETURNS TABLE(source text, record_id bigint, reference text, direction text, amount_paise bigint, record_date date)
 LANGUAGE sql STABLE SET search_path TO '' AS $$
 select 'receipt',id,reference,'credit',amount_paise,(recorded_at at time zone 'Asia/Kolkata')::date from dm_private.core_receipts where hotel_id=p_hotel and mode<>'Cash' and reference<>''
 union all select 'expense_payment',id,reference,'debit',amount_paise,(created_at at time zone 'Asia/Kolkata')::date from dm_private.ops_expense_payments where hotel_id=p_hotel and mode<>'Cash' and reference<>''
 union all select 'fnb_sale',id,reference,'credit',total_paise,(paid_at at time zone 'Asia/Kolkata')::date from dm_private.ops_orders where hotel_id=p_hotel and status='paid' and mode<>'Cash' and reference<>''
 union all select 'resource_sale',id,reference,'credit',total_paise,issue_date from dm_private.resource_bills where hotel_id=p_hotel and mode<>'Cash' and reference<>'';
$$;
commit;

