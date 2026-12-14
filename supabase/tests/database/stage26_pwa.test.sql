-- PWA-10…23: защищённое хранение push-подписок и очереди.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

select ok(
  (select bool_and(rowsecurity) from pg_tables
    where schemaname = 'app' and tablename in (
      'push_preferences', 'push_subscriptions', 'push_outbox', 'push_deliveries')),
  'RLS включён у всех таблиц push'
);

select ok(
  not exists (
    select 1 from unnest(array['app.push_preferences', 'app.push_subscriptions',
      'app.push_outbox', 'app.push_deliveries']) as t(name),
      unnest(array['anon', 'authenticated']) as r(role)
    where has_table_privilege(r.role, t.name, 'select,insert,update,delete')
  ), 'браузерные роли не имеют прямого доступа к push-данным'
);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('00000000-0000-0000-0000-000000000261', 'push26@example.test', now(), 'authenticated', 'authenticated');
insert into app.profiles (id, display_name, game_nickname, class_id, access_role)
values ('00000000-0000-0000-0000-000000000261', 'Push', 'Push26', 1, 'member');

select is((select count(*)::int from app.push_preferences where user_id = '00000000-0000-0000-0000-000000000261'), 1,
  'настройки push создаются со значениями по умолчанию');

select ok((select not (news or events or votes or personal) from app.push_preferences
  where user_id = '00000000-0000-0000-0000-000000000261'),
  'все категории push по умолчанию выключены');

insert into app.push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-000000000261', 'https://push.example.test/device',
  'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_-abcdefghijklmnopqrstuv',
  'abcdefghijklmnopqrstuv');
select throws_ok($$insert into app.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-000000000261', 'https://push.example.test/device',
    'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_-abcdefghijklmnopqrstuv',
    'abcdefghijklmnopqrstuv')$$,
  '23505', null, 'одна браузерная подписка принадлежит одному аккаунту');

insert into app.push_outbox (category, source_kind, source_id, recipient_id, target_kind, target_id)
values ('news', 'publication', '00000000-0000-0000-0000-000000000262', '00000000-0000-0000-0000-000000000261', 'publication', '00000000-0000-0000-0000-000000000262');
select throws_ok($$insert into app.push_outbox (category, source_kind, source_id, recipient_id, target_kind, target_id)
  values ('news', 'publication', '00000000-0000-0000-0000-000000000262', '00000000-0000-0000-0000-000000000261', 'publication', '00000000-0000-0000-0000-000000000262')$$,
  '23505', null, 'повтор источника и получателя не попадает в очередь дважды');

insert into app.push_deliveries (outbox_id, subscription_id)
select o.id, s.id from app.push_outbox o cross join app.push_subscriptions s;
select throws_ok($$insert into app.push_deliveries (outbox_id, subscription_id)
  select o.id, s.id from app.push_outbox o cross join app.push_subscriptions s$$,
  '23505', null, 'одна очередь не создаёт повторную доставку на устройство');

delete from app.profiles where id = '00000000-0000-0000-0000-000000000261';
select is((select count(*)::int from app.push_subscriptions
  where user_id = '00000000-0000-0000-0000-000000000261'), 0,
  'удаление аккаунта очищает подписки');

select * from finish();
rollback;
