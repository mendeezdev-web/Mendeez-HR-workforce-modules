-- HR payroll snapshot (old hr/index.html, the "HR Command Centre": the Apr-26 payroll cycle and 12 months of trend,
-- built from Navaid's payroll Excel and embedded in that page). NOT APPLIED. Pay data: apply only with the lead's or
-- Ata's go-ahead, as for 0009/0013. Run in the Supabase SQL editor, then scripts/import-hr.mjs. Safe to re-run.
--
-- One row per payroll cycle ('2026-04'). `doc` is the old page's data object WITHOUT bank name, bank account and
-- account title (the importer drops them; CNIC was never in it). The server reads it with the service key on /hr only,
-- and the page shows per-person pay to the HR role, the owner and the tech master only (lib/live/hr.ts).

create table if not exists public.app_hr_payroll (
  period      text primary key,                 -- 'YYYY-MM', the payroll cycle
  doc         jsonb not null,
  source      text not null default '',         -- where it came from, e.g. 'finance-dashboard hr/index.html (generated 2026-05-29 11:49)'
  imported_at timestamptz not null default now(),
  imported_by text
);

-- Same rule as the other app_ money tables: the browser never reads this table; only the server, with the service key.
alter table public.app_hr_payroll enable row level security;
