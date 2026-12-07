-- Увеличение предела ника до 15 символов без изменения существующих профилей.
alter table app.profiles
  drop constraint profiles_game_nickname_check;

alter table app.profiles
  add constraint profiles_game_nickname_check
  check (char_length(game_nickname) between 1 and 15);
