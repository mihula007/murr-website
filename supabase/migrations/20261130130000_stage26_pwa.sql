-- PWA-10–23: account preferences, opaque browser subscriptions and event outbox.
create table app.push_preferences (
  user_id uuid primary key references app.profiles (id) on delete cascade,
  news boolean not null default false,
  events boolean not null default false,
  votes boolean not null default false,
  personal boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into app.push_preferences (user_id)
select id from app.profiles
on conflict (user_id) do nothing;

create table app.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null check (length(p256dh) between 40 and 200),
  auth text not null check (length(auth) between 16 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index push_subscriptions_user on app.push_subscriptions (user_id, id);

create table app.push_outbox (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('news', 'events', 'votes', 'personal')),
  source_kind text not null check (length(source_kind) between 1 and 40),
  source_id text not null check (length(source_id) between 1 and 100),
  recipient_id uuid not null references app.profiles (id) on delete cascade,
  target_kind text not null check (length(target_kind) between 1 and 40),
  target_id text not null check (length(target_id) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (category, source_kind, source_id, recipient_id)
);
create index push_outbox_recipient on app.push_outbox (recipient_id, created_at desc, id desc);

create table app.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references app.push_outbox (id) on delete cascade,
  subscription_id uuid not null references app.push_subscriptions (id) on delete cascade,
  attempts smallint not null default 0 check (attempts between 0 and 8),
  next_attempt_at timestamptz not null default now(),
  claim_until timestamptz,
  sent_at timestamptz,
  expired_at timestamptz,
  failed_at timestamptz,
  last_status smallint,
  created_at timestamptz not null default now(),
  unique (outbox_id, subscription_id)
);
create index push_deliveries_due on app.push_deliveries (next_attempt_at, id)
  where sent_at is null and expired_at is null and failed_at is null and attempts < 8;

alter table app.push_preferences enable row level security;
alter table app.push_subscriptions enable row level security;
alter table app.push_outbox enable row level security;
alter table app.push_deliveries enable row level security;
revoke all on app.push_preferences, app.push_subscriptions, app.push_outbox,
  app.push_deliveries from public, anon, authenticated, service_role;

create function app.create_push_preferences_for_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.push_preferences (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function app.create_push_preferences_for_profile() from public, anon, authenticated, service_role;
create trigger profiles_create_push_preferences
  after insert on app.profiles
  for each row execute function app.create_push_preferences_for_profile();
