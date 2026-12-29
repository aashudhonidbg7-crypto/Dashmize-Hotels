do $test$
declare h uuid:=gen_random_uuid(); u uuid; s bigint; m bigint; o bigint; o2 bigint; v bigint; po bigint; r jsonb; failed boolean:=false;
begin
 select user_id into u from dm_private.memberships where role='Owner' and active limit 1;
 if u is null then raise exception 'No verified owner for isolated test';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into dm_private.hotels(id,legal_name,created_by) values(h,'Rollback linked stock test',u);
 insert into dm_private.memberships(hotel_id,user_id,role,designation,permissions,active) values(h,u,'Owner','Owner','{}',true);
 r:=dm_private.ops_command(h,'stock.create','{"name":"Test Cola","unit":"pcs","reorderMilli":0,"sku":"TEST-COLA","category":"Beverages","costPaise":2000}');
 s:=(r->>'id')::bigint;
 r:=dm_private.ops_command(h,'stock.fnb_link',jsonb_build_object('id',s,'category','Beverages','pricePaise',4000,'taxBps',0,'existingMenuId',0));
 m:=(r->>'menuId')::bigint;
 if not exists(select 1 from dm_private.ops_menu where hotel_id=h and id=m and stock_item_id=s and price_paise=4000) then raise exception 'Link failed';end if;
 r:=dm_private.ops_command(h,'vendor.create','{"name":"Test supplier","company":"","gstin":"","email":"","phone":""}');
 v:=(r->>'id')::bigint;
 r:=dm_private.ops_command(h,'purchase.create',jsonb_build_object('vendorId',v,'itemId',s,'qtyMilli',3000,'unitCostPaise',2000,'note','Rollback test only'));
 po:=(r->>'id')::bigint;
 perform dm_private.ops_command(h,'purchase.submit',jsonb_build_object('id',po));
 perform dm_private.ops_command(h,'purchase.approve',jsonb_build_object('id',po));
 perform dm_private.ops_command(h,'purchase.receive',jsonb_build_object('id',po));
 if (select on_hand_milli from dm_private.ops_stock where hotel_id=h and id=s)<>3000 then raise exception 'Purchase receipt failed';end if;
 r:=dm_private.ops_command(h,'fnb.create',jsonb_build_object('bookingId',0,'label','Test table','items',jsonb_build_array(jsonb_build_object('menuId',m,'qty',2))));
 o:=(r->>'id')::bigint;
 if (select on_hand_milli from dm_private.ops_stock where hotel_id=h and id=s)<>3000 then raise exception 'Order creation changed stock';end if;
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o,'status','preparing'));
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o,'status','ready'));
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o,'status','served'));
 if (select on_hand_milli from dm_private.ops_stock where hotel_id=h and id=s)<>1000 then raise exception 'Service did not issue stock';end if;
 if (select count(*) from dm_private.ops_stock_moves where hotel_id=h and fnb_order_id=o and delta_milli=-2000)<>1 then raise exception 'Missing unique F&B stock movement';end if;
 r:=dm_private.ops_command(h,'fnb.create',jsonb_build_object('bookingId',0,'label','Second table','items',jsonb_build_array(jsonb_build_object('menuId',m,'qty',2))));
 o2:=(r->>'id')::bigint;
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o2,'status','preparing'));
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o2,'status','ready'));
 begin
  perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o2,'status','served'));
 exception when raise_exception then
  if sqlerrm not like 'DM_VALIDATION:Insufficient available stock%' then raise;end if;
  failed:=true;
 end;
 if not failed or (select status from dm_private.ops_orders where hotel_id=h and id=o2)<>'ready' or (select on_hand_milli from dm_private.ops_stock where hotel_id=h and id=s)<>1000 then raise exception 'Stock validation did not roll back';end if;
 perform dm_private.ops_command(h,'fnb.status',jsonb_build_object('id',o2,'status','cancelled'));
 if (select on_hand_milli from dm_private.ops_stock where hotel_id=h and id=s)<>1000 then raise exception 'Cancelled order changed stock';end if;
 raise exception 'ROLLBACK_LINKED_STOCK_OK' using errcode='P0002';
exception when no_data_found then if sqlerrm<>'ROLLBACK_LINKED_STOCK_OK' then raise;end if;
end $test$;
select 'passed: link, service issue, insufficient stock rollback, cancellation' as result, (select count(*) from dm_private.hotels where legal_name='Rollback linked stock test') as remaining_test_hotels;
