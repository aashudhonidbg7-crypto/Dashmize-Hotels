begin;
create function public.dm_staff_dashboard(p_hotel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform dm_private.core_permission(p_hotel,'dashboard','view');
 return jsonb_build_object(
 'rooms',(select count(*) from dm_private.core_rooms where hotel_id=p_hotel and archived_at is null),
 'occupied',(select count(*) from dm_private.core_rooms where hotel_id=p_hotel and archived_at is null and status='occupied'),
 'vacant',(select count(*) from dm_private.core_rooms where hotel_id=p_hotel and archived_at is null and status='vacant'),
 'bookings',(select count(*) from dm_private.core_bookings where hotel_id=p_hotel and status<>'cancelled'),
 'checkedIn',(select count(*) from dm_private.core_bookings where hotel_id=p_hotel and status='checked_in'),
 'guests',(select count(*) from dm_private.core_guests where hotel_id=p_hotel and archived_at is null));
end $$;
revoke all on function public.dm_staff_dashboard(uuid) from public,anon,authenticated,service_role;
grant execute on function public.dm_staff_dashboard(uuid) to authenticated;
commit;
