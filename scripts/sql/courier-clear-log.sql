-- The record of every hand decision on the courier pending list (lib/live/courier-recon.ts). Run once in the Supabase
-- SQL editor. supabase/migrations/0023_finance_guards.sql makes the same table and the function that writes it, so this file is
-- not needed once 0023 has been run. Without the record nobody can clear an item by hand.
--
-- act: clear (someone cleared an item by hand), approve, reject (sent back to pending), reopen.
-- Append-only: the app never updates or deletes these rows.
create table if not exists public.app_courier_clear_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  act text not null check (act in ('clear', 'approve', 'reject', 'reopen')),
  key text not null,
  by text not null,
  note text not null default '',
  awaiting boolean not null default false,
  was jsonb
);
create index if not exists app_courier_clear_log_key on public.app_courier_clear_log (key, id);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.app_courier_clear_log enable row level security;
