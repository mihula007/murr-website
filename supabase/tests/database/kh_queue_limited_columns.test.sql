begin;

select plan(5);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values (
  '00000000-0000-0000-0000-000000000127',
  'kh-limited-columns@example.test', now(), 'authenticated', 'authenticated'
);

insert into app.profiles (id, display_name, game_nickname, class_id, access_role)
values (
  '00000000-0000-0000-0000-000000000127', 'КХ3', 'КХНик3', 1, 'officer'
);

select is(
  (select cardinality(limited_queue_keys)::int
    from app.kh_queue_settings where id = true),
  14,
  'все 14 очередей изначально учитываются в общем лимите'
);

select throws_ok(
  $$update app.kh_queue_settings
    set limited_queue_keys = array[]::text[] where id = true$$,
  '23514', null, 'нельзя исключить все очереди из лимита'
);

select throws_ok(
  $$update app.kh_queue_settings
    set max_active_queues = 2,
        limited_queue_keys = array['summons']::text[]
    where id = true$$,
  '23514', null, 'лимит не может превышать число выбранных очередей'
);

select throws_ok(
  $$update app.kh_queue_settings
    set limited_queue_keys = array['not-a-queue']::text[]
    where id = true$$,
  '23514', null, 'неизвестную очередь нельзя добавить в настройку'
);

select lives_ok(
  $$insert into app.officer_permissions (officer_id, permission_code)
    values ('00000000-0000-0000-0000-000000000127', 'kh.configure_limit')$$,
  'новое право настройки КХ разрешено в списке прав офицера'
);

select * from finish();
rollback;
