begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_user_meta_data) values ('bb000000-0000-4000-8000-000000000099','authenticated','authenticated','approved-ui-test@example.test',now(),now(),now(),'{"full_name":"Test Owner"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000099',true);
do $$
declare h uuid:=public.dm_create_hotel('Approved fixture A'); h2 uuid:=public.dm_create_hotel('Approved fixture B'); y integer:=public.dm_financial_year(h); m jsonb; blocked boolean:=false;
begin
 if jsonb_array_length(public.dm_menu_catalog(h))<>12 then raise exception 'Catalog defaults missing';end if;
 perform public.dm_set_financial_year(h,y-1);
 if public.dm_financial_year(h)<>y-1 or public.dm_financial_year(h2)<>y then raise exception 'Year isolation failed';end if;
 perform public.dm_menu_catalog_change(h,'category','add','Test category','');
 m:=public.dm_core_command(h,gen_random_uuid(),'menu.create','{"name":"Test dish","category":"Test category","unit":"Plate","pricePaise":10000,"taxBps":500}');
 begin perform public.dm_menu_catalog_change(h,'category','archive','Test category','');exception when others then blocked:=true;end;
 if not blocked then raise exception 'Archived a category used by an active item';end if;
 perform public.dm_menu_catalog_change(h,'category','rename','Test category','Renamed category');
 if not exists(select 1 from jsonb_array_elements(public.dm_menu_catalog(h)) x where x->>'name'='Renamed category') then raise exception 'Rename not saved';end if;
 if exists(select 1 from jsonb_array_elements(public.dm_menu_catalog(h2)) x where x->>'name'='Renamed category') then raise exception 'Catalog tenant leak';end if;
end $$;
rollback;
select 'PASS catalog defaults, rename, deletion guard and independent financial year' as result;
