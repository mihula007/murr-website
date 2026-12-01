-- Recheck active membership and current clan role whenever a private channel
-- subscription or client message is authorized.
create or replace function public.can_access_board_realtime()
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
    where s.id::text = realtime.topic()
      and s.status = 'active'
      and s.expires_at > now()
      and m.user_id = (select auth.uid())
      and p.access_role in ('member', 'officer', 'master', 'admin')
  );
$function$;
revoke all on function public.can_access_board_realtime() from public, anon;
grant execute on function public.can_access_board_realtime() to authenticated;

drop policy board_private_read on realtime.messages;
drop policy board_private_send on realtime.messages;
create policy board_private_read
  on realtime.messages for select to authenticated
  using (public.can_access_board_realtime());
create policy board_private_send
  on realtime.messages for insert to authenticated
  with check (
    public.can_access_board_realtime()
    and realtime.messages.payload->>'event' in ('preview', 'cursor')
  );
