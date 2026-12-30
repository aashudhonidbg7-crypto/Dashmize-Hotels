begin;
create table dm_private.gst_reco_statements (
 id uuid primary key default gen_random_uuid(),
 hotel_id uuid not null references dm_private.hotels(id) on delete cascade,
 gstin text not null,
 period date not null check (extract(day from period)=1),
 rows jsonb not null check (jsonb_typeof(rows)='array'),
 fingerprint text not null,
 created_by uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(hotel_id,gstin,period,fingerprint)
);
alter table dm_private.gst_reco_statements enable row level security;
revoke all on dm_private.gst_reco_statements from public,anon,authenticated;
create index gst_reco_statement_period on dm_private.gst_reco_statements(hotel_id,gstin,period,created_at desc);
create or replace function public.dm_gst_reco_import(p_hotel uuid,p_gstin text,p_period date,p_rows jsonb,p_replace boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare gst text; item jsonb; k text; n numeric; old_id uuid; new_id uuid; fp text;
begin
 perform dm_private.core_permission(p_hotel,'gstReconciliation','upload');
 perform dm_private.core_permission(p_hotel,'gstReconciliation','run');
 perform 1 from dm_private.hotels where id=p_hotel for update;
 gst:=upper(trim(coalesce(dm_private.workspace_data(p_hotel)->'settings'->>'gstin','')));
 if gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' or gst is distinct from p_gstin then raise exception 'DM_VALIDATION:The statement GSTIN must match the Business Settings GSTIN.';end if;
 if p_period is null or p_period<date '2020-07-01' or p_period>date_trunc('month',now() at time zone 'Asia/Kolkata')::date or extract(day from p_period)<>1 then raise exception 'DM_VALIDATION:Select a valid GSTR-2B return period.';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>10000 or octet_length(p_rows::text)>8000000 then raise exception 'DM_VALIDATION:The file exceeds the supported statement size.';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(item)<>'object' or coalesce(item->>'type','') not in ('B2B','B2BA','CDNR','CDNRA','ISD','ISDA','IMPG','IMPGSEZ','IMPGAMEND','IMPGSEZAMEND','ECO','ECOA') or length(trim(coalesce(item->>'ref',''))) not between 1 and 150 or length(coalesce(item->>'vendor',''))>250 or coalesce(item->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or length(coalesce(item->>'gstin',''))>15 then raise exception 'DM_VALIDATION:Invalid GST document data.';end if;
  if (item->>'date')::date > current_date+interval '1 month' or (item->>'date')::date < date '2017-07-01' then raise exception 'DM_VALIDATION:Invalid document date.';end if;
  if item->>'type'='B2B' and coalesce(item->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$' then raise exception 'DM_VALIDATION:Invalid supplier GSTIN in worksheet.';end if;
  foreach k in array array['taxable','igst','cgst','sgst','cess','total'] loop
   if jsonb_typeof(item->k) is distinct from 'number' or item->>k !~ '^-?[0-9]+$' then raise exception 'DM_VALIDATION:Invalid GST amount.';end if;
   n:=(item->>k)::numeric; if abs(n)>1000000000000 then raise exception 'DM_VALIDATION:GST amount exceeds supported range.';end if;
  end loop;
 end loop;
 fp:=md5(p_rows::text);
 select id into old_id from dm_private.gst_reco_statements where hotel_id=p_hotel and gstin=gst and period=p_period order by created_at desc limit 1;
 select id into new_id from dm_private.gst_reco_statements where hotel_id=p_hotel and gstin=gst and period=p_period and fingerprint=fp;
 if new_id is not null and new_id=old_id then return jsonb_build_object('id',new_id,'count',jsonb_array_length(p_rows),'existing',true);end if;
 if old_id is not null and not coalesce(p_replace,false) then raise exception 'DM_VALIDATION:A statement already exists for this period. Confirm replacement to use the revised statement.';end if;
 if new_id is not null then update dm_private.gst_reco_statements set created_at=clock_timestamp(),created_by=auth.uid() where id=new_id;else
 insert into dm_private.gst_reco_statements(hotel_id,gstin,period,rows,fingerprint,created_by) values(p_hotel,gst,p_period,p_rows,fp,auth.uid()) returning id into new_id;
 end if;
 return jsonb_build_object('id',new_id,'count',jsonb_array_length(p_rows),'existing',false);
end $$;
create or replace function public.dm_gst_reco_read(p_hotel uuid,p_period date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare gst text; periods jsonb; stmt dm_private.gst_reco_statements; books jsonb; chosen date; book_count int;
begin
 perform dm_private.core_permission(p_hotel,'gstReconciliation','view');
 gst:=upper(trim(coalesce(dm_private.workspace_data(p_hotel)->'settings'->>'gstin','')));
 select coalesce(jsonb_agg(period order by period desc),'[]') into periods from (select distinct period from dm_private.gst_reco_statements where hotel_id=p_hotel and gstin=gst) s;
 chosen:=coalesce(p_period,(periods->>0)::date,date_trunc('month',now() at time zone 'Asia/Kolkata')::date);
 if extract(day from chosen)<>1 then raise exception 'DM_VALIDATION:Select a return period.';end if;
 select * into stmt from dm_private.gst_reco_statements where hotel_id=p_hotel and gstin=gst and period=chosen order by created_at desc limit 1;
 -- A procurement supplier invoice is the linked expense record, never the purchase order itself.
 -- Earlier invoices are included only when the statement actually contains their supplier + invoice key.
 with candidates as (
 select e.*,v.name as vendor_name,exists(select 1 from dm_private.ops_bill_uploads u where u.hotel_id=e.hotel_id and u.expense_id=e.id and u.source='procurement') as procurement_upload
 from dm_private.ops_expenses e left join dm_private.ops_vendors v on v.hotel_id=e.hotel_id and v.id=e.vendor_id
 where e.hotel_id=p_hotel and e.status in ('approved','paid')
 and (coalesce(e.vendor_gstin,'')<>'' or e.cgst_paise+e.sgst_paise+e.igst_paise<>0)
 and ((e.invoice_date>=chosen and e.invoice_date<chosen+interval '1 month') or exists(
 select 1 from jsonb_array_elements(coalesce(stmt.rows,'[]')) j where j->>'type'='B2B' and upper(trim(e.vendor_gstin))=j->>'gstin' and upper(trim(e.invoice_ref))=upper(trim(j->>'ref'))))
 limit 20001)
 select count(*),coalesce(jsonb_agg(jsonb_build_object('id',id,'gstin',upper(trim(coalesce(vendor_gstin,''))),'ref',invoice_ref,'date',invoice_date,'vendor',coalesce(vendor_name,''),'type','B2B','source',case when purchase_id is not null or procurement_upload then 'Procurement' else 'Expenses' end,'taxable',taxable_paise,'igst',igst_paise,'cgst',cgst_paise,'sgst',sgst_paise,'cess',0,'total',total_paise,'inPeriod',invoice_date>=chosen and invoice_date<chosen+interval '1 month') order by id),'[]') into book_count,books from candidates;
 if book_count>20000 then raise exception 'DM_VALIDATION:Too many books records for one reconciliation. Contact support.';end if;
 return jsonb_build_object('gstin',gst,'period',chosen,'periods',periods,'hasStatement',stmt.id is not null,'statementId',stmt.id,'documents',coalesce(stmt.rows,'[]'),'books',books);
end $$;
revoke all on function public.dm_gst_reco_import(uuid,text,date,jsonb,boolean),public.dm_gst_reco_read(uuid,date) from public,anon,authenticated;
grant execute on function public.dm_gst_reco_import(uuid,text,date,jsonb,boolean),public.dm_gst_reco_read(uuid,date) to authenticated;
commit;
