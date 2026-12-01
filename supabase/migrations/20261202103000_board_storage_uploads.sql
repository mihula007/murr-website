-- Supabase standard uploads validate Storage RLS when upload starts and when
-- it completes. This lets session closure reject late files without leaving
-- a two-hour signed upload token that could create an orphan object.
alter table app.board_sessions drop column cleanup_after;

create or replace function public.can_upload_board_background(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from app.board_sessions s
    join app.board_members m on m.session_id = s.id
    join app.profiles p on p.id = m.user_id
    join app.board_backgrounds b on b.session_id = s.id
      and b.path = object_name and b.status = 'pending'
    where s.id::text = split_part(object_name, '/', 1)
      and s.status = 'active'
      and s.expires_at > now()
      and s.owner_id = (select auth.uid())
      and m.user_id = (select auth.uid())
      and p.access_role in ('officer', 'master', 'admin')
  );
$function$;
revoke all on function public.can_upload_board_background(text) from public, anon;
grant execute on function public.can_upload_board_background(text) to authenticated;

drop policy board_backgrounds_deny_direct on storage.objects;
create policy board_backgrounds_client_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'board-backgrounds'
    and public.can_upload_board_background(name)
  );
create policy board_backgrounds_deny_direct
  on storage.objects for all to authenticated
  using (bucket_id = 'board-backgrounds' and false)
  with check (bucket_id = 'board-backgrounds' and false);

-- Existing Realtime subscriptions are authorized at channel join. When a
-- member loses clan access, notify each active room so that the affected
-- browser closes its already-open channel immediately.
create or replace function public.notify_board_access_revoked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  room record;
begin
  if tg_op = 'UPDATE'
    and (old.access_role not in ('member', 'officer', 'master', 'admin')
      or new.access_role in ('member', 'officer', 'master', 'admin')) then
    return new;
  end if;

  for room in
    select s.id
    from app.board_sessions s
    join app.board_members m on m.session_id = s.id
    where m.user_id = old.id and s.status = 'active'
  loop
    perform realtime.send(
      payload => jsonb_build_object('userId', old.id),
      event => 'access-revoked',
      topic => room.id::text,
      private => true
    );
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_board_access_revoked() from public, anon, authenticated;
create trigger board_access_revoked_after_role_change
  after update of access_role on app.profiles
  for each row execute function public.notify_board_access_revoked();
create trigger board_access_revoked_before_profile_delete
  before delete on app.profiles
  for each row execute function public.notify_board_access_revoked();
