alter table app.officer_permissions
  drop constraint if exists officer_permissions_permission_code_check;

alter table app.officer_permissions
  add constraint officer_permissions_permission_code_check check (
    permission_code in (
      'applications.review',
      'applications.submit_vote',
      'applications.decide_after_vote',
      'applications.decide_direct',
      'broadcasts.send',
      'broadcasts.templates',
      'broadcasts.subscriptions',
      'events.manage',
      'events.view_full_roster',
      'events.templates',
      'events.delete_own',
      'groups.manage',
      'groups.templates',
      'events.correct_closed_groups',
      'events.close',
      'votes.manage',
      'votes.complete_delete',
      'votes.view_ballots',
      'roster.reader_roles',
      'activity.view_export',
      'activity.correct_rating',
      'activity.correct_summary',
      'kh.configure_limit',
      'publications.manage_own',
      'board.create',
      'pvp.manage'
    )
  );

create table app.pvp_tournaments (
  id uuid primary key default gen_random_uuid(),
  format text not null check (format in ('3x3', '6x6')),
  title text not null check (length(btrim(title)) between 1 and 120),
  team_limit smallint not null default 32 check (team_limit between 2 and 100),
  participant_limit smallint not null default 50 check (participant_limit between 6 and 1000),
  reserve_slots smallint not null default 0 check (reserve_slots between 0 and 44),
  state text not null default 'draft' check (state in (
    'draft', 'registration', 'check_in', 'team_formation', 'drafting',
    'scheduled', 'running', 'completed', 'cancelled'
  )),
  starts_at timestamptz not null,
  registration_closes_at timestamptz not null,
  require_check_in boolean not null default false,
  check_in_opens_at timestamptz,
  check_in_closes_at timestamptz,
  settings_version integer not null default 1 check (settings_version > 0),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  mpi_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(mpi_snapshot) = 'object'),
  generation_seed bigint,
  version integer not null default 1 check (version > 0),
  created_by uuid not null references app.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (registration_closes_at <= starts_at),
  check (check_in_opens_at is null or check_in_closes_at is null or check_in_opens_at < check_in_closes_at),
  check (not require_check_in or (check_in_opens_at is not null and check_in_closes_at is not null))
);

create table app.pvp_registrations (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  profile_id uuid not null references app.profiles(id) on delete cascade,
  character_name text not null check (length(btrim(character_name)) between 1 and 15),
  character_class text not null,
  role_preference text,
  consented_at timestamptz not null default now(),
  checked_in_at timestamptz,
  mpi_snapshot jsonb check (mpi_snapshot is null or jsonb_typeof(mpi_snapshot) = 'object'),
  created_at timestamptz not null default now(),
  unique (tournament_id, profile_id)
);

create table app.pvp_teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  status text not null default 'forming' check (status in ('forming', 'ready', 'locked')),
  created_by uuid not null references app.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (tournament_id, name),
  unique (tournament_id, id)
);

create table app.pvp_team_members (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid not null,
  profile_id uuid not null references app.profiles(id) on delete cascade,
  position text not null check (position in ('captain', 'player', 'reserve')),
  ready boolean not null default false,
  joined_at timestamptz not null default now(),
  foreign key (tournament_id, team_id) references app.pvp_teams(tournament_id, id) on delete cascade,
  unique (tournament_id, profile_id)
);
create unique index pvp_one_captain_per_team on app.pvp_team_members(team_id) where position = 'captain';

create table app.pvp_team_requests (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid not null,
  profile_id uuid not null references app.profiles(id) on delete cascade,
  kind text not null check (kind in ('application', 'invitation')),
  requested_position text not null default 'player' check (requested_position in ('player', 'reserve')),
  state text not null default 'pending' check (state in ('pending', 'accepted', 'declined', 'cancelled')),
  created_by uuid not null references app.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (tournament_id, team_id) references app.pvp_teams(tournament_id, id) on delete cascade,
  unique (team_id, profile_id, kind)
);

create table app.pvp_draft_picks (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid not null,
  profile_id uuid not null references app.profiles(id) on delete cascade,
  turn_no integer not null check (turn_no > 0),
  picked_by uuid not null references app.profiles(id) on delete restrict,
  picked_at timestamptz not null default now(),
  foreign key (tournament_id, team_id) references app.pvp_teams(tournament_id, id) on delete cascade,
  unique (tournament_id, turn_no),
  unique (tournament_id, profile_id)
);

create table app.pvp_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  stage text not null,
  round_no integer not null check (round_no > 0),
  match_no integer not null check (match_no > 0),
  team_a_id uuid,
  team_b_id uuid,
  winner_team_id uuid,
  judge_id uuid references app.profiles(id) on delete set null,
  status text not null default 'scheduled' check (status in ('scheduled', 'ready', 'running', 'disputed', 'approved', 'cancelled')),
  best_of integer not null default 1 check (best_of in (1, 3, 5)),
  scheduled_at timestamptz,
  approved_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  foreign key (tournament_id, team_a_id) references app.pvp_teams(tournament_id, id),
  foreign key (tournament_id, team_b_id) references app.pvp_teams(tournament_id, id),
  foreign key (tournament_id, winner_team_id) references app.pvp_teams(tournament_id, id),
  unique (tournament_id, stage, round_no, match_no),
  unique (tournament_id, id),
  check (team_a_id is null or team_b_id is null or team_a_id <> team_b_id)
);

