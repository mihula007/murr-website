alter table public.officer_permissions
  drop constraint if exists officer_permissions_permission_code_check;

alter table public.officer_permissions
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
      'publications.manage_own',
      'board.create',
      'pvp.manage'
    )
  );
