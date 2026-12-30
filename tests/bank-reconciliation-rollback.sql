do $test$
declare h uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); u uuid; v bigint; bill bigint; rec_id bigint; ids bigint[]:='{}'; i integer;
 amounts bigint[]:=array[40000,70000,30000,120000,15000,20000]; refs text[]:=array['123456789012','PAY-700','PAY-300','PAY-1200','','LEGACY-200'];
 today date:=(now() at time zone 'Asia/Kolkata')::date; acc text; r jsonb; bank_rows jsonb; rowj jsonb; lines jsonb; b1 bigint; b2 bigint; b3 bigint; version bigint; req uuid; blocked boolean; count_before bigint;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No owner available for rollback test';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback bank reconciliation fixture',u),(other,'Rollback bank reconciliation fixture',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 insert into dm_private.workspace_sections(hotel_id,section,payload) values(h,'settings','{"invoiceBank":{"bank":"Test Bank","account":"1234567890","ifsc":"TEST0000001"}}');
 r:=public.dm_bank_reco_read(h,'accounts',0,200);
 acc:=r->'rows'->0->>'account_key';
 if acc not like 'primary:%' or r::text like '%1234567890%' or r->'rows'->0->>'label' not like '%7890' then raise exception 'Primary account masking failed';end if;
 r:=dm_private.ops_command(h,'vendor.create','{"name":"Rollback vendor","company":"","registration":"Unregistered"}');v:=(r->>'id')::bigint;
 for i in 1..6 loop
  insert into dm_private.ops_expenses(hotel_id,vendor_id,vendor_gstin,invoice_ref,invoice_date,category,description,taxable_paise,cgst_paise,sgst_paise,igst_paise,paid_paise,status,created_by)
  values(h,v,'','TEST-'||i,today,'Supplies','Rollback',amounts[i],0,0,0,amounts[i],'paid',u) returning id into bill;
  insert into dm_private.ops_expense_payments(hotel_id,expense_id,amount_paise,mode,reference,created_by)
  values(h,bill,amounts[i],case when i=5 then 'Cash' else 'UPI' end,refs[i],u) returning id into rec_id;
  ids:=array_append(ids,rec_id);
 end loop;
 select count(*) into count_before from dm_private.ops_expense_payments where hotel_id=h;
 insert into dm_private.ops_bank_import(hotel_id,bank_label,transaction_date,reference,direction,amount_paise,description,matched_source,matched_id,matched_at,created_by)
 values(h,'Legacy account',today,'LEGACY-200','debit',20000,'Legacy matched','expense_payment',ids[6],now(),u);
 lines:=jsonb_build_array(
 jsonb_build_object('transactionDate',today,'reference','','description','UPI/123456789012/Test','direction','debit','amountPaise',40000,'occurrence',1),
 jsonb_build_object('transactionDate',today,'reference','COMBINED','description','Combined supplier payment','direction','debit','amountPaise',100000,'occurrence',1),
 jsonb_build_object('transactionDate',today,'reference','PART-A','description','Partial payment A','direction','debit','amountPaise',50000,'occurrence',1),
 jsonb_build_object('transactionDate',today,'reference','PART-B','description','Partial payment B','direction','debit','amountPaise',70000,'occurrence',1),
 jsonb_build_object('transactionDate',today,'reference','UNRELATED','description','Other payment','direction','debit','amountPaise',21000,'occurrence',1));
 req:=gen_random_uuid();r:=public.dm_bank_reco_action(h,req,'import',jsonb_build_object('accountKey',acc,'rows',lines));if (r->>'imported')::int<>5 then raise exception 'Import failed';end if;
 r:=public.dm_bank_reco_action(h,req,'import',jsonb_build_object('accountKey',acc,'rows',lines));if (r->>'imported')::int<>5 then raise exception 'Idempotency failed';end if;
 r:=public.dm_bank_reco_action(h,gen_random_uuid(),'import',jsonb_build_object('accountKey',acc,'rows',lines));if (r->>'imported')::int<>0 then raise exception 'Duplicate import';end if;
 r:=public.dm_bank_reco_action(h,gen_random_uuid(),'auto',jsonb_build_object('accountKey',acc));if (r->>'matched')::int<>1 then raise exception 'Unique UPI match failed: %',r;end if;
 r:=public.dm_bank_reco_read(h,'bank',0,200);bank_rows:=r->'rows';if (r->>'total')::int<>6 then raise exception 'Bank register total';end if;
 if not exists(select 1 from jsonb_array_elements(bank_rows) x where x->>'description'='UPI/123456789012/Test' and x->>'status'='Reconciled') then raise exception 'Bank status failed';end if;
 if not exists(select 1 from jsonb_array_elements(bank_rows) x where x->>'description'='Legacy matched' and x->>'status'='Reconciled') then raise exception 'Legacy match lost';end if;
 select x into rowj from jsonb_array_elements(bank_rows) x where x->>'reference'='COMBINED';b1:=(rowj->>'id')::bigint;version:=(rowj->>'reco_version')::bigint;
 r:=public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b1,'version',version,'allocations',jsonb_build_array(jsonb_build_object('source','expense_payment','recordId',ids[2],'amountPaise',70000),jsonb_build_object('source','expense_payment','recordId',ids[3],'amountPaise',30000)),'note','Combined payment','excluded',false));
 if (r->>'allocatedPaise')::bigint<>100000 then raise exception 'Split payment allocation failed';end if;
 select x into rowj from jsonb_array_elements(bank_rows) x where x->>'reference'='PART-A';b2:=(rowj->>'id')::bigint;
 select x into rowj from jsonb_array_elements(bank_rows) x where x->>'reference'='PART-B';b3:=(rowj->>'id')::bigint;
 perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b2,'version',0,'allocations',jsonb_build_array(jsonb_build_object('source','expense_payment','recordId',ids[4],'amountPaise',50000)),'note','','excluded',false));
 r:=public.dm_bank_reco_read(h,'records',0,200);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where (x->>'record_id')::bigint=ids[4] and x->>'status'='Needs review' and (x->>'allocated_paise')::bigint=50000) then raise exception 'Partial source status failed';end if;
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where (x->>'record_id')::bigint=ids[5] and x->>'status'='Cash · not bank eligible') then raise exception 'Cash source visibility failed';end if;
 blocked:=false;begin perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b3,'version',0,'allocations',jsonb_build_array(jsonb_build_object('source','expense_payment','recordId',ids[2],'amountPaise',70000)),'note','','excluded',false));exception when others then if sqlerrm not like 'DM_VALIDATION:Allocation exceeds%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Double allocation accepted';end if;
 perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b3,'version',0,'allocations',jsonb_build_array(jsonb_build_object('source','expense_payment','recordId',ids[4],'amountPaise',70000)),'note','','excluded',false));
 r:=public.dm_bank_reco_read(h,'records',0,200);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where (x->>'record_id')::bigint=ids[4] and x->>'status'='Reconciled') then raise exception 'Multiple bank-to-one record failed';end if;
 blocked:=false;begin perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b3,'version',0,'allocations','[]'::jsonb,'note','','excluded',false));exception when others then if sqlerrm not like 'DM_VALIDATION:Transaction changed%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Stale allocation accepted';end if;
 perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b3,'version',1,'allocations','[]'::jsonb,'note','','excluded',false));
 select x into rowj from jsonb_array_elements(bank_rows) x where x->>'reference'='UNRELATED';
 perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',(rowj->>'id')::bigint,'version',0,'allocations','[]'::jsonb,'note','Outside hotel','excluded',true));
 r:=public.dm_bank_reco_read(h,'bank',0,200);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'status'='Excluded' and x->>'reference'='UNRELATED') then raise exception 'Exclusion failed';end if;
 blocked:=false;begin perform public.dm_bank_reco_read(other,'bank',0,200);exception when others then blocked:=true;end;
 if not blocked then raise exception 'Tenant isolation failed';end if;
 if has_function_privilege('anon','public.dm_bank_reco_read(uuid,text,integer,integer)','EXECUTE') or has_function_privilege('anon','public.dm_bank_reco_action(uuid,uuid,text,jsonb)','EXECUTE') then raise exception 'Anonymous access';end if;
 if (select count(*) from dm_private.ops_expense_payments where hotel_id=h)<>count_before then raise exception 'Financial records modified';end if;
 -- A reconciliation viewer may read, but may not import or mutate allocations.
 update dm_private.memberships set role='Member',permissions='{"reconciliation":["view"]}' where hotel_id=h and user_id=u;
 perform public.dm_bank_reco_read(h,'bank',0,200);
 blocked:=false;begin perform public.dm_bank_reco_action(h,gen_random_uuid(),'account','{"label":"No permission"}');exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'View-only member was allowed to write';end if;
 blocked:=false;begin perform public.dm_bank_reco_action(h,gen_random_uuid(),'allocate',jsonb_build_object('bankId',b1,'version',1,'allocations','[]'::jsonb));exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'View-only member was allowed to allocate';end if;

 raise exception 'ROLLBACK_BANK_RECO_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_BANK_RECO_OK' then raise;end if;
end $test$;
select 'PASS: primary masked account, idempotent imports, exact UPI, historic match, split, partial, no over-allocation, stale save, reset, exclusions, cash visibility, tenant isolation, no financial mutation' as result,(select count(*) from dm_private.hotels where legal_name='Rollback bank reconciliation fixture') as remaining_test_hotels;
