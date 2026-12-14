create table app.kh_queue_marks (
  id bigint generated always as identity primary key,
  user_id uuid references app.profiles (id) on delete cascade,
  entry_id bigint references app.kh_queue_entries (id) on delete cascade,
  constraint kh_queue_marks_one_target_check
    check ((user_id is null) <> (entry_id is null))
);

create unique index kh_queue_marks_user_uidx
  on app.kh_queue_marks (user_id)
  where user_id is not null;

create unique index kh_queue_marks_entry_uidx
  on app.kh_queue_marks (entry_id)
  where entry_id is not null;

create index kh_reward_history_queue_issued_at_id_idx
  on app.kh_reward_history (queue_key, issued_at desc, id desc);

alter table app.kh_queue_marks enable row level security;
revoke all on app.kh_queue_marks from public, anon, authenticated, service_role;
revoke all on sequence app.kh_queue_marks_id_seq
  from public, anon, authenticated, service_role;
