-- Shop cash records and the warehouse trip log. Run once in the Supabase SQL editor, before the two import steps.
-- Each row keeps the whole record in `doc`, the same shape the app used when these were JSON files.

-- Shop cash: deposits, petty top-ups, expenses, card settlements, drawer counts, and voids.
create table if not exists public.app_shop_cash_entries (
  id         text primary key,          -- '017-00001' (last three digits of the shop code, then a counter)
  store      text not null,             -- shop code, e.g. '00100010017'
  type       text not null,             -- deposit | petty_topup | expense | card_settlement | count | void | reward_review
  entry_date text not null default '',  -- the day the entry is for, 'YYYY-MM-DD'
  doc        jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists app_shop_cash_store_idx on public.app_shop_cash_entries (store, entry_date);

-- Warehouse trip log (manual trips). `doc.deleted` marks a trip as removed; rows are never deleted.
create table if not exists public.app_transport_trips (
  id         integer primary key,
  doc        jsonb not null,
  created_at timestamptz not null default now()
);

-- As with the other app_* tables, only the server reads and writes these, with the service key.
