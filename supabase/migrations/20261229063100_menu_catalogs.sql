begin;
create table dm_private.menu_catalog (
 hotel_id uuid not null references dm_private.hotels(id), kind text not null check(kind in ('category','unit')),
 name text not null check(length(name) between 1 and 80 and name=btrim(name)),
 active boolean not null default true, primary key(hotel_id,kind,name)
);
create unique index menu_catalog_name_ci on dm_private.menu_catalog(hotel_id,kind,lower(name));
alter table dm_private.menu_catalog enable row level security;
revoke all on dm_private.menu_catalog from public,anon,authenticated;
create function dm_private.seed_menu_catalog(p_hotel uuid) returns void language sql security definer set search_path='' as $$
 insert into dm_private.menu_catalog(hotel_id,kind,name) select p_hotel,kind,name from (values
 ('category','Food'),('category','Drinks'),('category','Breakfast'),('category','Snacks'),('category','Desserts'),('category','Combo Meals'),
 ('unit','Plate'),('unit','Glass'),('unit','Cup'),('unit','Piece'),('unit','Portion'),('unit','Bottle')) d(kind,name) on conflict do nothing
$$;
select dm_private.seed_menu_catalog(id) from dm_private.hotels;
insert into dm_private.menu_catalog(hotel_id,kind,name)
select distinct hotel_id,'category',btrim(category) from dm_private.ops_menu where length(btrim(category)) between 1 and 80 on conflict do nothing;
insert into dm_private.menu_catalog(hotel_id,kind,name)
select distinct hotel_id,'unit',btrim(unit) from dm_private.ops_menu where length(btrim(unit)) between 1 and 24 on conflict do nothing;
create function dm_private.seed_menu_catalog_on_hotel() returns trigger language plpgsql security definer set search_path='' as $$
begin perform dm_private.seed_menu_catalog(new.id);return new;end $$;
create trigger menu_catalog_on_hotel after insert on dm_private.hotels for each row execute function dm_private.seed_menu_catalog_on_hotel();
-- Keep old import paths working; register a new item category/unit if absent, but do not reuse archived names.
create function dm_private.menu_catalog_track() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or new.category is distinct from old.category then
  if exists(select 1 from dm_private.menu_catalog where hotel_id=new.hotel_id and kind='category' and lower(name)=lower(btrim(new.category)) and not active) then raise exception 'DM_VALIDATION:Choose an active menu category.';end if;
  insert into dm_private.menu_catalog(hotel_id,kind,name) values(new.hotel_id,'category',btrim(new.category)) on conflict do nothing;
 end if;
 if tg_op='INSERT' or new.unit is distinct from old.unit then
  if exists(select 1 from dm_private.menu_catalog where hotel_id=new.hotel_id and kind='unit' and lower(name)=lower(btrim(new.unit)) and not active) then raise exception 'DM_VALIDATION:Choose an active menu unit.';end if;
  insert into dm_private.menu_catalog(hotel_id,kind,name) values(new.hotel_id,'unit',btrim(new.unit)) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger track_menu_catalog before insert or update of category,unit on dm_private.ops_menu for each row execute function dm_private.menu_catalog_track();
create function public.dm_menu_catalog(p_hotel uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.core_permission(p_hotel,'fnb','view');
 return coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'name',name) order by kind,name) from dm_private.menu_catalog where hotel_id=p_hotel and active),'[]');
end $$;
create function public.dm_menu_catalog_change(p_hotel uuid,p_kind text,p_action text,p_name text,p_new text default '') returns void language plpgsql security definer set search_path='' as $$
declare old_name text; v text:=btrim(coalesce(p_new,'')); n text:=btrim(coalesce(p_name,''));
begin
 perform dm_private.core_permission(p_hotel,'fnb',case when p_action='add' then 'create' else 'edit' end);
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.core_permission(p_hotel,'fnb',case when p_action='add' then 'create' else 'edit' end);
 if p_kind is null or p_action is null or p_kind not in ('category','unit') or p_action not in ('add','rename','archive') or length(n) not between 1 and (case when p_kind='unit' then 24 else 80 end) then raise exception 'DM_VALIDATION:Enter valid catalog details.';end if;
 select name into old_name from dm_private.menu_catalog where hotel_id=p_hotel and kind=p_kind and lower(name)=lower(n) and active;
 if p_action='add' then
  if old_name is not null then raise exception 'DM_VALIDATION:Name already exists.';end if;
  insert into dm_private.menu_catalog(hotel_id,kind,name) values(p_hotel,p_kind,n) on conflict (hotel_id,kind,(lower(name))) do update set active=true;
 elsif old_name is null then raise exception 'DM_VALIDATION:Choose an existing name.';
 elsif p_action='archive' then
  if exists(select 1 from dm_private.ops_menu where hotel_id=p_hotel and active and lower(case when p_kind='category' then category else unit end)=lower(old_name)) then raise exception 'DM_VALIDATION:Move active items to another value before deleting.';end if;
  update dm_private.menu_catalog set active=false where hotel_id=p_hotel and kind=p_kind and name=old_name;
 else
  if length(v) not between 1 and (case when p_kind='unit' then 24 else 80 end) or lower(v)=lower(old_name) then raise exception 'DM_VALIDATION:Choose a new unique name.';end if;
  insert into dm_private.menu_catalog(hotel_id,kind,name) values(p_hotel,p_kind,v);
  if p_kind='category' then update dm_private.ops_menu set category=v where hotel_id=p_hotel and active and lower(category)=lower(old_name);
  else update dm_private.ops_menu set unit=v where hotel_id=p_hotel and active and lower(unit)=lower(old_name);end if;
  update dm_private.menu_catalog set active=false where hotel_id=p_hotel and kind=p_kind and name=old_name;
 end if;
 perform dm_private.audit(p_hotel,'menu_catalog.'||p_action,jsonb_build_object('kind',p_kind,'name',n,'new',v));
end $$;
revoke all on function dm_private.seed_menu_catalog(uuid),dm_private.seed_menu_catalog_on_hotel(),dm_private.menu_catalog_track(),public.dm_menu_catalog(uuid),public.dm_menu_catalog_change(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.dm_menu_catalog(uuid),public.dm_menu_catalog_change(uuid,text,text,text,text) to authenticated;
commit;
