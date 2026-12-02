alter table app.board_sessions
  add column camera_zoom numeric not null default 1 check (camera_zoom between 0.25 and 3),
  add column camera_x numeric not null default 0 check (camera_x between -100000 and 100000),
  add column camera_y numeric not null default 0 check (camera_y between -100000 and 100000);

create table app.board_chat_messages (
  id uuid primary key,
  session_id uuid not null references app.board_sessions(id) on delete cascade,
  author_id uuid references app.profiles(id) on delete set null,
  author_nickname text not null,
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now()
);
create index board_chat_messages_session_created_idx
  on app.board_chat_messages(session_id, created_at desc);
alter table app.board_chat_messages enable row level security;
alter table app.board_chat_messages force row level security;
revoke all on app.board_chat_messages from public, anon, authenticated;

-- Camera movement is private-room data, but participants may move the shared
-- view even when the owner has disabled their drawing tools.
drop policy board_private_send on realtime.messages;
create policy board_private_send
  on realtime.messages for insert to authenticated
  with check (
    public.can_access_board_realtime()
    and realtime.messages.payload->>'authorId' = (select auth.uid())::text
    and (
      realtime.messages.payload->>'event' = 'cursor'
      or realtime.messages.payload->>'event' = 'camera'
      or (
        realtime.messages.payload->>'event' = 'preview'
        and (
          public.can_draw_board_realtime()
          or realtime.messages.payload->'action' = 'null'::jsonb
        )
      )
    )
  );