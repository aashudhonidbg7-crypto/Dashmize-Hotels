create function public.dm_pending_invoice_quotes(p_hotel uuid,p_booking_ids bigint[]) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare booking_id bigint; q jsonb; result jsonb:='[]'::jsonb; msg text;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_booking_ids is null or cardinality(p_booking_ids)>500 then raise exception 'Invalid quote batch' using errcode='22023'; end if;
 foreach booking_id in array p_booking_ids loop
  begin
   q:=public.dm_invoice_quote(p_hotel,booking_id,0);
   result:=result||jsonb_build_array(jsonb_build_object('id',booking_id,'total',q->'total','outstanding',q->'outstanding','validation',q->'validation'));
  exception when raise_exception then
   get stacked diagnostics msg=message_text;
   if msg not like 'DM_VALIDATION:%' then raise; end if;
   result:=result||jsonb_build_array(jsonb_build_object('id',booking_id,'total',null,'outstanding',null,'validation',substring(msg from 15)));
  end;
 end loop;
 return result;
end $$;
revoke all on function public.dm_pending_invoice_quotes(uuid,bigint[]) from public,anon,authenticated;
grant execute on function public.dm_pending_invoice_quotes(uuid,bigint[]) to authenticated;
