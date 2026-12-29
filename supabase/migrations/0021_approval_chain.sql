-- Approvals by type: the second step of a purchase order, the pictures given with a request, and the raiser's role.
-- Only adds columns, each with a default, so the running app keeps working before and after. Safe to run twice.
-- Until this is run: a request without a picture, and a one-step approval, work as before. A refund (needs a picture) and
-- a purchase order's first approval say that the setup is not finished.
alter table public.app_approvals add column if not exists raised_by_role text not null default '';
alter table public.app_approvals add column if not exists first_by text not null default '';
alter table public.app_approvals add column if not exists first_at timestamptz;
alter table public.app_approvals add column if not exists evidence jsonb not null default '[]'::jsonb;
alter table public.app_approvals add column if not exists gtech_po text not null default '';
-- One live request per GTech purchase order, so a double tap cannot sign it off twice.
create unique index if not exists app_approvals_gtech_po_once on public.app_approvals (gtech_po) where gtech_po <> '' and status <> 'cancelled';
