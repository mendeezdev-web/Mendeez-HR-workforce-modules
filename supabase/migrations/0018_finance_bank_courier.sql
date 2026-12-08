-- Finance > Bank and Finance > Courier (port of the old finance-dashboard bank book, bank statements and courier recon).
-- Safe to re-run. Only the server reads and writes these, with the service key (row-level security on, no policy).
--
--   app_bank_accounts / app_bank_lines  already exist in production (made outside the migrations; both empty on
--                                       2026-12-08). Created here if missing, and given the columns the reconciliation
--                                       needs: the running balance (proves no line is missing), the reference, a note.
--   app_bank_book                       finance's own daily bank entries (old data/app/bank/book.json, the "bank book").
--                                       Never edited or deleted: a wrong entry is voided with a reason.
--   app_config key 'bank_opening'       opening balance per bank ({ hbl: { date, amount, source }, hmb: ... }).
--   app_courier_runs                    one row per courier file reconciled (old data/app/courier_recon/run_N.json).
--   app_courier_clears                  finance's written clears of pending courier items (old clears.json).
--
-- Filled from the old app by scripts/import-finance-bank-courier.mjs (run --check first, then --write).

create table if not exists public.app_bank_accounts (
  id         text primary key,
  bank       text not null,
  last4      text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.app_bank_lines (
  account_id text not null,
  id         text not null,
  date       date not null,
  description text not null default '',
  debit      numeric not null default 0,
  credit     numeric not null default 0,
  category   text not null default 'Unclassified',
  primary key (account_id, id)
);

alter table public.app_bank_accounts add column if not exists title text not null default '';
alter table public.app_bank_accounts add column if not exists gl_code text not null default '';
alter table public.app_bank_lines add column if not exists ref text not null default '';
alter table public.app_bank_lines add column if not exists balance numeric;
alter table public.app_bank_lines add column if not exists note text not null default '';
alter table public.app_bank_lines add column if not exists seq integer not null default 0;
alter table public.app_bank_lines add column if not exists file text not null default '';
alter table public.app_bank_lines add column if not exists imported_by text not null default '';
alter table public.app_bank_lines add column if not exists imported_at timestamptz not null default now();
create index if not exists app_bank_lines_date_idx on public.app_bank_lines (account_id, date);

-- the two banks finance reconciles (Asher 2026-10-30: only HBL and HMB); the GL codes are GTech's bank ledgers
insert into public.app_bank_accounts (id, bank, last4, title, gl_code) values
  ('hbl', 'Habib Bank', '', 'Habib Bank - PKR', '01020110020002'),
  ('hmb', 'HMB Philips Chowrangi', '1238', 'HMB Philips Chowrangi 4012-1238', '01020110020005')
on conflict (id) do update set title = excluded.title, gl_code = excluded.gl_code;

create table if not exists public.app_bank_book (
  id         text primary key,               -- 'BB-00001'
  account    text not null,                  -- 'hbl' | 'hmb'
  entry_date date not null,
  doc        jsonb not null,                 -- the whole entry: mode, type, dept, gl_code, gl_name, amount, ref, note, by, at, void...
  created_at timestamptz not null default now()
);
create index if not exists app_bank_book_date_idx on public.app_bank_book (account, entry_date);

create table if not exists public.app_courier_runs (
  id          integer primary key,
  courier     text not null,
  label       text not null default '',
  file_name   text not null default '',
  by_email    text not null default '',
  by_name     text not null default '',
  at          timestamptz not null default now(),
  recheck_of  integer,
  removed     jsonb,                          -- { by, at, reason } when taken off the list (its problems stay pending)
  summary     jsonb not null,                 -- rows, found, matched, red, amber, other, counts, window
  result      jsonb not null,                 -- lines[], gtech_only[], courier_blank[]
  compact     jsonb not null default '[]'::jsonb  -- [[cn, order, cat, date, flag], ...]: what the pending list reads
);

create table if not exists public.app_courier_clears (
  key        text primary key,                -- the CN (normalised) or 'O:' + order no
  doc        jsonb not null,                  -- { by, name, at, reason, problem, amount, awaiting?, approved? }
  updated_at timestamptz not null default now()
);

alter table public.app_bank_accounts enable row level security;
alter table public.app_bank_lines enable row level security;
alter table public.app_bank_book enable row level security;
alter table public.app_courier_runs enable row level security;
alter table public.app_courier_clears enable row level security;
