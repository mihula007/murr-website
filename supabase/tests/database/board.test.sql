-- DSK-26–27: таблицы досок закрыты, приватное хранилище ограничено.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

select is(
  (select count(*)::int from pg_tables
    where schemaname = 'app'
      and tablename in ('board_sessions', 'board_members', 'board_operations', 'board_backgrounds')),
  4,
  'созданы четыре прикладные таблицы доски'
);

select ok(
  (select bool_and(rowsecurity) from pg_tables
    where schemaname = 'app'
      and tablename in ('board_sessions', 'board_members', 'board_operations', 'board_backgrounds')),
  'RLS включён у всех таблиц доски'
);

select ok(
  not exists (
    select 1
    from unnest(array['app.board_sessions', 'app.board_members',
        'app.board_operations', 'app.board_backgrounds']) as t(name)
      cross join unnest(array['anon', 'authenticated']) as r(role)
      left join pg_class c on c.oid = to_regclass(t.name)
    where c.oid is not null
      and has_table_privilege(r.role, c.oid, 'select,insert,update,delete')
  ),
  'браузерные роли не имеют прямого доступа к данным доски'
);

select ok(
  exists (select 1 from storage.buckets
    where id = 'board-backgrounds' and not public
      and file_size_limit = 1048576),
  'фон доски лежит в приватном Storage bucket с лимитом 1 МБ'
);

select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'realtime'
      and tablename = 'messages'
      and policyname = 'board_private_send'
      and with_check ilike '%payload%'
      and with_check ilike '%preview%'
      and with_check ilike '%cursor%'
  ),
  'браузер может рассылать только временные предпросмотры и курсоры'
);

select ok(
  exists (
    select 1 from pg_proc
    where oid = 'public.can_access_board_realtime()'::regprocedure
      and prosecdef
      and prosrc ilike '%status = ''active''%'
      and prosrc ilike '%access_role%'
  ),
  'приватный канал проверяет действующий сеанс и текущую роль участника'
);

select ok(
  exists (
    select 1 from pg_proc
    where oid = 'public.can_upload_board_background(text)'::regprocedure
      and prosecdef
      and prosrc ilike '%status = ''active''%'
      and prosrc ilike '%status = ''pending''%'
      and prosrc ilike '%owner_id%'
  ),
  'загрузка фона имеет отдельную серверную проверку владельца'
);

select ok(
  exists (
    select 1 from pg_trigger
    where tgname = 'board_access_revoked_after_role_change'
      and tgrelid = 'app.profiles'::regclass
      and not tgisinternal
  ),
  'смена роли уведомляет уже подключённые комнаты доски'
);

select * from finish();
rollback;
