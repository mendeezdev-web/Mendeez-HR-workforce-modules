-- Two tables for sign-in protection and for the history of settings. Run once in the Supabase SQL editor.
-- Until they exist the app still works: sign-in attempts are counted in each server's memory only, and a change to a
-- settings document keeps only "last saved by" (no history).

-- 1. One row per counted sign-in attempt (lib/services/login-guard.ts). key is "pair:<what>:<login>|<ip>", "id:<what>:<login>"
--    or "ip:<what>:<ip>". Rows older than a day are removed by the app.
create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_key_at on public.login_attempts (key, at desc);
create index if not exists login_attempts_at on public.login_attempts (at);

-- 2. Every save of a settings document from the Config screens (lib/live/config-history.ts): who, when, and the
--    document before and after. Append-only: the app never updates or deletes these rows.
create table if not exists public.app_config_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  key text not null,
  by text not null,
  screen text not null,
  before jsonb,
  after jsonb not null
);
create index if not exists app_config_history_key_at on public.app_config_history (key, at desc);

-- Only the server (service key) reads and writes them. No policies: the public key gets nothing.
alter table public.login_attempts enable row level security;
alter table public.app_config_history enable row level security;
