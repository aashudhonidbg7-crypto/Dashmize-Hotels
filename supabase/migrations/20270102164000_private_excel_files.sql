-- Spreadsheet originals are immutable and visible only to their uploader.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('hotel-spreadsheets','hotel-spreadsheets',false,5000000,
 array['text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create function dm_private.sheet_access(path text, operation text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(path,'/');hotel uuid;
begin
 if auth.uid() is null or operation not in ('create','view') or cardinality(parts)<>4
    or parts[2]<>auth.uid()::text or parts[3] not in ('bookings','fnb','guests','inventory','expenses','procurement')
    or parts[4] !~* '^[0-9a-f-]{36}_[a-z0-9_. -]+\.(xlsx|csv)$' then return false; end if;
 hotel:=parts[1]::uuid;
 perform dm_private.require_member(hotel,false);
 perform dm_private.core_permission(hotel,parts[3],operation);
 return true;
exception when others then return false;
end $$;
revoke all on function dm_private.sheet_access(text,text) from public,anon;
grant execute on function dm_private.sheet_access(text,text) to authenticated;
create policy sheet_read on storage.objects for select to authenticated
 using(bucket_id='hotel-spreadsheets' and dm_private.sheet_access(name,'view'));
create policy sheet_upload on storage.objects for insert to authenticated
 with check(bucket_id='hotel-spreadsheets' and dm_private.sheet_access(name,'create'));
