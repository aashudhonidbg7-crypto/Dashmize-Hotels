begin;
create function public.dm_update_pending_invite(p_hotel uuid,p_invite uuid,p_name text,p_role text,p_designation text,p_permissions jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from dm_private.hotels where id=p_hotel for update;
 perform dm_private.require_member(p_hotel,true);
 if p_role not in ('Owner','Member') or not dm_private.valid_permissions(p_permissions)
 or length(trim(coalesce(p_name,''))) not between 1 and 160 or length(trim(coalesce(p_designation,''))) not between 1 and 80
 then raise exception 'Invalid invitation settings' using errcode='22023'; end if;
 update dm_private.invitations set full_name=trim(p_name),role=p_role,designation=trim(p_designation),
 permissions=case when p_role='Owner' then '{}'::jsonb else p_permissions end
 where hotel_id=p_hotel and id=p_invite and status='pending' and expires_at>now();
 if not found then raise exception 'Invitation is no longer pending' using errcode='22023'; end if;
 perform dm_private.audit(p_hotel,'invitation.permissions_changed',jsonb_build_object('id',p_invite,'role',p_role));
end $$;
revoke all on function public.dm_update_pending_invite(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.dm_update_pending_invite(uuid,uuid,text,text,text,jsonb) to authenticated;
commit;
