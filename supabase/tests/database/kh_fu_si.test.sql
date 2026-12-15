begin;
select plan(5);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('00000000-0000-0000-0000-000000000128', 'kh-fu-si@example.test', now(), 'authenticated', 'authenticated');
insert into app.profiles (id, display_name, game_nickname, class_id, access_role)
values ('00000000-0000-0000-0000-000000000128', 'Фу Си', 'ФуСиТест', 1, 'member');

select lives_ok(
  $$insert into app.kh_queue_entries (queue_key, game_nickname)
    values ('fu_si', 'ФуСиТест')$$,
  'новая награда принимает запись по нику'
);
select lives_ok(
  $$insert into app.kh_reward_history (queue_key, game_nickname)
    values ('fu_si', 'ФуСиТест')$$,
  'история принимает новую награду'
);
select lives_ok(
  $$insert into app.kh_queue_rejoin_waitlist (queue_key, user_id, game_nickname)
    values ('fu_si', '00000000-0000-0000-0000-000000000128', 'ФуСиТест')$$,
  'повтор новой награды допустим'
);
select lives_ok(
  $$update app.kh_queue_settings
    set limited_queue_keys = array(select distinct unnest(limited_queue_keys || array['fu_si'])),
        max_active_queues = 15 where id = true$$,
  'новая награда учитывается в лимите'
);
select throws_ok(
  $$update app.kh_queue_settings set max_active_queues = 16 where id = true$$,
  '23514', null, 'лимит выше числа наград запрещён'
);
select * from finish();
rollback;
