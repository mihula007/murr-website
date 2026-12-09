alter table app.pvp_audit
  alter column tournament_id drop not null;

alter table app.pvp_audit
  drop constraint pvp_audit_tournament_id_fkey,
  add constraint pvp_audit_tournament_id_fkey
    foreign key (tournament_id)
    references app.pvp_tournaments(id)
    on delete set null;

create or replace function app.pvp_reject_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and old.tournament_id is not null
    and new.tournament_id is null
    and (to_jsonb(new) - 'tournament_id') = (to_jsonb(old) - 'tournament_id')
  then
    return new;
  end if;
  raise exception 'pvp audit is append-only' using errcode = '42501';
end;
$$;
