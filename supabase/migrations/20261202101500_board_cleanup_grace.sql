-- Signed upload tokens remain usable for two hours after issuance. Retain the
-- minimal closing session record until every outstanding token has expired,
-- then let the scheduled cleaner rescan the folder before deleting metadata.
alter table app.board_sessions
  add column cleanup_after timestamptz;

update app.board_sessions
set cleanup_after = now() + interval '2 hours 15 minutes'
where status = 'closing';
