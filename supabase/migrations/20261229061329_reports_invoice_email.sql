begin;
-- Read the existing immutable accounting journal with a reports permission and bounded server page.
create function public.dm_finance_register(p_hotel uuid,p_from date,p_to date,p_offset integer default 0,p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb;cnt bigint;
begin
 perform dm_private.core_permission(p_hotel,'reports','view');
 if p_from is null or p_to is null or p_from>p_to or p_offset is null or p_offset<0 or p_offset>1000000 or p_limit is null or p_limit not between 1 and 200 then raise exception 'DM_VALIDATION:Choose a valid period and page.';end if;
 select count(*) into cnt from dm_private.core_journal j join dm_private.core_journal_lines l on l.hotel_id=j.hotel_id and l.journal_id=j.id where j.hotel_id=p_hotel and j.posting_date between p_from and p_to;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.posting_date desc,x.journal_id desc,x.line_no),'[]') into rows_json from (select j.id journal_id,j.posting_date,j.source_type,j.source_id,l.line_no,l.account,l.debit_paise,l.credit_paise from dm_private.core_journal j join dm_private.core_journal_lines l on l.hotel_id=j.hotel_id and l.journal_id=j.id where j.hotel_id=p_hotel and j.posting_date between p_from and p_to order by j.posting_date desc,j.id desc,l.line_no offset p_offset limit p_limit) x;
 return jsonb_build_object('rows',rows_json,'total',cnt);
end $$;
revoke all on function public.dm_finance_register(uuid,date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.dm_finance_register(uuid,date,date,integer,integer) to authenticated;
commit;
begin;
create table dm_private.invoice_email_settings(
 hotel_id uuid primary key references dm_private.hotels(id),enabled boolean not null default false,updated_at timestamptz not null default now()
);
create table dm_private.invoice_email_jobs(
 hotel_id uuid not null,invoice_id bigint not null,id uuid not null default gen_random_uuid(),recipient text not null default '',
 status text not null check(status in ('queued','processing','accepted','failed','skipped','uncertain')),
 attempts integer not null default 0,lease uuid,started_at timestamptz,provider_id text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(hotel_id,invoice_id),unique(id),foreign key(hotel_id,invoice_id) references dm_private.core_invoice(hotel_id,id)
);
create index invoice_email_jobs_queue on dm_private.invoice_email_jobs(hotel_id,status,created_at);
alter table dm_private.invoice_email_settings enable row level security;
alter table dm_private.invoice_email_jobs enable row level security;
revoke all on dm_private.invoice_email_settings,dm_private.invoice_email_jobs from public,anon,authenticated;
create function dm_private.queue_invoice_email() returns trigger language plpgsql set search_path='' as $$
declare recipient text;
begin
 if not coalesce((select enabled from dm_private.invoice_email_settings where hotel_id=new.hotel_id),false) then return new;end if;
 select g.email into recipient from dm_private.core_bookings b join dm_private.core_guests g on g.hotel_id=b.hotel_id and g.id=b.guest_id where b.hotel_id=new.hotel_id and b.id=new.booking_id and b.status='checked_out';
 recipient:=coalesce(trim(recipient),'');
 insert into dm_private.invoice_email_jobs(hotel_id,invoice_id,recipient,status) values(new.hotel_id,new.id,recipient,case when length(recipient)<=254 and recipient ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then 'queued' else 'skipped' end) on conflict do nothing;
 return new;
end $$;
revoke all on function dm_private.queue_invoice_email() from public,anon,authenticated;
create trigger invoice_email_on_issue after insert on dm_private.core_invoice for each row execute function dm_private.queue_invoice_email();
create function public.dm_invoice_email_settings(p_hotel uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 return jsonb_build_object('enabled',coalesce((select enabled from dm_private.invoice_email_settings where hotel_id=p_hotel),false),'jobs',coalesce((select jsonb_agg(to_jsonb(j) order by j.created_at desc) from (select x.invoice_id,i.invoice_no,x.status,x.attempts,x.created_at,x.updated_at from dm_private.invoice_email_jobs x join dm_private.core_invoice i on i.hotel_id=x.hotel_id and i.id=x.invoice_id where x.hotel_id=p_hotel order by x.created_at desc limit 100) j),'[]'));
end $$;
create function public.dm_set_invoice_email(p_hotel uuid,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform dm_private.require_member(p_hotel,true);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 if p_enabled is null then raise exception 'DM_VALIDATION:Select an invoice email preference.';end if;
 insert into dm_private.invoice_email_settings(hotel_id,enabled) values(p_hotel,p_enabled) on conflict(hotel_id) do update set enabled=excluded.enabled,updated_at=now();
 perform dm_private.audit(p_hotel,'invoice.email_settings',jsonb_build_object('enabled',p_enabled));
 return public.dm_invoice_email_settings(p_hotel);
end $$;
create function public.dm_invoice_email_claim(p_hotel uuid,p_invoice bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare j dm_private.invoice_email_jobs; i dm_private.core_invoice; token uuid:=gen_random_uuid();
begin
 perform dm_private.core_permission(p_hotel,'billing','create');
 if not coalesce((select enabled from dm_private.invoice_email_settings where hotel_id=p_hotel),false) then return jsonb_build_object('status','disabled');end if;
 select * into j from dm_private.invoice_email_jobs where hotel_id=p_hotel and invoice_id=p_invoice for update;
 if not found then return jsonb_build_object('status','not_queued');end if;
 if j.status in ('accepted','skipped','uncertain') then return jsonb_build_object('status',j.status);end if;
 if j.status='processing' then
  -- An interrupted provider call is ambiguous; never resend automatically.
  if j.started_at<now()-interval '5 minutes' then update dm_private.invoice_email_jobs set status='uncertain',updated_at=now() where hotel_id=p_hotel and invoice_id=p_invoice;return jsonb_build_object('status','uncertain');end if;
  return jsonb_build_object('status','processing');
 end if;
 if j.attempts>=5 then return jsonb_build_object('status','failed');end if;
 select * into i from dm_private.core_invoice where hotel_id=p_hotel and id=p_invoice;
 update dm_private.invoice_email_jobs set status='processing',lease=token,started_at=now(),attempts=attempts+1,updated_at=now() where hotel_id=p_hotel and invoice_id=p_invoice;
 return jsonb_build_object('status','claimed','jobId',j.id,'lease',token,'recipient',j.recipient,'invoice',to_jsonb(i)-'hotel_id'-'created_by'-'tax_policy_snapshot');
end $$;
create function public.dm_invoice_email_finish(p_job uuid,p_lease uuid,p_status text,p_provider text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('accepted','failed','uncertain') or (p_status='accepted' and coalesce(p_provider,'')='') then raise exception 'Invalid delivery result';end if;
 update dm_private.invoice_email_jobs set status=p_status,provider_id=case when p_status='accepted' then left(p_provider,200) end,updated_at=now() where id=p_job and lease=p_lease and status='processing';
 if not found then raise exception 'Delivery lease expired';end if;
end $$;
revoke all on function public.dm_invoice_email_settings(uuid),public.dm_set_invoice_email(uuid,boolean),public.dm_invoice_email_claim(uuid,bigint),public.dm_invoice_email_finish(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.dm_invoice_email_settings(uuid),public.dm_set_invoice_email(uuid,boolean),public.dm_invoice_email_claim(uuid,bigint) to authenticated;
grant execute on function public.dm_invoice_email_finish(uuid,uuid,text,text) to service_role;
commit;
