-- Phase 1 (docs/BUILD_PLAN.md): territory and department on the users table, and row-level security on it.
-- APPLIED to the live database. Checked 2026-12-04 by reading the schema: the columns, the constraint and RLS are present.
-- Rule kept for any re-run: this must be in the database before code reads `territory` (lib/access-store.ts COLUMNS).
--
-- territory:  'south' | 'central' for regional sales managers, matching the keys in the targets document
--             (commission_v2.regional.territories). Null for everyone else.
-- department: the old directory's department ('retail', 'ecom', 'all', ...). Informational; access is decided by role.

alter table public.app_users add column if not exists territory  text;
alter table public.app_users add column if not exists department text;

alter table public.app_users drop constraint if exists app_users_territory_check;
alter table public.app_users add constraint app_users_territory_check
  check (territory is null or territory in ('south', 'central'));

-- Row-level security: the app reads and writes this table with the service key on the server, which bypasses RLS.
-- With RLS on and no policy, the publishable (anon) key can read nothing.
alter table public.app_users enable row level security;
