alter table app.pvp_tournaments
  add column draft_status text not null default 'idle'
    check (draft_status in ('idle', 'active', 'paused', 'completed')),
  add column draft_captain_order jsonb not null default '[]'::jsonb
    check (jsonb_typeof(draft_captain_order) = 'array'),
  add column draft_turn_no integer not null default 0 check (draft_turn_no >= 0),
  add column draft_turn_seconds smallint not null default 60
    check (draft_turn_seconds between 15 and 600),
  add column draft_turn_ends_at timestamptz,
  add column draft_auto_pick boolean not null default false,
  add column draft_started_at timestamptz,
  add column draft_paused_at timestamptz;

create index pvp_active_auto_drafts
  on app.pvp_tournaments(draft_turn_ends_at)
  where draft_status = 'active' and draft_auto_pick;

create or replace function app.pvp_sync_draft_cron()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_id bigint;
begin
  if exists (
    select 1 from app.pvp_tournaments
    where draft_status = 'active'
      and draft_auto_pick
      and draft_turn_ends_at is not null
  ) then
    if not exists (select 1 from cron.job where jobname = 'pvp-draft-auto-pick') then
      perform cron.schedule(
        'pvp-draft-auto-pick',
        '* * * * *',
        $job$
        select net.http_post(
          url := s.api_url || '/functions/v1/api/pvp/draft-auto-pick',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', s.secret
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        )
        from (
          select
            (select decrypted_secret from vault.decrypted_secrets
              where name = 'events_cron_api_url') as api_url,
            (select decrypted_secret from vault.decrypted_secrets
              where name = 'events_cron_secret') as secret
        ) as s
        where s.api_url is not null and s.secret is not null
        $job$
      );
    end if;
  else
    select jobid into job_id from cron.job where jobname = 'pvp-draft-auto-pick';
    if job_id is not null then
      perform cron.unschedule(job_id);
    end if;
  end if;
end;
$$;

revoke all on function app.pvp_sync_draft_cron() from public, anon, authenticated;
grant execute on function app.pvp_sync_draft_cron() to service_role;
