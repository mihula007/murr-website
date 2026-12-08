alter table app.user_notifications
  drop constraint user_notifications_kind_check;

alter table app.user_notifications
  add constraint user_notifications_kind_check check (kind in (
    'application_accepted', 'application_rejected',
    'discussion_mention', 'discussion_reply',
    'group_added', 'group_leader', 'role_changed',
    'messenger_reminder',
    'pvp_team_invitation', 'pvp_registration_open', 'pvp_check_in',
    'pvp_draft_turn', 'pvp_match_update', 'pvp_result_update',
    'pvp_tournament_complete', 'pvp_reward'
  ));
