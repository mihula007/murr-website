alter table app.pvp_matches
  drop constraint if exists pvp_matches_status_check;

alter table app.pvp_matches
  add constraint pvp_matches_status_check
    check (status in (
      'scheduled', 'ready', 'running', 'pending_approval', 'disputed',
      'approved', 'cancelled'
    )),
  add column team_a_ready_at timestamptz,
  add column team_b_ready_at timestamptz,
  add column started_at timestamptz,
  add column technical_reason text
    check (technical_reason is null or length(btrim(technical_reason)) between 5 and 1000);

create index pvp_matches_active_judge
  on app.pvp_matches(judge_id, status, scheduled_at, id)
  where status in ('scheduled', 'ready', 'running', 'pending_approval', 'disputed');

alter table app.pvp_round_scores
  add constraint pvp_round_scores_winner_side_check
    check (
      (result in ('win', 'technical') and winner_team_id is not null)
      or (result in ('draw', 'replay', 'warning') and winner_team_id is null)
    );
