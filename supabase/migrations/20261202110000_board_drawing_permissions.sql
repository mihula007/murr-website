-- Existing active rooms keep the drawing access they had before this setting.
alter table app.board_sessions
  add column allow_member_drawing boolean not null default true;
alter table app.board_sessions
  alter column allow_member_drawing set default false;

create or replace function public.can_draw_board_realtime()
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
      and (s.owner_id = m.user_id or s.allow_member_drawing)
  );
$function$;
revoke all on function public.can_draw_board_realtime() from public, anon;
grant execute on function public.can_draw_board_realtime() to authenticated;

drop policy board_private_send on realtime.messages;
create policy board_private_send
  on realtime.messages for insert to authenticated
  with check (
    public.can_access_board_realtime()
    and realtime.messages.payload->>'authorId' = (select auth.uid())::text
    and (
      realtime.messages.payload->>'event' = 'cursor'
      or (
        realtime.messages.payload->>'event' = 'preview'
        and (
          public.can_draw_board_realtime()
          or realtime.messages.payload->'action' = 'null'::jsonb
        )
      )
    )
  );
