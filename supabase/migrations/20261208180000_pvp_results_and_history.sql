alter table app.pvp_tournaments
  add column completed_at timestamptz;

alter table app.pvp_rewards
  alter column profile_id drop not null,
  add column reward_kind text not null default 'currency'
    check (reward_kind in ('currency', 'item', 'resource', 'other')),
  add column quantity numeric(16, 2) not null default 1 check (quantity > 0),
  add column distribution text not null default 'per_player'
    check (distribution in ('team', 'per_player')),
  add column received_at timestamptz,
  add column received_by uuid references app.profiles(id) on delete set null;

alter table app.pvp_rewards
  drop constraint if exists pvp_rewards_tournament_id_profile_id_place_key;
create unique index pvp_rewards_player_unique
  on app.pvp_rewards(tournament_id, profile_id, place, reward_kind, description)
  where profile_id is not null;
create unique index pvp_rewards_team_unique
  on app.pvp_rewards(tournament_id, team_id, place, reward_kind, description)
  where profile_id is null;

create table app.pvp_team_results (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid not null,
  place smallint not null check (place > 0),
  played smallint not null default 0 check (played >= 0),
  wins smallint not null default 0 check (wins >= 0),
  losses smallint not null default 0 check (losses >= 0),
  rounds_won smallint not null default 0 check (rounds_won >= 0),
  rounds_lost smallint not null default 0 check (rounds_lost >= 0),
  points smallint not null default 0 check (points >= 0),
  created_at timestamptz not null default now(),
  foreign key (tournament_id, team_id)
    references app.pvp_teams(tournament_id, id) on delete cascade,
  unique (tournament_id, team_id),
  unique (tournament_id, place)
);

create table app.pvp_player_results (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references app.pvp_tournaments(id) on delete cascade,
  team_id uuid not null,
  profile_id uuid not null references app.profiles(id) on delete restrict,
  place smallint not null check (place > 0),
  created_at timestamptz not null default now(),
  foreign key (tournament_id, team_id)
    references app.pvp_teams(tournament_id, id) on delete cascade,
  unique (tournament_id, profile_id)
);

create index pvp_player_results_history_cursor
  on app.pvp_player_results(profile_id, created_at desc, id desc);
create index pvp_player_results_hall_cursor
  on app.pvp_player_results(place, created_at desc, id desc);
create index pvp_team_results_hall_cursor
  on app.pvp_team_results(place, created_at desc, id desc);
create index pvp_rewards_status_cursor
  on app.pvp_rewards(tournament_id, awarded_at, id);
create index pvp_matches_judge_history_cursor
  on app.pvp_matches(judge_id, created_at desc, id desc);

alter table app.pvp_team_results enable row level security;
alter table app.pvp_player_results enable row level security;
revoke all on app.pvp_team_results, app.pvp_player_results
  from public, anon, authenticated;
grant all on app.pvp_team_results, app.pvp_player_results to service_role;
grant usage, select on all sequences in schema app to service_role;
