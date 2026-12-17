-- Courier payment statements (lib/live/courier-statements.ts). Run once in the Supabase SQL editor. Until it exists the
-- app still works, but no statement can be saved and the pending list has no statement evidence.
--
-- One row per uploaded statement. paid_keys: the parcels the courier PAID cash for (so they were delivered). ret_keys:
-- the parcels on the statement's return sheet (so they came back). The pending list reads only id, paid_keys, ret_keys
-- of statements that are not removed. A removed statement stays on file with who removed it and why.
create table if not exists public.app_courier_statements (
  id bigint primary key,
  courier text not null,
  label text not null default '',
  file_name text not null default '',
  ref text not null default '',
  by_email text not null default '',
  by_name text not null default '',
  at timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb,
  statement jsonb not null default '{}'::jsonb,
  rows jsonb not null default '[]'::jsonb,
  returns jsonb not null default '[]'::jsonb,
  sig bigint,
  removed jsonb,
  paid_keys text[] not null default '{}',
  ret_keys text[] not null default '{}'
);
create index if not exists app_courier_statements_courier on public.app_courier_statements (courier, id);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.app_courier_statements enable row level security;
