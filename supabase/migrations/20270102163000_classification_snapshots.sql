-- Preserve prior invoices. Default applies to new hotel room bookings only.
alter table dm_private.core_bookings add column room_sac text check(room_sac ~ '^[0-9]{6}$');
alter table dm_private.core_bookings alter column room_sac set default '996311';
alter table dm_private.ops_stock add column hsn_sac text check(hsn_sac ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$');
alter table dm_private.ops_menu add column hsn_sac text check(hsn_sac ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$');
alter table dm_private.ops_order_lines add column hsn_sac text check(hsn_sac ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$');

-- Patch only known expressions in the existing locked, permission-checked
-- commands. Abort on schema drift, preserving function ownership and ACLs.
do $migration$
declare
 target regprocedure;
 definition text;
 pair text[];
begin
 target:='dm_private.ops_command(uuid,text,jsonb)'::regprocedure;
 definition:=pg_get_functiondef(target);
 foreach pair slice 1 in array array[
  [$$'unit','pricePaise','taxBps']$$,$$'unit','pricePaise','taxBps','hsnSac']$$],
  [$$'reorderMilli','sku','category','costPaise']$$,$$'reorderMilli','sku','category','costPaise','hsnSac']$$],
  [$$'description','quantityMilli','ratePaise','taxBps','taxablePaise','cgstPaise','sgstPaise','igstPaise']);$$,
   $$'description','quantityMilli','ratePaise','taxBps','taxablePaise','cgstPaise','sgstPaise','igstPaise','hsnSac']);
   if line ? 'hsnSac' and (jsonb_typeof(line->'hsnSac') <> 'string' or line->>'hsnSac' !~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$') then raise exception 'DM_VALIDATION:Use a 4, 6 or 8 digit HSN/SAC.';end if;$$],
  [$$'menuId',mid,'name',menu.name$$,$$'menuId',mid,'hsnSac',menu.hsn_sac,'name',menu.name$$],
  [$$ops_order_lines(hotel_id,order_id,line_no,menu_id,name,$$,$$ops_order_lines(hotel_id,order_id,line_no,menu_id,hsn_sac,name,$$],
  [$$(line->>'menuId')::bigint,line->>'name'$$,$$(line->>'menuId')::bigint,line->>'hsnSac',line->>'name'$$],
  [$$return jsonb_build_object('id',id);$$,
   $$if p ? 'hsnSac' and p_action in ('menu.create','menu.edit','stock.create','stock.edit') then
     if coalesce(p->>'hsnSac','') !~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})?$' then raise exception 'DM_VALIDATION:Use a 4, 6 or 8 digit HSN/SAC.';end if;
     if p_action in ('menu.create','menu.edit') then
       update dm_private.ops_menu x set hsn_sac=nullif(p->>'hsnSac','') where x.hotel_id=p_hotel and x.id=cmd.id;
     else
       update dm_private.ops_stock x set hsn_sac=nullif(p->>'hsnSac','') where x.hotel_id=p_hotel and x.id=cmd.id;
     end if;
   end if;
   return jsonb_build_object('id',id);$$]
 ] loop
   if array_length(string_to_array(definition,pair[1]),1)<>2 then raise exception 'Unexpected operations definition: %',pair[1];end if;
   definition:=replace(definition,pair[1],pair[2]);
 end loop;
 execute definition;
 definition:=pg_get_functiondef('dm_private.core_finance(uuid,text,jsonb)'::regprocedure);
 if strpos(definition,$$'name',l.name,'qty',l.qty$$)=0 or strpos(definition,$$'legalName',settings->>'legalName'$$)=0 then raise exception 'Unexpected invoice definition';end if;
 definition:=replace(definition,$$'name',l.name,'qty',l.qty$$,$$'name',l.name,'hsn',l.hsn_sac,'qty',l.qty$$);
 execute replace(definition,$$'legalName',settings->>'legalName'$$,$$'roomSac',b.room_sac,'legalName',settings->>'legalName'$$);
 definition:=pg_get_functiondef('dm_private.workspace_data(uuid)'::regprocedure);
 if strpos(definition,$$'bookingReference',b.booking_reference$$)=0 then raise exception 'Unexpected booking definition';end if;
 execute replace(definition,$$'bookingReference',b.booking_reference$$,$$'bookingReference',b.booking_reference,'roomSac',b.room_sac$$);
end $migration$;
