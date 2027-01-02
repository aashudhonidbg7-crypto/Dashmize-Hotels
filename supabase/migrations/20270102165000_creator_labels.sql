-- Capture display names for new records. Never attribute legacy rows to the
-- operator who happens to run an upgrade.
create function dm_private.capture_creator_label() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.creator_label:=(select nullif(trim(p.full_name),'') from dm_private.profiles p where p.user_id=auth.uid());
 return new;
end $$;
revoke all on function dm_private.capture_creator_label() from public,anon,authenticated;
do $$
declare t text; definition text;
begin
 foreach t in array array['core_guests','core_bookings','ops_stock','ops_orders','ops_purchases','ops_expenses'] loop
   execute format('alter table dm_private.%I add column creator_label text',t);
   execute format('create trigger capture_creator_label before insert on dm_private.%I for each row execute function dm_private.capture_creator_label()',t);
 end loop;
 definition:=pg_get_functiondef('dm_private.workspace_data(uuid)'::regprocedure);
 if strpos(definition,'''bookingReference'',b.booking_reference')=0 or strpos(definition,'''id'',g.id,''name'',g.name')=0 then raise exception 'Workspace schema changed';end if;
 definition:=replace(definition,'''bookingReference'',b.booking_reference','''bookingReference'',b.booking_reference,''creator_label'',b.creator_label,''createdAt'',b.created_at');
 execute replace(definition,'''id'',g.id,''name'',g.name','''id'',g.id,''name'',g.name,''creator_label'',g.creator_label');
end $$;
