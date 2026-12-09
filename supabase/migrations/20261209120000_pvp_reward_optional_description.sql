alter table app.pvp_rewards
  drop constraint if exists pvp_rewards_description_check;

alter table app.pvp_rewards
  add constraint pvp_rewards_description_length
    check (length(btrim(description)) <= 500);
