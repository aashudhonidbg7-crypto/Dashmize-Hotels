create function public.dm_provision_first_hotel(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid:=dm_private.verified_user(); v_email text; v_hotel uuid;
begin
 if length(trim(coalesce(p_name,''))) not between 1 and 160 then raise exception 'Enter a valid hotel name' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text,0));
 select lower(email) into v_email from auth.users where id=v_id;
 -- Existing or deactivated memberships must never be elevated or replaced.
 if exists(select 1 from dm_private.memberships where user_id=v_id) then
   return null;
 end if;
 -- A live invitation takes precedence; no ownership is assigned to its hotel.
 if exists(select 1 from dm_private.invitations i join dm_private.hotels h on h.id=i.hotel_id
  where i.email=v_email and i.status='pending' and i.expires_at>now() and h.archived_at is null) then
   return null;
 end if;
 -- This existing RPC creates a NEW hotel and owner membership atomically, using auth.uid().
 v_hotel:=public.dm_create_hotel(trim(p_name));
 return v_hotel;
end $$;
revoke all on function public.dm_provision_first_hotel(text) from public,anon,authenticated,service_role;
grant execute on function public.dm_provision_first_hotel(text) to authenticated;
