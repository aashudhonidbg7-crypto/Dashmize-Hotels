do $test$
declare h uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); u uuid; v bigint; r jsonb; p date:=date_trunc('month',now() at time zone 'Asia/Kolkata')::date; docs jsonb; blocked boolean;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback GST native',u),(other,'Rollback GST native',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"gstin":"10AAAAA0000A1Z1","propertyStateCode":"10"}');
 insert into dm_private.ops_vendors(hotel_id,name,gstin) values(h,'Fixture supplier','10BBBBB0000B1Z2') returning id into v;
 insert into dm_private.ops_expenses(hotel_id,vendor_id,vendor_gstin,invoice_ref,invoice_date,category,taxable_paise,cgst_paise,sgst_paise,igst_paise,status,created_by) values(h,v,'10BBBBB0000B1Z2','T-001',p,'Supplies',10000,900,900,0,'approved',u);
 docs:=jsonb_build_array(jsonb_build_object('type','B2B','gstin','10BBBBB0000B1Z2','ref','T-001','date',p,'vendor','Fixture supplier','taxable',10000,'cgst',900,'sgst',900,'igst',0,'cess',0,'total',11800));
 r:=public.dm_gst_reco_read(h,p);if (r->>'hasStatement')::boolean or jsonb_array_length(r->'books')<>1 then raise exception 'Books test failed %',r;end if;
 r:=public.dm_gst_reco_import(h,'10AAAAA0000A1Z1',p,docs,false);
 r:=public.dm_gst_reco_read(h,p);if not (r->>'hasStatement')::boolean or jsonb_array_length(r->'documents')<>1 or jsonb_array_length(r->'books')<>1 then raise exception 'Read test failed %',r;end if;
 r:=public.dm_gst_reco_import(h,'10AAAAA0000A1Z1',p,docs,false);if not (r->>'existing')::boolean then raise exception 'Duplicate detected incorrectly';end if;
 blocked:=false;begin perform public.dm_gst_reco_import(h,'10BBBBB0000B1Z2',p,docs,false);exception when others then blocked:=true;end;if not blocked then raise exception 'Wrong GSTIN accepted';end if;
 blocked:=false;begin perform public.dm_gst_reco_read(other,p);exception when others then blocked:=true;end;if not blocked then raise exception 'Tenant isolation failed';end if;
 if has_function_privilege('anon','public.dm_gst_reco_read(uuid,date)','EXECUTE') then raise exception 'Anon access';end if;
 raise exception 'ROLLBACK_GST_NATIVE_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_GST_NATIVE_OK' then raise;end if;
end $test$;
select 'passed; GST fixture rolled back' as result;
