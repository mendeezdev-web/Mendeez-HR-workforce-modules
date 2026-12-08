-- Deposit-slip pictures for the shop cash book (My Outlet > Cash), stored in the database (bytea), like the walk photos.
-- One row per picture. The cash entry keeps the picture's id in doc.slip.id. Run after 0003. Safe to re-run.
-- No audit or version triggers on purpose: the audit row would copy every picture's bytes.

create table if not exists public.app_cash_slips (
  id           text primary key,                 -- CS-<shop code>-<epoch ms>
  shop_code    text not null,
  entry_id     text not null default '',         -- the cash entry it belongs to, e.g. 008-00498
  content_type text not null default 'image/jpeg',
  bytes        integer not null,
  sha256       text not null default '',
  data         bytea not null,
  created_at   timestamptz not null default now(),
  created_by   text
);

create index if not exists app_cash_slips_entry_idx on public.app_cash_slips (entry_id);

alter table public.app_cash_slips enable row level security;
