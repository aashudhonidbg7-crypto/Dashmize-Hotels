begin;
-- The reporting year belongs to a member, not a hotel-wide mutable setting.
create table dm_private.member_financial_year (
 hotel_id uuid not null, user_id uuid not null, start_year integer not null check(start_year between 2000 and 2200),
 updated_at timestamptz not null default now(),
 primary key(hotel_id,user_id), foreign key(hotel_id,user_id) references dm_private.memberships(hotel_id,user_id)
);
alter table dm_private.member_financial_year enable row level security;
revoke all on dm_private.member_financial_year from public,anon,authenticated;
create function public.dm_financial_year(p_hotel uuid) returns integer
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date; y integer; chosen integer;
begin
 perform dm_private.require_member(p_hotel,false);
 y:=extract(year from today)::integer-case when extract(month from today)<4 then 1 else 0 end;
 select start_year into chosen from dm_private.member_financial_year where hotel_id=p_hotel and user_id=auth.uid();
 return case when chosen in (y,y-1) then chosen else y end;
end $$;
create function public.dm_set_financial_year(p_hotel uuid,p_year integer) returns integer
language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date; y integer; old_year integer;
begin
 perform dm_private.require_member(p_hotel,false);
 y:=extract(year from today)::integer-case when extract(month from today)<4 then 1 else 0 end;
 if p_year is null or p_year not in (y,y-1) then raise exception 'DM_VALIDATION:Choose the current or previous financial year.';end if;
 perform 1 from dm_private.memberships where hotel_id=p_hotel and user_id=auth.uid() for update;
 old_year:=public.dm_financial_year(p_hotel);
 if old_year<>p_year then
 insert into dm_private.member_financial_year(hotel_id,user_id,start_year) values(p_hotel,auth.uid(),p_year)
 on conflict(hotel_id,user_id) do update set start_year=excluded.start_year,updated_at=now();
 perform dm_private.audit(p_hotel,'financial_year.changed',jsonb_build_object('previous',old_year,'selected',p_year));
 end if;
 return p_year;
end $$;
revoke all on function public.dm_financial_year(uuid),public.dm_set_financial_year(uuid,integer) from public,anon,authenticated;
grant execute on function public.dm_financial_year(uuid),public.dm_set_financial_year(uuid,integer) to authenticated;

-- Do not allow unassigned or inactive newly uploaded KOT documents.
create or replace function public.dm_kot_register_v2(p_hotel uuid,p_id uuid,p_booking bigint,p_reservation uuid,p_name text,p_reference text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 if (p_booking is null)=(p_reservation is null) then raise exception 'DM_VALIDATION:Select one occupied room or restaurant table.';end if;
 if p_booking is not null and not exists(select 1 from dm_private.core_bookings b join dm_private.core_rooms r on r.hotel_id=b.hotel_id and r.id=b.room_id where b.hotel_id=p_hotel and b.id=p_booking and b.status='checked_in' and r.status='occupied') then raise exception 'DM_VALIDATION:Select an occupied room.';end if;
 if p_reservation is not null and not exists(select 1 from dm_private.resource_reservations where hotel_id=p_hotel and id=p_reservation and kind=2 and status='in_use' and booking_date=(now() at time zone 'Asia/Kolkata')::date) then raise exception 'DM_VALIDATION:Select an occupied restaurant table.';end if;
 if not exists(select 1 from storage.objects where bucket_id='dashmize-private' and name=p_hotel::text||'/attachments/kot_'||p_id::text) then raise exception 'DM_VALIDATION:File was not uploaded.';end if;
 insert into dm_private.ops_kot_uploads(hotel_id,id,booking_id,resource_reservation_id,file_name,reference,created_by) values(p_hotel,p_id,p_booking,p_reservation,left(p_name,255),left(coalesce(p_reference,''),100),auth.uid());
end $$;
-- Narration derived from source documents, not editable journal history.
create or replace function public.dm_finance_register(p_hotel uuid,p_from date,p_to date,p_offset integer default 0,p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb;cnt bigint;
begin
 perform dm_private.core_permission(p_hotel,'reports','view');
 if p_from is null or p_to is null or p_from>p_to or p_offset is null or p_offset<0 or p_offset>1000000 or p_limit is null or p_limit not between 1 and 200 then raise exception 'DM_VALIDATION:Choose a valid period and page.';end if;
 select count(*) into cnt from dm_private.core_journal j join dm_private.core_journal_lines l on l.hotel_id=j.hotel_id and l.journal_id=j.id where j.hotel_id=p_hotel and j.posting_date between p_from and p_to;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.posting_date desc,x.journal_id desc,x.line_no),'[]') into rows_json
 from (select j.id journal_id,j.posting_date,j.source_type,j.source_id,l.line_no,l.account,l.debit_paise,l.credit_paise,
 coalesce(i.guest_snapshot->>'name',v.name,'') party,
 coalesce(i.invoice_no,e.invoice_ref,'') document_no,
 case when j.source_type='invoice' then 'Being room booked for '||coalesce(i.guest_snapshot->>'name','guest')||', invoice '||i.invoice_no||' dated '||to_char(i.issue_date,'DD-MM-YYYY')
 when j.source_type='expense_approval' then 'Being purchase from '||coalesce(v.name,'vendor')||', invoice '||e.invoice_ref||' dated '||to_char(e.invoice_date,'DD-MM-YYYY')
 else replace(initcap(j.source_type),'_',' ')||' · Source '||j.source_id::text||' dated '||to_char(j.posting_date,'DD-MM-YYYY') end narration
 from dm_private.core_journal j join dm_private.core_journal_lines l on l.hotel_id=j.hotel_id and l.journal_id=j.id
 left join dm_private.core_invoice i on i.hotel_id=j.hotel_id and i.id=j.source_id and j.source_type in ('invoice','advance_application')
 left join dm_private.ops_expenses e on e.hotel_id=j.hotel_id and e.id=j.source_id and j.source_type='expense_approval'
 left join dm_private.ops_vendors v on v.hotel_id=e.hotel_id and v.id=e.vendor_id
 where j.hotel_id=p_hotel and j.posting_date between p_from and p_to
 order by j.posting_date desc,j.id desc,l.line_no offset p_offset limit p_limit) x;
 return jsonb_build_object('rows',rows_json,'total',cnt);
end $$;
revoke all on function public.dm_finance_register(uuid,date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.dm_finance_register(uuid,date,date,integer,integer) to authenticated;
create index if not exists core_journal_reporting_period on dm_private.core_journal(hotel_id,posting_date desc,id desc);
commit;
