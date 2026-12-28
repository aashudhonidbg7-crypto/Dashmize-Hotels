begin;
alter table dm_private.invitations drop constraint invitations_delivery_status_check;
alter table dm_private.invitations add constraint invitations_delivery_status_check check(delivery_status in ('pending','sent','failed','available'));
create or replace function public.dm_invite_delivery(p_invite uuid,p_status text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('sent','failed','available') then raise exception 'Invalid delivery status'; end if;
 update dm_private.invitations set delivery_status=p_status where id=p_invite and status='pending';
end $$;
-- Existing users with a pending invitation may accept it using their verified account.
create function public.dm_update_profile_field(p_field text,p_value text) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=dm_private.verified_user(); v text:=trim(coalesce(p_value,''));
begin
 perform public.dm_bootstrap();
 if p_field='name' then
  if length(v) not between 1 and 160 then raise exception 'Invalid name' using errcode='22023'; end if;
  update dm_private.profiles set full_name=v,updated_at=now() where user_id=uid;
 elsif p_field='mobile' then
  if v<>'' and (length(v)>25 or v !~ '^\+?[0-9 ()-]+$' or length(regexp_replace(v,'[^0-9]','','g')) not between 7 and 15) then
    raise exception 'Invalid phone number' using errcode='22023';
  end if;
  update dm_private.profiles set mobile=v,updated_at=now() where user_id=uid;
 else raise exception 'Invalid profile field' using errcode='22023';
 end if;
end $$;
revoke all on function public.dm_update_profile_field(text,text) from public,anon,authenticated,service_role;
grant execute on function public.dm_update_profile_field(text,text) to authenticated;
commit;
