-- Self-audit records (daily stock counts and the round books). Run once in the Supabase SQL editor.
-- The shop-wide rules are the app_config row "self_audit_config", so no table is needed for them.
--   key = '<shop code>'            the shop's round book (rounds, variances, found history)
--   key = '<shop code>_<YYYY-MM>'  the shop's daily counts for that month

create table if not exists public.app_self_audit_docs (
  key        text primary key,
  shop       text not null,
  month      text,                     -- 'YYYY-MM' for daily-count files, null for round books
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists app_self_audit_docs_shop_idx on public.app_self_audit_docs (shop, month);

-- Server-only access with the service key, as with the other app_* tables.
