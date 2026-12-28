-- Notice board on the login page. One row per notice.
-- Written on the Notice board screen (/notices). The login page shows the first few that have not ended, to anyone
-- who opens it, signed in or not: never put private facts in title or body.
-- Safe to re-run.

create table if not exists public.notices (
  id         uuid primary key default gen_random_uuid(),
  title      text        not null check (char_length(title) between 1 and 80),
  body       text        not null check (char_length(body) between 1 and 300),
  pinned     boolean     not null default false,
  ends_on    date,       -- last day it shows (Pakistan time); null = until deleted
  created_by text        not null,
  created_at timestamptz not null default now(),
  updated_by text        not null,
  updated_at timestamptz not null default now()
);

-- Row-level security on with no policy: only the server's service key reads or writes.
alter table public.notices enable row level security;
revoke all on table public.notices from anon, authenticated;
grant select, insert, update, delete on table public.notices to service_role;
