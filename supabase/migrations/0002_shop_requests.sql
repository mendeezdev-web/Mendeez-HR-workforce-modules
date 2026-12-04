-- Shop request book (Admin & IT desk). Run once in the Supabase SQL editor, before scripts/import-shop-requests.mjs.
-- One row per request. `doc` holds the whole request document, the same shape the app used when it was a JSON file.

create table if not exists public.app_shop_requests (
  id          text primary key,            -- 'R-0001'
  store_code  text not null default '',
  status      text not null default 'new',
  doc         jsonb not null,
  updated_at  timestamptz not null default now()
);

create index if not exists app_shop_requests_store_idx on public.app_shop_requests (store_code, status);

-- The app reads and writes with the service key on the server only, so row-level security is left as it is
-- for the other app_* tables. Do not expose this table to the browser with the publishable key.
