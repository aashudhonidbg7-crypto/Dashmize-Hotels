-- Bank reconciliation metadata only. No posting, receipt, invoice or expense mutations.
begin;
create table dm_private.bank_reco_accounts(
 hotel_id uuid not null references dm_private.hotels(id), account_key text not null,
 label text not null check(length(label) between 1 and 100), created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), primary key(hotel_id,account_key)
);
alter table dm_private.ops_bank_import add column account_key text, add column statement_reference text,
 add column balance_paise bigint, add column import_key text, add column reco_version bigint not null default 0,
 add column review_note text not null default '', add column excluded boolean not null default false;
create unique index bank_reco_import_key on dm_private.ops_bank_import(hotel_id,account_key,import_key) where import_key is not null;
create table dm_private.bank_reco_allocations(
 hotel_id uuid not null, bank_id bigint not null, source text not null check(source in ('receipt','expense_payment','fnb_sale','resource_sale')),
 record_id bigint not null, amount_paise bigint not null check(amount_paise>0),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 primary key(hotel_id,bank_id,source,record_id),
 foreign key(hotel_id,bank_id) references dm_private.ops_bank_import(hotel_id,id)
);
create index bank_reco_record_alloc on dm_private.bank_reco_allocations(hotel_id,source,record_id);
alter table dm_private.bank_reco_accounts enable row level security;
alter table dm_private.bank_reco_allocations enable row level security;
revoke all on dm_private.bank_reco_accounts,dm_private.bank_reco_allocations from public,anon,authenticated;

-- The primary account is derived from Business Settings, without returning account numbers.
create function dm_private.bank_reco_primary(p_hotel uuid) returns table(account_key text,label text)
language sql stable set search_path='' as $$
 select 'primary:'||md5(lower(trim(s.payload->'invoiceBank'->>'bank'))||'|'||trim(s.payload->'invoiceBank'->>'account')||'|'||upper(coalesce(s.payload->'invoiceBank'->>'ifsc',''))),
 left(trim(s.payload->'invoiceBank'->>'bank')||' · ••••'||right(trim(s.payload->'invoiceBank'->>'account'),4),100)
 from dm_private.workspace_sections s where s.hotel_id=p_hotel and s.section='settings'
 and length(trim(coalesce(s.payload->'invoiceBank'->>'bank','')))>0 and length(trim(coalesce(s.payload->'invoiceBank'->>'account','')))>=4
$$;
create function dm_private.bank_reco_records(p_hotel uuid)
returns table(source text,record_id bigint,reference text,direction text,amount_paise bigint,record_date date,mode text,description text)
language sql stable set search_path='' as $$
 select 'receipt',r.id,r.reference,'credit',r.amount_paise,(r.recorded_at at time zone 'Asia/Kolkata')::date,r.mode,
 'Booking '||coalesce(b.booking_reference,'#'||r.booking_id::text)
 from dm_private.core_receipts r left join dm_private.core_bookings b on b.hotel_id=r.hotel_id and b.id=r.booking_id
 where r.hotel_id=p_hotel
 union all select 'expense_payment',p.id,p.reference,'debit',p.amount_paise,(p.created_at at time zone 'Asia/Kolkata')::date,p.mode,
 'Bill '||e.invoice_ref||' · '||coalesce(v.name,'Vendor')||' · '||e.category
 from dm_private.ops_expense_payments p join dm_private.ops_expenses e on e.hotel_id=p.hotel_id and e.id=p.expense_id
 left join dm_private.ops_vendors v on v.hotel_id=e.hotel_id and v.id=e.vendor_id where p.hotel_id=p_hotel
 union all select 'fnb_sale',o.id,o.reference,'credit',o.total_paise,(o.paid_at at time zone 'Asia/Kolkata')::date,o.mode,
 'Restaurant '||coalesce(o.sale_no,'#'||o.id::text) from dm_private.ops_orders o
 where o.hotel_id=p_hotel and o.status='paid' and o.invoice_id is null and o.resource_bill_id is null
 union all select 'resource_sale',r.id,r.reference,'credit',r.total_paise,r.issue_date,r.mode,
 'Resource '||r.number from dm_private.resource_bills r where r.hotel_id=p_hotel
