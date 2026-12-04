-- Retail roster placements by month (who is at which shop, and who manages it). Run once in the Supabase SQL editor.
-- One row per month. `doc` is { at, shops: { <shop code>: { manager, staff[] } } }, the same shape as the old JSON file.
-- The commission calculator and the outlet reports both read these rows.

create table if not exists public.app_roster_months (
  month      text primary key,           -- 'YYYY-MM'
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);

-- Server-only access with the service key, as with the other app_* tables.
