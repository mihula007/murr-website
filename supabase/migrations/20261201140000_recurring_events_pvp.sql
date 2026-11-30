-- Permanent weekly events are PvP and participate in activity accounting.
-- Convert existing issues, including archived ones; keep their snapshots and
-- activity corrections unchanged.
update app.events
set event_type = 'pvp'
where recurring_preset in (
  'mtv_sat_20',
  'sadik_sat_22',
  'tv_sun_20',
  'tv_sun_22'
)
  and event_type <> 'pvp';
