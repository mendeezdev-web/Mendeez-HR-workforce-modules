-- Closed pay months (lib/records/commission-history.ts). Run once in the Supabase SQL editor.
--
-- Why: the pay feed follows the active month and is worked out again from GTech every few minutes. A finished month
-- must not move after it is paid: GTech figures change later (a return posted in the next month), the purchase rules
-- change, and the rates change. Closing a month stores its FINAL statement here, once. Finance pays from this row, and
-- the Commission page shows it for that month from then on.
--
-- One row per month, never updated: the app only inserts, and the primary key refuses a second close of the same month.
-- Until the table exists the app works as before and the "Close month" button says the table is missing.
create table if not exists public.app_commission_history (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  closed_at timestamptz not null default now(),
  closed_by text not null,
  -- 'archive' when the month was paid on rates kept for it in the targets setting, 'current' when on today's rates
  rates_from text not null default 'current',
  -- the totals finance pays: ladder, bounty, manager_pay, till_cash, head_office_total, staff, managers
  summary jsonb not null,
  -- the whole statement: every salesperson and manager, as the Commission page shows it
  feed jsonb not null,
  -- bill by bill: every purchase that earned till cash, every line that earned the old-stock bonus
  ledger jsonb not null
);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.app_commission_history enable row level security;
revoke all on public.app_commission_history from anon, authenticated;
