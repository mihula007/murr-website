-- DSK: private, temporary tactical drawing sessions.
create table app.board_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  invite_hash text,
  status text not null default 'active'
    check (status in ('active', 'closing')),
  state jsonb not null default '{"elements":[],"history":{}}'::jsonb
    check (jsonb_typeof(state) = 'object'
      and jsonb_typeof(state->'elements') = 'array'
      and jsonb_typeof(state->'history') = 'object'
      and octet_length(state::text) <= 1048576),
  version bigint not null default 0 check (version >= 0),
  action_count integer not null default 0
    check (action_count between 0 and 50000),
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  cleanup_attempts integer not null default 0 check (cleanup_attempts >= 0),
  cleanup_error text,
  check (expires_at > created_at
    and expires_at <= created_at + interval '24 hours')
);

create index board_sessions_owner_active
  on app.board_sessions (owner_id, expires_at) where status = 'active';
create index board_sessions_expiry
  on app.board_sessions (expires_at, last_activity_at);

create table app.board_members (
  session_id uuid not null references app.board_sessions (id) on delete cascade,
  user_id uuid not null references app.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  undo_stack jsonb not null default '[]'::jsonb
    check (jsonb_typeof(undo_stack) = 'array'
      and jsonb_array_length(undo_stack) <= 100),
  redo_stack jsonb not null default '[]'::jsonb
    check (jsonb_typeof(redo_stack) = 'array'
      and jsonb_array_length(redo_stack) <= 100),
  primary key (session_id, user_id)
);
create index board_members_user on app.board_members (user_id, session_id);
create index board_members_activity on app.board_members (session_id, last_seen_at desc);

create table app.board_operations (
  session_id uuid not null references app.board_sessions (id) on delete cascade,
  operation_id uuid not null,
  version bigint not null,
  author_id uuid references app.profiles (id) on delete set null,
  action jsonb,
  created_at timestamptz not null default now(),
  primary key (session_id, operation_id),
  unique (session_id, version),
  check (action is null or octet_length(action::text) <= 8192)
);
create index board_operations_changes
  on app.board_operations (session_id, version desc) where action is not null;

create table app.board_backgrounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references app.board_sessions (id) on delete cascade,
  path text not null unique check (char_length(path) <= 250),
  status text not null check (status in ('pending', 'current', 'delete_pending')),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 1048576),
  width integer not null check (width between 1 and 8192),
  height integer not null check (height between 1 and 8192),
  created_at timestamptz not null default now()
);
create index board_backgrounds_session on app.board_backgrounds (session_id, status);
create unique index board_backgrounds_one_current
  on app.board_backgrounds (session_id) where status = 'current';

-- Только минимальные сведения для RLS Realtime; клиент видит лишь свои строки.
create table public.board_realtime_memberships (
  session_id uuid not null references app.board_sessions (id) on delete cascade,
  user_id uuid not null references app.profiles (id) on delete cascade,
  primary key (session_id, user_id)
);
create index board_realtime_memberships_user
  on public.board_realtime_memberships (user_id, session_id);
alter table public.board_realtime_memberships enable row level security;
revoke all on public.board_realtime_memberships from public, anon, service_role;
grant select on public.board_realtime_memberships to authenticated;
create policy board_realtime_memberships_self
  on public.board_realtime_memberships for select to authenticated
  using (user_id = (select auth.uid()));

alter table app.board_sessions enable row level security;
alter table app.board_members enable row level security;
alter table app.board_operations enable row level security;
alter table app.board_backgrounds enable row level security;
revoke all on app.board_sessions, app.board_members, app.board_operations,
  app.board_backgrounds from public, anon, authenticated, service_role;

-- Вступление проверяется сервером. Идентификатор записи ограничивает и
-- публикацию, и подписку конкретным сеансом; чужие темы не проходят RLS.
create policy board_private_read
  on realtime.messages for select to authenticated
  using (exists (
    select 1 from public.board_realtime_memberships m
    where m.session_id::text = realtime.topic()
      and m.user_id = (select auth.uid())
  ));
create policy board_private_send
  on realtime.messages for insert to authenticated
  with check (exists (
    select 1 from public.board_realtime_memberships m
    where m.session_id::text = realtime.topic()
      and m.user_id = (select auth.uid())
  ) and realtime.messages.payload->>'event' in ('preview', 'cursor'));

-- Серверный API выдаёт короткоживущие signed URLs после проверки членства.
-- Обычные клиентские Storage-запросы закрыты; service key остаётся на сервере.
create policy board_backgrounds_deny_direct
  on storage.objects for all to authenticated
  using (bucket_id = 'board-backgrounds' and false)
  with check (bucket_id = 'board-backgrounds' and false);

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
select cron.schedule(
  'board-cleanup',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := s.api_url || '/functions/v1/api/board/cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', s.secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from (
    select
      (select decrypted_secret from vault.decrypted_secrets
        where name = 'events_cron_api_url') as api_url,
      (select decrypted_secret from vault.decrypted_secrets
        where name = 'events_cron_secret') as secret
  ) as s
  where s.api_url is not null and s.secret is not null
  $job$
);