create table app.pvp_round_scores (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references app.pvp_matches(id) on delete cascade,
  round_no integer not null check (round_no > 0),
  winner_team_id uuid references app.pvp_teams(id) on delete set null,
  result text not null check (result in ('win', 'draw', 'replay', 'warning', 'technical')),
  comment text,
  recorded_by uuid not null references app.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (match_id, round_no)
);

create table app.pvp_match_lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references app.pvp_matches(id) on delete cascade,
  team_id uuid not null references app.pvp_teams(id) on delete cascade,
  profile_id uuid not null references app.profiles(id) on delete restrict,
  recorded_at timestamptz not null default now(),
  unique (match_id, team_id, profile_id)
);

create table app.pvp_disputes (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  match_id uuid not null,
  opened_by uuid not null references app.profiles(id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  state text not null default 'open' check (state in ('open', 'resolved', 'rejected')),
  resolution text,
  resolved_by uuid references app.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (tournament_id, match_id)
    references app.pvp_matches(tournament_id, id) on delete cascade
);

create table app.pvp_rewards (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid references app.pvp_teams(id) on delete set null,
  profile_id uuid not null references app.profiles(id) on delete restrict,
  place integer not null check (place > 0),
  description text not null check (length(btrim(description)) between 1 and 500),
  awarded_by uuid references app.profiles(id) on delete set null,
  awarded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tournament_id, profile_id, place)
);

create table app.pvp_audit (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references app.pvp_tournaments(id) on delete restrict,
  actor_id uuid references app.profiles(id) on delete restrict,
  action text not null,
  target_kind text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index pvp_tournaments_archive_cursor on app.pvp_tournaments(format, created_at desc, id desc);
create index pvp_registrations_cursor on app.pvp_registrations(tournament_id, created_at, id);
create index pvp_teams_cursor on app.pvp_teams(tournament_id, created_at, id);
create index pvp_matches_cursor on app.pvp_matches(tournament_id, created_at, id);
create index pvp_matches_judge_cursor on app.pvp_matches(judge_id, scheduled_at, id);
create index pvp_match_lineups_player_cursor on app.pvp_match_lineups(profile_id, match_id);
create index pvp_rewards_hall_cursor on app.pvp_rewards(place, created_at desc, id desc);
create index pvp_audit_timeline_cursor on app.pvp_audit(tournament_id, created_at desc, id desc);

create or replace function app.pvp_enforce_bounded_list()
returns trigger language plpgsql set search_path = '' as $$
declare
  current_count integer;
  cap integer;
begin
  if tg_table_name = 'pvp_team_members' then
    cap := 50;
    perform pg_advisory_xact_lock(hashtextextended(new.team_id::text, 0));
    select count(*) into current_count from app.pvp_team_members where team_id = new.team_id;
  elsif tg_table_name = 'pvp_team_requests' then
    cap := 50;
    perform pg_advisory_xact_lock(hashtextextended(new.team_id::text, 0));
    select count(*) into current_count from app.pvp_team_requests where team_id = new.team_id;
  else
    cap := 50;
    perform pg_advisory_xact_lock(hashtextextended(new.tournament_id::text, 0));
    select count(*) into current_count from app.pvp_disputes where tournament_id = new.tournament_id;
  end if;
  if tg_op = 'UPDATE' then
    current_count := current_count - 1;
  end if;
  if current_count >= cap then
    raise exception 'pvp list limit exceeded' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger pvp_team_members_cap before insert or update on app.pvp_team_members
  for each row execute function app.pvp_enforce_bounded_list();
create trigger pvp_team_requests_cap before insert or update on app.pvp_team_requests
  for each row execute function app.pvp_enforce_bounded_list();
create trigger pvp_disputes_cap before insert or update on app.pvp_disputes
  for each row execute function app.pvp_enforce_bounded_list();

create or replace function app.pvp_reject_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'pvp audit is append-only' using errcode = '42501';
end;
$$;
create trigger pvp_audit_no_update before update or delete on app.pvp_audit
  for each row execute function app.pvp_reject_audit_mutation();

do $$
declare t text;
begin
  foreach t in array array[
    'pvp_tournaments', 'pvp_registrations', 'pvp_teams', 'pvp_team_members',
    'pvp_team_requests', 'pvp_draft_picks', 'pvp_matches', 'pvp_round_scores',
    'pvp_match_lineups', 'pvp_disputes', 'pvp_rewards', 'pvp_audit'
  ] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from anon, authenticated', t);
    execute format('grant all on app.%I to service_role', t);
  end loop;
end;
$$;
grant usage, select on all sequences in schema app to service_role;
