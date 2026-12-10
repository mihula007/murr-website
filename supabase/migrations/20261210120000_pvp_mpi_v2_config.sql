-- Versioned, fixed MPI weights and class medians. Existing medians are
-- captured once from current internal members when this migration is applied.
create table app.pvp_mpi_formula_configs (
  formula_version text primary key check (formula_version = 'mpi-v2'),
  weights jsonb not null check (jsonb_typeof(weights) = 'object'),
  class_baselines jsonb not null default '{}'::jsonb
    check (jsonb_typeof(class_baselines) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table app.pvp_mpi_formula_configs enable row level security;
grant all on app.pvp_mpi_formula_configs to service_role;

with stat_values as (
  select c.name as character_class, s.stat_key, s.stat_value
  from app.profiles p
  join app.character_classes c on c.id = p.class_id
  cross join lateral (values
    ('pa', p.pa::numeric),
    ('pz', p.pz::numeric),
    ('bu', p.bu::numeric),
    ('bd', p.bd::numeric),
    ('hp', p.hp::numeric)
  ) as s(stat_key, stat_value)
  where p.access_role in ('member', 'officer', 'admin', 'master')
    and s.stat_value is not null
), medians as (
  select character_class, stat_key,
    percentile_cont(0.5) within group (order by stat_value) as baseline
  from stat_values
  group by character_class, stat_key
), class_json as (
  select character_class, jsonb_object_agg(stat_key, baseline) as baseline
  from medians
  group by character_class
)
insert into app.pvp_mpi_formula_configs (
  formula_version, weights, class_baselines
)
select 'mpi-v2',
  '{"pa":0.25,"pz":0.25,"bu":0.10,"bd":0.30,"hp":0.10}'::jsonb,
  coalesce(jsonb_object_agg(character_class, baseline), '{}'::jsonb)
from class_json;
