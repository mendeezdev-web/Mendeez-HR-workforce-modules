-- Login log for the Users tab (/users). One row per sign-in.
-- Written by lib/services/login-log.ts: opened on sign-in, last_seen_at refreshed on page loads, closed on logout.
-- ip and user_agent are personal data: only the Users tab reads them, and only for the owner and tech master.
-- Safe to re-run.

create table if not exists public.login_sessions (
  id           uuid primary key default gen_random_uuid(),
  email        text        not null,
  method       text        not null default 'code',
  signed_in_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  signed_out_at timestamptz,
  ip           text,
  user_agent   text
);

create index if not exists login_sessions_email_time on public.login_sessions (email, signed_in_at desc);
create index if not exists login_sessions_time on public.login_sessions (signed_in_at desc);

-- Row-level security on with no policy: only the server's service key reads or writes.
alter table public.login_sessions enable row level security;
