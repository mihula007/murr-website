-- Расширяем список наград без изменения существующих записей.
alter table app.kh_queue_entries
  drop constraint kh_queue_entries_queue_key_check,
  add constraint kh_queue_entries_queue_key_check check (queue_key in (
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet', 'fu_si'
  ));

alter table app.kh_reward_history
  drop constraint kh_reward_history_queue_key_check,
  add constraint kh_reward_history_queue_key_check check (queue_key in (
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet', 'fu_si'
  ));

alter table app.kh_queue_rejoin_waitlist
  drop constraint kh_queue_rejoin_waitlist_queue_key_check,
  add constraint kh_queue_rejoin_waitlist_queue_key_check check (queue_key in (
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet', 'fu_si'
  ));

alter table app.kh_queue_marks
  drop constraint kh_queue_marks_queue_key_check,
  add constraint kh_queue_marks_queue_key_check check (queue_key is null or queue_key in (
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet', 'fu_si'
  ));

alter table app.kh_queue_settings
  drop constraint kh_queue_settings_limited_queue_keys_check,
  drop constraint kh_queue_settings_max_active_queues_check,
  add constraint kh_queue_settings_max_active_queues_check
    check (max_active_queues between 1 and 15),
  add constraint kh_queue_settings_limited_queue_keys_check check (
    cardinality(limited_queue_keys) between 1 and 15
    and limited_queue_keys <@ array[
      'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
      'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
      'kh_passes', 'disc', 'pet', 'fu_si'
    ]::text[]
  );

update app.kh_queue_settings
  set limited_queue_keys = array_append(limited_queue_keys, 'fu_si')
  where not ('fu_si' = any(limited_queue_keys));

alter table app.kh_queue_settings
  alter column limited_queue_keys set default array[
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet', 'fu_si'
  ]::text[];
