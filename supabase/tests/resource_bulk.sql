begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000098','authenticated','authenticated','bulk-resources@example.test',now(),now(),now(),'{"full_name":"Bulk Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000098',true);
do $$
declare h uuid:=public.dm_create_hotel('Bulk fixture'); r jsonb; outlet uuid; blocked boolean:=false; request uuid:=gen_random_uuid(); body jsonb:='{"rows":[{"name":"A","floor":"1","notes":""},{"name":"B","floor":"2","notes":""}]}';
begin
 r:=public.dm_core_command(h,request,'restaurant.bulk',body);
 if (r->>'count')::int<>2 or r<>public.dm_core_command(h,request,'restaurant.bulk',body) then raise exception 'Bulk create or retry failed';end if;
 outlet:=(public.dm_get_workspace(h)->'data'->'reviewV22'->'restaurants'->0->>'id')::uuid;
 perform public.dm_core_command(h,gen_random_uuid(),'table.bulk',jsonb_build_object('rows',jsonb_build_array(jsonb_build_object('name','T1','restaurantId',outlet,'capacity',4,'active',true),jsonb_build_object('name','T2','restaurantId',outlet,'capacity',4,'active',true))));
 perform public.dm_core_command(h,gen_random_uuid(),'banquet.bulk','{"rows":[{"name":"Hall","floor":"1","capacity":20,"ratePaise":10000,"active":true}]}');
 begin perform public.dm_core_command(h,gen_random_uuid(),'restaurant.bulk','{"rows":[{"name":"C","floor":"3"},{"name":"A","floor":"3"}]}');exception when others then blocked:=true;end;
 if not blocked or jsonb_array_length(public.dm_get_workspace(h)->'data'->'reviewV22'->'restaurants')<>2 then raise exception 'Bulk rollback failed';end if;
end $$;
rollback;
select 'PASS atomic restaurant, table and banquet bulk with retry and rollback' result;
