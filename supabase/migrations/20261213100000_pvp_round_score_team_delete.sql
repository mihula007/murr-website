alter table app.pvp_round_scores
  drop constraint pvp_round_scores_winner_team_id_fkey,
  add constraint pvp_round_scores_winner_team_id_fkey
    foreign key (winner_team_id)
    references app.pvp_teams(id)
    on delete cascade;
