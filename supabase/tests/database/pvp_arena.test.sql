begin;
create extension if not exists pgtap with schema extensions;

select plan(57);

select has_table('app', 'pvp_tournaments', 'таблица турниров создана');
select has_table('app', 'pvp_mpi_formula_configs', 'конфигурация MPI хранится отдельно');
select has_table('app', 'pvp_registrations', 'таблица регистраций создана');
select has_table('app', 'pvp_teams', 'таблица команд турниров создана');
select has_table('app', 'pvp_team_members', 'таблица состава команд создана');
select has_table('app', 'pvp_team_requests', 'таблица заявок и приглашений создана');
select has_table('app', 'pvp_draft_picks', 'таблица выборов драфта создана');
select has_table('app', 'pvp_matches', 'таблица матчей создана');
select has_table('app', 'pvp_round_scores', 'таблица раундов создана');
select has_table('app', 'pvp_match_lineups', 'таблица составов матчей создана');
select has_table('app', 'pvp_disputes', 'таблица споров создана');
select has_table('app', 'pvp_rewards', 'таблица наград создана');
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_rewards'::regclass
      and conname = 'pvp_rewards_description_length'
      and pg_get_constraintdef(oid) ilike '%length(btrim(description)) <= 500%'
  ),
  'описание награды необязательно и ограничено 500 символами'
);
select has_table('app', 'pvp_audit', 'таблица истории Arena создана');
select has_table('app', 'pvp_team_results', 'итоги команд хранятся отдельными записями');
select has_table('app', 'pvp_player_results', 'личная история участников хранится отдельно');
select has_column('app', 'pvp_tournaments', 'completed_at',
  'дата завершения турнира отдельно индексирует зал славы');
select has_column('app', 'pvp_rewards', 'reward_kind',
  'награда хранит тип предмета, ресурса или валюты');
select has_column('app', 'pvp_rewards', 'distribution',
  'награда хранит распределение между командой и игроками');
select has_column('app', 'pvp_rewards', 'received_at',
  'получение награды подтверждается отдельно от выдачи');
select ok(
  exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'pvp_rewards' and column_name = 'profile_id' and is_nullable = 'YES'),
  'командная награда может существовать без персонального получателя'
);
select ok(
  exists (select 1 from pg_indexes where schemaname = 'app' and indexname = 'pvp_player_results_history_cursor')
  and exists (select 1 from pg_indexes where schemaname = 'app' and indexname = 'pvp_team_results_hall_cursor')
  and exists (select 1 from pg_indexes where schemaname = 'app' and indexname = 'pvp_matches_judge_history_cursor'),
  'история, зал славы и список судьи имеют курсорные индексы'
);
select ok(
  has_table_privilege('service_role', 'app.pvp_team_results', 'select,insert,update,delete')
  and has_table_privilege('service_role', 'app.pvp_player_results', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'app.pvp_team_results', 'select')
  and not has_table_privilege('authenticated', 'app.pvp_player_results', 'select'),
  'итоги доступны только серверной роли'
);
select has_column('app', 'pvp_tournaments', 'require_check_in',
  'подтверждение присутствия настраивается турниром');
select has_column('app', 'pvp_tournaments', 'check_in_opens_at',
  'начало окна check-in хранится у турнира');
select has_column('app', 'pvp_tournaments', 'check_in_closes_at',
  'конец окна check-in хранится у турнира');
select has_column('app', 'pvp_tournaments', 'draft_status',
  'состояние капитанского драфта хранится у турнира');
select has_column('app', 'pvp_tournaments', 'draft_captain_order',
  'очередь капитанов сохраняется для восстановления драфта');
select has_column('app', 'pvp_tournaments', 'draft_turn_no',
  'номер хода сохраняется для защиты от повторного выбора');
select has_column('app', 'pvp_tournaments', 'draft_turn_seconds',
  'настройка длительности хода сохраняется');
select has_column('app', 'pvp_tournaments', 'draft_turn_ends_at',
  'время окончания хода хранится на сервере');
select has_column('app', 'pvp_tournaments', 'draft_auto_pick',
  'автоматический выбор задаётся настройкой турнира');
select has_column('app', 'pvp_tournaments', 'draft_started_at',
  'время запуска драфта сохраняется');
select has_column('app', 'pvp_tournaments', 'draft_paused_at',
  'время паузы драфта сохраняется');
