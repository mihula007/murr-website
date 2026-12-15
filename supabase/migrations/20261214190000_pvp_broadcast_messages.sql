-- AR-54–57: только последнее сообщение турнира в каждом канале участника.
create table app.pvp_broadcast_messages (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  user_id uuid not null references app.profiles(id) on delete cascade,
  channel text not null check (channel in ('telegram', 'max', 'vk')),
  chat_id bigint not null,
  recipient_id bigint not null,
  message_id text not null,
  media text,
  subject text not null,
  body text not null,
  revision integer not null default 0 check (revision >= 0),
  decided boolean not null default false,
  choosing boolean not null default false,
  unique (tournament_id, user_id, channel),
  unique (channel, chat_id, message_id)
);
create index pvp_broadcast_messages_user on app.pvp_broadcast_messages(user_id);
alter table app.pvp_broadcast_messages enable row level security;
revoke all on app.pvp_broadcast_messages from public, anon, authenticated;
grant select, insert, update, delete on app.pvp_broadcast_messages to service_role;
