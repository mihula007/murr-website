-- GRP-30: замок состава группы события.
alter table app.event_groups
  add column is_locked boolean not null default false;
