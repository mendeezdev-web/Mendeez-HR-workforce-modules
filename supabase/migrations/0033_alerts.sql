-- The bell and the phone pop-ups. Run once in the Supabase SQL editor. Safe to run twice; it only adds two tables.
-- Until it is run the bell says "not set up yet", and the alerts go to Ata's phone through ntfy as before.

-- 1. The bell: one row per alert and person. Rows older than ACTIVITY_RETENTION_DAYS (90) are deleted.
create table if not exists public.app_alerts (
  id      bigint generated always as identity primary key,
  email   text not null check (email = lower(email)),
  title   text not null,
  body    text not null default '',
  url     text not null default '/' check (url ~ '^/([^/\\]|$)'),  -- a page of this app, never another site
  at      timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists app_alerts_person on public.app_alerts (email, id desc);
create index if not exists app_alerts_at on public.app_alerts (at);
alter table public.app_alerts enable row level security;
revoke all on public.app_alerts from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_alerts to service_role;

-- 2. The phones and browsers that show pop-ups. A device belongs to the person who turned it on last.
create table if not exists public.app_alert_devices (
  endpoint text primary key,                         -- the address the browser's own push service gave
  email    text not null check (email = lower(email)),
  p256dh   text not null,                            -- the browser's keys: only this device can read the message
  auth     text not null,
  sid      text not null default '',                 -- the sign-in it was turned on in; signing out stops it
  label    text not null default '',
  at       timestamptz not null default now()
);
create index if not exists app_alert_devices_person on public.app_alert_devices (email);
alter table public.app_alert_devices enable row level security;
revoke all on public.app_alert_devices from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_alert_devices to service_role;

notify pgrst, 'reload schema';
