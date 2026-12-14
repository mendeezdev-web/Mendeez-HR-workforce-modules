-- The activity log behind Users > person > Journey and My profile (lib/services/user-activity.ts).
-- Run once in the Supabase SQL editor. Until it exists the app still works: page visits and failed sign-ins are
-- simply not recorded, and the Journey tabs say so.
--
-- kind: page (a screen was opened), leave (the tab was hidden or closed), signin_failed (wrong code or password for a
-- known email), session_ended (ended from Users or My profile; detail says by whom).

create table if not exists public.user_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text not null,
  sid uuid,
  kind text not null,
  path text,
  detail text,
  ip text,
  user_agent text
);

create index if not exists user_events_email_at on public.user_events (email, at desc);
create index if not exists user_events_at on public.user_events (at desc);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.user_events enable row level security;

-- Optional housekeeping: keep 180 days.
-- delete from public.user_events where at < now() - interval '180 days';
