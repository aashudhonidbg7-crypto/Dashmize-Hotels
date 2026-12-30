do $test$
declare h uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); u uuid; v bigint; bill bigint; r jsonb; failed boolean:=false; data jsonb;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No owner available for isolated test';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback structured form test',u),(other,'Rollback structured form test',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 r:=dm_private.ops_command(h,'vendor.create','{"name":"Test Vendor","company":"Test Co","registration":"Registered","gstin":"29ABCDE1234F1Z5","email":"test@example.test","phone":"9876543210","contactPerson":"Contact","state":"Karnataka","address":"Test address"}');v:=(r->>'id')::bigint;
 if not exists(select 1 from dm_private.ops_vendors where hotel_id=h and id=v and registration='Registered' and contact_person='Contact' and state='Karnataka') then raise exception 'Vendor detail persistence failed';end if;
 data:=jsonb_build_object('vendorId',v,'invoiceRef','TEST-ITEMS','invoiceDate','2026-12-28','dueDate','2027-01-10','category','Supplies','description','Test','taxablePaise',10000,'cgstPaise',900,'sgstPaise',900,'igstPaise',0,'lineItems',jsonb_build_array(jsonb_build_object('description','Test stock','quantityMilli',2000,'ratePaise',5000,'taxBps',1800,'taxablePaise',10000,'cgstPaise',900,'sgstPaise',900,'igstPaise',0)));
 r:=dm_private.ops_command(h,'expense.create',data);bill:=(r->>'id')::bigint;
 if not exists(select 1 from dm_private.ops_expenses where hotel_id=h and id=bill and total_paise=11800 and due_date='2027-01-10' and jsonb_array_length(line_items)=1 and status='draft') then raise exception 'Bill lines or due date failed';end if;
 begin
  perform dm_private.ops_command(h,'expense.create',data||'{"invoiceRef":"TEST-BAD","taxablePaise":10001}'::jsonb);
 exception when raise_exception then if sqlerrm not like 'DM_VALIDATION:Bill totals must match%' then raise;end if;failed:=true;
 end;
 if not failed then raise exception 'Mismatched lines accepted';end if;
 failed:=false;
 begin
  perform dm_private.ops_command(h,'expense.create',data);
 exception when unique_violation then failed:=true;
 end;
 if not failed then raise exception 'Duplicate invoice accepted';end if;
 failed:=false;
 begin
  perform dm_private.ops_command(h,'vendor.bulk','{"rows":[{"name":"Bulk test","company":"","registration":"Unregistered"},{"name":"Bad GST","company":"","registration":"Registered"}]}');
 exception when raise_exception then failed:=true;
 end;
 if not failed or exists(select 1 from dm_private.ops_vendors where hotel_id=h and name='Bulk test') then raise exception 'Bulk transaction did not roll back';end if;
 r:=dm_private.ops_command(h,'vendor.bulk','{"rows":[{"name":"Bulk A","company":"","registration":"Unregistered","contactPerson":"A"},{"name":"Bulk B","company":"","registration":"Unregistered","contactPerson":"B"}]}');
 if (r->>'count')::int<>2 then raise exception 'Bulk count failed';end if;
 failed:=false;begin perform dm_private.ops_command(other,'vendor.create','{"name":"Denied"}');exception when others then failed:=true;end;
 if not failed then raise exception 'Cross-tenant permission failed';end if;
 if exists(select 1 from dm_private.ops_stock_moves where hotel_id=h) then raise exception 'Supplier bill generated stock movement';end if;
 raise exception 'ROLLBACK_STRUCTURED_FORMS_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_STRUCTURED_FORMS_OK' then raise;end if;
end $test$;
select 'passed: vendor fields, bill line totals, duplicate bill, all-or-nothing bulk, tenant access, no stock mutation' as result,(select count(*) from dm_private.hotels where legal_name='Rollback structured form test') as remaining_test_hotels;