$$;
-- Include pre-existing exact matches as allocations without rewriting their history.
create function dm_private.bank_reco_links(p_hotel uuid)
returns table(bank_id bigint,source text,record_id bigint,amount_paise bigint)
language sql stable set search_path='' as $$
 select a.bank_id,a.source,a.record_id,a.amount_paise from dm_private.bank_reco_allocations a where a.hotel_id=p_hotel
 union all select b.id,b.matched_source,b.matched_id,b.amount_paise from dm_private.ops_bank_import b where b.hotel_id=p_hotel and b.matched_id is not null
$$;
create function dm_private.bank_reco_ref_matches(p_ref text,p_description text,p_candidate text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(length(trim(p_candidate))>0 and
 (upper(trim(coalesce(p_ref,'')))=upper(trim(p_candidate)) or
 (upper(trim(p_candidate))~'^[A-Z0-9]{8,100}$' and upper(trim(p_candidate))=any(regexp_split_to_array(upper(coalesce(p_description,'')),'[^A-Z0-9]+')))),false)
$$;
-- The legacy matcher uses the same hotel-row lock as the new workspace.
-- Prevent old clients from consuming a record that already has a split allocation.
create function dm_private.bank_reco_guard_legacy() returns trigger language plpgsql set search_path='' as $$
begin
 if new.matched_id is distinct from old.matched_id or new.matched_source is distinct from old.matched_source then
  if new.matched_id is not null and (new.excluded or exists(select 1 from dm_private.bank_reco_allocations a where a.hotel_id=new.hotel_id and (a.bank_id=new.id or (a.source=new.matched_source and a.record_id=new.matched_id)))) then
   raise exception 'DM_VALIDATION:This record already has reconciliation allocations. Reload the bank workspace.';
  end if;
  new.reco_version:=old.reco_version+1;
 end if;
 return new;
end $$;
create trigger bank_reco_guard_legacy before update of matched_source,matched_id on dm_private.ops_bank_import for each row execute function dm_private.bank_reco_guard_legacy();

create function public.dm_bank_reco_read(p_hotel uuid,p_kind text,p_offset integer default 0,p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare output jsonb; n bigint;
begin
 perform dm_private.core_permission(p_hotel,'reconciliation','view');
 if p_offset<0 or p_limit not between 1 and 200 then raise exception 'Invalid page';end if;
 if p_kind='accounts' then
  with accounts as (
   select p.account_key,p.label,true as is_primary from dm_private.bank_reco_primary(p_hotel) p
   union all select a.account_key,a.label,false from dm_private.bank_reco_accounts a where a.hotel_id=p_hotel and not exists(select 1 from dm_private.bank_reco_primary(p_hotel) p where p.account_key=a.account_key)
  ) select coalesce(jsonb_agg(to_jsonb(accounts) order by is_primary desc,label),'[]') into output from accounts;
  return jsonb_build_object('rows',output,'total',jsonb_array_length(output));
 elsif p_kind='bank' then
  select count(*) into n from dm_private.ops_bank_import where hotel_id=p_hotel;
  with rows as (
   select b.id,b.bank_label,b.account_key,b.transaction_date,coalesce(b.statement_reference,b.reference) as reference,b.direction,b.amount_paise,b.description,b.balance_paise,b.reco_version,b.review_note,b.excluded,
   coalesce(l.allocated,0) as allocated_paise,coalesce(l.links,'[]'::jsonb) as allocations,
   case when b.excluded then 'Excluded' when coalesce(l.allocated,0)=b.amount_paise then 'Reconciled'
    when coalesce(l.allocated,0)>0 or exists(select 1 from dm_private.bank_reco_records(p_hotel) r where r.mode<>'Cash' and r.direction=b.direction and abs(r.record_date-b.transaction_date)<=7 and (r.amount_paise=b.amount_paise or dm_private.bank_reco_ref_matches(coalesce(b.statement_reference,b.reference),b.description,r.reference))) then 'Needs review'
    else 'Unmatched' end as status
   from (select * from dm_private.ops_bank_import where hotel_id=p_hotel order by transaction_date desc,id desc offset p_offset limit p_limit) b
   left join lateral(select sum(x.amount_paise) as allocated,jsonb_agg(jsonb_build_object('source',x.source,'recordId',x.record_id,'amountPaise',x.amount_paise)) as links from dm_private.bank_reco_links(p_hotel) x where x.bank_id=b.id) l on true
  ) select coalesce(jsonb_agg(to_jsonb(rows) order by transaction_date desc,id desc),'[]') into output from rows;
 elsif p_kind='records' then
  select count(*) into n from dm_private.bank_reco_records(p_hotel);
  with rows as (
   select r.*,coalesce(l.allocated,0) as allocated_paise,coalesce(l.links,'[]'::jsonb) as allocations,
   case when r.mode='Cash' then 'Cash · not bank eligible' when coalesce(l.allocated,0)=r.amount_paise then 'Reconciled' when coalesce(l.allocated,0)>0 then 'Needs review' else 'Unmatched' end as status
   from (select * from dm_private.bank_reco_records(p_hotel) order by record_date desc,source,record_id desc offset p_offset limit p_limit) r
   left join lateral(select sum(x.amount_paise) as allocated,jsonb_agg(jsonb_build_object('bankId',x.bank_id,'amountPaise',x.amount_paise)) as links from dm_private.bank_reco_links(p_hotel) x where x.source=r.source and x.record_id=r.record_id) l on true
  ) select coalesce(jsonb_agg(to_jsonb(rows) order by record_date desc,source,record_id desc),'[]') into output from rows;
 else raise exception 'Unknown bank workspace';end if;
 return jsonb_build_object('rows',output,'total',n);
end $$;

-- All writes are serialized with existing finance commands, authorized and audited.
create function public.dm_bank_reco_action(p_hotel uuid,p_request uuid,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior dm_private.core_requests; hash text; result jsonb; act text; acc text; label text; item jsonb; d date; ref text; dir text; descr text; amt bigint; bal bigint; occurrence bigint; fingerprint text; inserted integer:=0; matched integer:=0; bank_id bigint; bank dm_private.ops_bank_import; rec record; total bigint:=0; used bigint; k text; seen text[]:='{}'; note text; ver bigint; exclude_line boolean;
begin
 if p_request is null or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>500000 then raise exception 'Invalid request';end if;
 act:=case when p_action in ('account','import') then 'upload' when p_action in ('auto','allocate') then 'run' else null end;
 if act is null then raise exception 'Unknown reconciliation action';end if;
 perform dm_private.core_permission(p_hotel,'reconciliation',act);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.core_permission(p_hotel,'reconciliation',act);
 hash:=encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
 select * into prior from dm_private.core_requests where hotel_id=p_hotel and request_id=p_request;
 if found then
  if prior.actor_id<>auth.uid() or prior.action<>'bank.reco.'||p_action or prior.input_sha256<>hash then raise exception 'Request ID already used';end if;
  return prior.result;
 end if;
 if p_action='account' then
  label:=dm_private.core_text(p_input,'label',1,100);
  acc:='manual:'||md5(lower(trim(label)));
  insert into dm_private.bank_reco_accounts(hotel_id,account_key,label,created_by) values(p_hotel,acc,label,auth.uid()) on conflict do nothing;
  result:=jsonb_build_object('accountKey',acc);
 elsif p_action='import' then
  acc:=dm_private.core_text(p_input,'accountKey',1,100);
  select a.label into label from dm_private.bank_reco_accounts a where a.hotel_id=p_hotel and a.account_key=acc;
  if label is null then select p.label into label from dm_private.bank_reco_primary(p_hotel) p where p.account_key=acc;end if;
  if label is null then raise exception 'DM_VALIDATION:Select a valid bank account.';end if;
  insert into dm_private.bank_reco_accounts(hotel_id,account_key,label,created_by) values(p_hotel,acc,label,auth.uid()) on conflict do nothing;
  if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 500 then raise exception 'DM_VALIDATION:Import between 1 and 500 rows per batch.';end if;
  for item in select value from jsonb_array_elements(p_input->'rows') loop
   d:=dm_private.core_date(item,'transactionDate');ref:=dm_private.core_text(item,'reference',0,150,'');
   dir:=dm_private.core_text(item,'direction',1,6);if dir not in ('credit','debit') then raise exception 'DM_VALIDATION:Invalid transaction direction.';end if;
   amt:=dm_private.core_int(item,'amountPaise',1,1000000000000);
   descr:=dm_private.core_text(item,'description',0,1000,'');
   occurrence:=dm_private.core_int(item,'occurrence',1,10000,1);
   bal:=null;if item->>'balancePaise' is not null then
    if jsonb_typeof(item->'balancePaise')<>'number' or item->>'balancePaise' !~ '^-?[0-9]+$' then raise exception 'DM_VALIDATION:Invalid running balance.';end if;
    bal:=(item->>'balancePaise')::bigint;if abs(bal::numeric)>100000000000000 then raise exception 'DM_VALIDATION:Running balance out of range.';end if;
   end if;
   fingerprint:=md5(case when ref<>'' then jsonb_build_array(d,upper(trim(ref)),dir,amt,occurrence)::text else jsonb_build_array(d,dir,amt,descr,bal,occurrence)::text end);
   if ref<>'' and occurrence=1 and exists(select 1 from dm_private.ops_bank_import b where b.hotel_id=p_hotel and b.account_key is null and lower(b.bank_label)=lower(label) and b.transaction_date=d and upper(trim(b.reference))=upper(trim(ref)) and b.direction=dir and b.amount_paise=amt) then continue;end if;
   insert into dm_private.ops_bank_import(hotel_id,bank_label,account_key,transaction_date,reference,statement_reference,direction,amount_paise,description,balance_paise,import_key,created_by)
   values(p_hotel,label,acc,d,'V2:'||md5(acc||fingerprint),ref,dir,amt,descr,bal,fingerprint,auth.uid()) on conflict do nothing;
   if found then inserted:=inserted+1;end if;
  end loop;
  result:=jsonb_build_object('imported',inserted);
 elsif p_action='auto' then
  acc:=dm_private.core_text(p_input,'accountKey',1,100);
  if not exists(select 1 from dm_private.bank_reco_accounts a where a.hotel_id=p_hotel and a.account_key=acc) then raise exception 'DM_VALIDATION:Unknown bank account.';end if;
  -- Exact amount, direction, nonblank reference and date within seven days;
  -- uniqueness must hold on both sides, including statements in other accounts.
  for rec in
   with available_bank as (select b.* from dm_private.ops_bank_import b where b.hotel_id=p_hotel and not b.excluded and b.matched_id is null and not exists(select 1 from dm_private.bank_reco_allocations a where a.hotel_id=p_hotel and a.bank_id=b.id)),
   available_records as (select r.* from dm_private.bank_reco_records(p_hotel) r where r.mode<>'Cash' and not exists(select 1 from dm_private.bank_reco_links(p_hotel) a where a.source=r.source and a.record_id=r.record_id)),
   candidates as (select b.id,b.account_key,r.source,r.record_id,r.amount_paise,count(*) over(partition by b.id) as bank_count,count(*) over(partition by r.source,r.record_id) as record_count
    from available_bank b join available_records r on r.direction=b.direction and r.amount_paise=b.amount_paise and abs(r.record_date-b.transaction_date)<=7 and dm_private.bank_reco_ref_matches(coalesce(b.statement_reference,b.reference),b.description,r.reference))
   select * from candidates where bank_count=1 and record_count=1 and account_key=acc
  loop
   insert into dm_private.bank_reco_allocations(hotel_id,bank_id,source,record_id,amount_paise,created_by) values(p_hotel,rec.id,rec.source,rec.record_id,rec.amount_paise,auth.uid());
   update dm_private.ops_bank_import set reco_version=reco_version+1 where hotel_id=p_hotel and id=rec.id;
   matched:=matched+1;
  end loop;
  result:=jsonb_build_object('matched',matched);
 else
  bank_id:=dm_private.core_int(p_input,'bankId',1,9007199254740991);
  ver:=dm_private.core_int(p_input,'version',0,9007199254740991);
  select * into bank from dm_private.ops_bank_import b where b.hotel_id=p_hotel and b.id=bank_id for update;
  if not found then raise exception 'DM_VALIDATION:Bank transaction not found.';end if;
  if bank.reco_version<>ver then raise exception 'DM_VALIDATION:Transaction changed. Refresh and reopen it.';end if;
  note:=dm_private.core_text(p_input,'note',0,500,'');
  if p_input ? 'excluded' and jsonb_typeof(p_input->'excluded')<>'boolean' then raise exception 'Invalid exclusion';end if;
  exclude_line:=coalesce((p_input->>'excluded')::boolean,false);
  if jsonb_typeof(p_input->'allocations') is distinct from 'array' or jsonb_array_length(p_input->'allocations')>100 then raise exception 'DM_VALIDATION:Select at most 100 allocations.';end if;
  if exclude_line and (note='' or jsonb_array_length(p_input->'allocations')<>0) then raise exception 'DM_VALIDATION:Exclude only an unallocated transaction with a reason.';end if;
  -- Validate all links before removing the former allocations. Other bank allocations
  -- and any legacy matches consume the same source record capacity.
  for item in select value from jsonb_array_elements(p_input->'allocations') loop
   k:=dm_private.core_text(item,'source',1,30)||':'||dm_private.core_int(item,'recordId',1,9007199254740991);
   if k=any(seen) then raise exception 'DM_VALIDATION:Each record can only be selected once.';end if;seen:=array_append(seen,k);
   amt:=dm_private.core_int(item,'amountPaise',1,1000000000000);
   select * into rec from dm_private.bank_reco_records(p_hotel) r where r.source=item->>'source' and r.record_id=(item->>'recordId')::bigint;
   if not found or rec.mode='Cash' or rec.direction<>bank.direction then raise exception 'DM_VALIDATION:Select an existing receipt or payment of the same transaction type.';end if;
   select coalesce(sum(l.amount_paise),0) into used from dm_private.bank_reco_links(p_hotel) l where l.source=rec.source and l.record_id=rec.record_id and l.bank_id<>bank.id;
   if amt>rec.amount_paise-used then raise exception 'DM_VALIDATION:Allocation exceeds the unallocated record amount.';end if;
   total:=total+amt;if total>bank.amount_paise then raise exception 'DM_VALIDATION:Allocations exceed the statement amount.';end if;
  end loop;
  delete from dm_private.bank_reco_allocations a where a.hotel_id=p_hotel and a.bank_id=bank.id;
  update dm_private.ops_bank_import b set matched_source=null,matched_id=null,matched_at=null,reco_version=b.reco_version+1,review_note=note,excluded=exclude_line where b.hotel_id=p_hotel and b.id=bank.id;
  for item in select value from jsonb_array_elements(p_input->'allocations') loop
   insert into dm_private.bank_reco_allocations(hotel_id,bank_id,source,record_id,amount_paise,created_by)
   values(p_hotel,bank.id,item->>'source',(item->>'recordId')::bigint,(item->>'amountPaise')::bigint,auth.uid());
  end loop;
  result:=jsonb_build_object('bankId',bank.id,'allocatedPaise',total);
 end if;
 insert into dm_private.core_requests(hotel_id,request_id,actor_id,action,input_sha256,result) values(p_hotel,p_request,auth.uid(),'bank.reco.'||p_action,hash,result);
 perform dm_private.audit(p_hotel,'bank.reco.'||p_action,jsonb_build_object('requestId',p_request,'result',result));
 return result;
end $$;
revoke all on function dm_private.bank_reco_primary(uuid),dm_private.bank_reco_records(uuid),dm_private.bank_reco_links(uuid),dm_private.bank_reco_ref_matches(text,text,text),dm_private.bank_reco_guard_legacy() from public,anon,authenticated;
revoke all on function public.dm_bank_reco_read(uuid,text,integer,integer),public.dm_bank_reco_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.dm_bank_reco_read(uuid,text,integer,integer),public.dm_bank_reco_action(uuid,uuid,text,jsonb) to authenticated;
commit;
