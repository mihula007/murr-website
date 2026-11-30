alter table app.kh_queue_settings
  add column limited_queue_keys text[] not null default array[
    'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
    'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
    'kh_passes', 'disc', 'pet'
  ]::text[];

alter table app.kh_queue_settings
  add constraint kh_queue_settings_limited_queue_keys_check check (
    cardinality(limited_queue_keys) between 1 and 14
    and limited_queue_keys <@ array[
      'summons', 'kh_hands', 'scale_buyout', 'highest_buyout', 'highest',
      'meteorites', 'uf_passes', 'essence', 'scale', 'dobi_stones', 's_cards',
      'kh_passes', 'disc', 'pet'
    ]::text[]
  ),
  add constraint kh_queue_settings_max_limited_check check (
    max_active_queues <= cardinality(limited_queue_keys)
  );

alter table app.officer_permissions
  drop constraint officer_permissions_permission_code_check;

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
      'publications.manage_own'
    )
  );
