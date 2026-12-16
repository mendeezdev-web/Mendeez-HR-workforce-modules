-- Two tables for the E-com Ops desk. Run once in the Supabase SQL editor.
-- Until they exist the app still works: the desk keeps only the latest call result per order (no history), and the
-- PostEx per-parcel reads are kept in server memory only (lost on a restart, not shared between servers).

-- 1. Every call result ever saved for an order (lib/records/ecom-desk.ts). app_ecom_outcomes keeps only the latest.
create table if not exists public.app_ecom_outcome_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  order_ref text not null,
  status text not null,
  at text not null,          -- Pakistan time, "YYYY-MM-DD HH:MM", as app_ecom_outcomes.at
  by text not null
);
create index if not exists app_ecom_outcome_log_order on public.app_ecom_outcome_log (order_ref, id);

-- 2. What PostEx answered for one parcel (lib/live/ecom-postex-desk.ts): kind 'hist' is the step history,
--    kind 'pay' is the payment state. read_at is when it was read, in milliseconds.
create table if not exists public.app_postex_detail (
  cn text not null,
  kind text not null check (kind in ('hist', 'pay')),
  read_at bigint not null,
  st text,
  doc jsonb not null,
  primary key (cn, kind)
);
create index if not exists app_postex_detail_read_at on public.app_postex_detail (read_at);

-- Only the server (service key) reads and writes them. No policies: the public key gets nothing.
alter table public.app_ecom_outcome_log enable row level security;
alter table public.app_postex_detail enable row level security;

-- Optional housekeeping: parcels older than 120 days are never asked for again.
-- delete from public.app_postex_detail where read_at < (extract(epoch from now()) * 1000)::bigint - 120 * 86400000::bigint;