select has_column('app', 'pvp_matches', 'team_a_ready_at',
  'готовность первой команды сохраняется в матче');
select has_column('app', 'pvp_matches', 'team_b_ready_at',
  'готовность второй команды сохраняется в матче');
select has_column('app', 'pvp_matches', 'started_at',
  'время начала матча сохраняется на сервере');
select has_column('app', 'pvp_matches', 'technical_reason',
  'причина технического результата обязательна для хранения');
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_matches'::regclass
      and conname = 'pvp_matches_status_check'
      and pg_get_constraintdef(oid) ilike '%pending_approval%'
  ),
  'результат ожидает утверждения судьи до продвижения команды'
);
select has_column('app', 'pvp_team_requests', 'requested_position',
  'заявка фиксирует участие в основном составе или среди запасных');
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_tournaments'::regclass
      and pg_get_constraintdef(oid) ilike '%require_check_in%check_in_opens_at%check_in_closes_at%'
  ),
  'обязательный check-in требует заданного окна времени'
);

select ok(
  (select bool_and(rowsecurity) from pg_tables
    where schemaname = 'app'
      and tablename like 'pvp_%'),
  'RLS включён на всех таблицах Arena'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join unnest(array['anon', 'authenticated']) as r(role)
    where n.nspname = 'app'
      and c.relname like 'pvp_%'
      and has_table_privilege(r.role, c.oid, 'select,insert,update,delete')
  ),
  'браузерные роли не имеют прямого доступа к Arena'
);

select ok(
  (select bool_and(has_table_privilege('service_role', 'app.' || tablename, 'select,insert,update,delete'))
   from pg_tables where schemaname = 'app' and tablename like 'pvp_%'),
  'Edge Function с ролью service_role имеет доступ к таблицам Arena'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_tournaments'::regclass
      and pg_get_constraintdef(oid) ilike '%3x3%6x6%'
  ),
  'турнир допускает только форматы 3×3 и 6×6'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_registrations'::regclass
      and conname = 'pvp_registrations_tournament_id_profile_id_key'
  ),
  'на одного игрока приходится одна регистрация в турнире'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_team_members'::regclass
      and conname = 'pvp_team_members_tournament_id_profile_id_key'
  ),
  'игрок состоит максимум в одной команде турнира'
);
select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'app'
      and indexname = 'pvp_one_captain_per_team'
      and indexdef ilike '%unique%'
      and indexdef ilike '%captain%'
  ),
  'у одной команды не может быть двух капитанов'
);

select has_trigger('app', 'pvp_team_members', 'pvp_team_members_cap',
  'состав команды ограничен 50 игроками включая запасных');
select has_trigger('app', 'pvp_team_requests', 'pvp_team_requests_cap',
  'заявки и приглашения одной команды ограничены 50 записями');
select has_trigger('app', 'pvp_disputes', 'pvp_disputes_cap',
  'споры турнира ограничены 50 записями');
select has_trigger('app', 'pvp_audit', 'pvp_audit_no_update',
  'историю Arena нельзя редактировать или удалять');
select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'app'
      and table_name = 'pvp_audit'
      and column_name = 'tournament_id'
      and is_nullable = 'YES'
  ),
  'ссылка в журнале становится необязательной после удаления турнира'
);
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_audit'::regclass
      and conname = 'pvp_audit_tournament_id_fkey'
      and contype = 'f'
      and confdeltype = 'n'
  ),
  'удаление турнира отвязывает строки журнала вместо их удаления'
);
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.pvp_round_scores'::regclass
      and conname = 'pvp_round_scores_winner_team_id_fkey'
      and contype = 'f'
      and confdeltype = 'c'
  ),
  'результаты раундов удаляются вместе с командами удалённого турнира'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.officer_permissions'::regclass
      and conname = 'officer_permissions_permission_code_check'
      and pg_get_constraintdef(oid) ilike '%pvp.manage%'
  ),
  'право pvp.manage разрешено в каталоге офицеров'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'app.user_notifications'::regclass
      and conname = 'user_notifications_kind_check'
      and pg_get_constraintdef(oid) ilike '%pvp_team_invitation%'
      and pg_get_constraintdef(oid) ilike '%pvp_reward%'
  ),
  'колокольчик принимает уведомления PvP Arena'
);

select * from finish();
rollback;
