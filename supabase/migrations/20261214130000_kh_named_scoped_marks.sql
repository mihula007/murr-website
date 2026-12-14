alter table app.kh_queue_marks
  add column title text not null default 'Отметка',
  add column queue_key text,
  add constraint kh_queue_marks_title_check
    check (char_length(btrim(title)) between 1 and 80),
  add constraint kh_queue_marks_queue_key_check
    check (
      queue_key is null or queue_key in (
        'summons', 'kh_hands', 'scale_buyout', 'highest_buyout',
        'highest', 'meteorites', 'uf_passes', 'essence', 'scale',
        'dobi_stones', 's_cards', 'kh_passes', 'disc', 'pet'
      )
    ),
  add constraint kh_queue_marks_entry_scope_check
    check (entry_id is null or queue_key is null);

drop index app.kh_queue_marks_user_uidx;

create unique index kh_queue_marks_user_all_uidx
  on app.kh_queue_marks (user_id)
  where user_id is not null and queue_key is null;

create unique index kh_queue_marks_user_queue_uidx
  on app.kh_queue_marks (user_id, queue_key)
  where user_id is not null and queue_key is not null;
