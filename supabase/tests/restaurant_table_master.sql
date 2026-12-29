-- Synthetic data only, all writes rolled back.
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000092','authenticated','authenticated','table-master-test@example.test',now(),now(),now(),'{"full_name":"Table Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000092',true);
do $$
declare h uuid:=public.dm_create_hotel('Table test A'); h2 uuid:=public.dm_create_hotel('Table test B'); a jsonb; b jsonb; r jsonb; data jsonb; req uuid:=gen_random_uuid(); body jsonb:='{"name":"T01","capacity":4,"restaurantName":"Main Restaurant","restaurantFloor":"Ground","active":true,"notes":""}'; blocked boolean:=false;
begin
 a:=public.dm_core_command(h,req,'table.create',body);
 if a<>public.dm_core_command(h,req,'table.create',body) then raise exception 'Retry must be idempotent';end if;
 data:=public.dm_get_workspace(h)->'data'->'reviewV22';
 if jsonb_array_length(data->'restaurants')<>1 or jsonb_array_length(data->'tables')<>1 or data->'tables'->0->>'id'<>a->>'id' then raise exception 'First table not persisted';end if;
 if data->'restaurants'->0->>'name'<>'Main Restaurant' then raise exception 'First restaurant not persisted';end if;
 b:=public.dm_core_command(h,gen_random_uuid(),'table.create',jsonb_build_object('name','T02','capacity',6,'restaurantId',a->'restaurantId','active',true,'notes','Window'));
 perform public.dm_core_command(h,gen_random_uuid(),'table.edit',jsonb_build_object('id',b->'id','name','T03','capacity',8,'restaurantId',a->'restaurantId','active',false,'notes','Changed'));
 r:=public.dm_core_command(h,gen_random_uuid(),'restaurant.create','{"name":"Rooftop","floor":"4","notes":""}');
 perform public.dm_core_command(h,gen_random_uuid(),'restaurant.edit',jsonb_build_object('id',r->'id','name','Roof Terrace','floor','4','notes',''));
 data:=public.dm_get_workspace(h)->'data'->'reviewV22';
 if jsonb_array_length(data->'tables')<>2 or not exists(select 1 from jsonb_array_elements(data->'tables') t where t->>'name'='T03' and t->>'capacity'='8' and t->>'active'='false') then raise exception 'Edit failed';end if;
 if not exists(select 1 from jsonb_array_elements(data->'restaurants') t where t->>'name'='Roof Terrace') then raise exception 'Restaurant edit failed';end if;
 begin perform public.dm_core_command(h,gen_random_uuid(),'table.create',jsonb_build_object('name','t01','capacity',4,'restaurantId',a->'restaurantId','active',true));exception when unique_violation then blocked:=true;end;
 if not blocked then raise exception 'Duplicate table accepted';end if;
 blocked:=false;
 begin perform public.dm_core_command(h2,gen_random_uuid(),'table.create',jsonb_build_object('name','T01','capacity',4,'restaurantId',a->'restaurantId','active',true));exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'Cross hotel reference accepted';end if;
 if jsonb_array_length(public.dm_get_workspace(h2)->'data'->'reviewV22'->'tables')<>0 then raise exception 'Cross hotel exposure';end if;
 blocked:=false;
 begin perform public.dm_core_command(h2,gen_random_uuid(),'table.create',body||'{"capacity":0}');exception when others then blocked:=true;end;
 if not blocked or jsonb_array_length(public.dm_get_workspace(h2)->'data'->'reviewV22'->'restaurants')<>0 then raise exception 'Failed table created restaurant';end if;
 raise notice 'PASS: create, edit, first restaurant atomicity, idempotency, duplicate protection and tenant isolation';
end $$;
rollback;
