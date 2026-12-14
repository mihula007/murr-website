begin;

select plan(19);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values
  ('00000000-0000-0000-0000-000000000125', 'kh-one@example.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000126', 'kh-two@example.test', now(), 'authenticated', 'authenticated');

insert into app.profiles (id, display_name, game_nickname, class_id, access_role)
values
  ('00000000-0000-0000-0000-000000000125', 'КХ1', 'КХНик', 1, 'member'),
  ('00000000-0000-0000-0000-000000000126', 'КХ2', 'КХНик2', 1, 'officer');

delete from app.kh_queue_entries;

select lives_ok(
  $$insert into app.kh_queue_entries (queue_key, user_id, game_nickname)
    values ('summons', '00000000-0000-0000-0000-000000000125', 'КХНик')$$,
  'активная запись в очереди создаётся'
);

select throws_ok(
  $$insert into app.kh_queue_entries (queue_key, user_id, game_nickname)
    values ('unknown', '00000000-0000-0000-0000-000000000126', 'КХНик2')$$,
  '23514', null, 'неизвестный ключ очереди отклоняется'
);

select throws_ok(
  $$insert into app.kh_queue_entries (queue_key, user_id, game_nickname)
    values ('summons', '00000000-0000-0000-0000-000000000125', 'КХНик')$$,
  '23505', null, 'повторная активная запись в одну очередь отклоняется'
);

select is(
  (select count(*)::int from app.kh_queue_entries where queue_key = 'summons'),
  1,
  'после повторной вставки остаётся ровно одна запись'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'app.kh_queue_entries'::regclass),
  'RLS включён для таблицы очередей'
);

select ok(
  not has_table_privilege('anon', 'app.kh_queue_entries', 'select,insert,update,delete')
    and not has_table_privilege('authenticated', 'app.kh_queue_entries', 'select,insert,update,delete'),
  'Data API роли не имеют прямых прав на очереди'
);

select throws_ok(
  $$insert into app.kh_queue_marks default values$$,
  '23514', null, 'отметка без адресата отклоняется'
);

select throws_ok(
  $$insert into app.kh_queue_marks (user_id, entry_id)
    values (
      '00000000-0000-0000-0000-000000000125',
      (select id from app.kh_queue_entries where user_id = '00000000-0000-0000-0000-000000000125')
    )$$,
  '23514', null, 'отметка с двумя адресатами отклоняется'
);

insert into app.kh_queue_marks (user_id)
values ('00000000-0000-0000-0000-000000000125');

select lives_ok(
  $$insert into app.kh_queue_marks (user_id, queue_key, title)
    values ('00000000-0000-0000-0000-000000000125', 'summons', 'Локальная')$$,
  'у профиля может быть отметка только для одной очереди вместе с общей'
);

select throws_ok(
  $$insert into app.kh_queue_marks (user_id)
    values ('00000000-0000-0000-0000-000000000125')$$,
  '23505', null, 'повторная общая отметка профиля отклоняется'
);

select throws_ok(
  $$insert into app.kh_queue_marks (user_id, queue_key, title)
    values ('00000000-0000-0000-0000-000000000125', 'summons', 'Другая')$$,
  '23505', null, 'повторная отметка в той же очереди отклоняется'
);

select throws_ok(
  $$insert into app.kh_queue_marks (user_id, title)
    values ('00000000-0000-0000-0000-000000000125', '   ')$$,
  '23514', null, 'пустое название отметки отклоняется'
);

select throws_ok(
  $$insert into app.kh_queue_marks (user_id, queue_key, title)
    values ('00000000-0000-0000-0000-000000000125', 'unknown', 'Отметка')$$,
  '23514', null, 'неизвестная область отметки отклоняется'
);

insert into app.kh_queue_entries (queue_key, user_id, game_nickname)
values ('pet', null, 'НикБезАккаунта');

insert into app.kh_queue_marks (entry_id)
select id from app.kh_queue_entries
where user_id is null and game_nickname = 'НикБезАккаунта';

select throws_ok(
  $$insert into app.kh_queue_marks (entry_id)
    select id from app.kh_queue_entries
    where user_id is null and game_nickname = 'НикБезАккаунта'$$,
  '23505', null, 'повторная отметка записи по нику отклоняется'
);

delete from app.kh_queue_entries
where user_id = '00000000-0000-0000-0000-000000000125';

delete from app.kh_queue_entries
where user_id is null and game_nickname = 'НикБезАккаунта';

select is(
  (select count(*)::int from app.kh_queue_marks where entry_id is not null),
  0,
  'отметка записи по нику удаляется вместе с записью'
);

select is(
  (select count(*)::int from app.kh_queue_marks where user_id = '00000000-0000-0000-0000-000000000125'),
  2,
  'общая и очередная отметки профиля сохраняются без активной очереди'
);

select ok(
  not has_table_privilege('anon', 'app.kh_queue_marks', 'select,insert,update,delete')
    and not has_table_privilege('authenticated', 'app.kh_queue_marks', 'select,insert,update,delete'),
  'Data API роли не имеют прямых прав на отметки'
);

delete from app.profiles where id = '00000000-0000-0000-0000-000000000125';
select is(
  (select count(*)::int from app.kh_queue_entries where user_id = '00000000-0000-0000-0000-000000000125'),
  0,
  'удаление профиля удаляет его активные записи'
);

select is(
  (select count(*)::int from app.kh_queue_marks where user_id = '00000000-0000-0000-0000-000000000125'),
  0,
  'удаление профиля удаляет его общую отметку'
);

select * from finish();
rollback;
