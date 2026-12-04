-- Access decisions, wave 2 (docs/ACCESS_PORT_DRYRUN.md). NOT RUN.
-- The app writes these rows itself through the service key; this file is the same change as plain SQL.
-- Run it in the Supabase SQL editor only after reviewing it.
--
-- Decided here:
--   * Shoaib (finance1@), Asher (systems@), Wahid (audit.manager@): role head_read, the read-across role added
--     to lib/access-roles.ts. Changes their live role from finance / manager / manager.
--
-- Already matching, no change needed (checked read-only):
--   * Usman (supermanthink@): ecom_creative. Fawad (production@): production. Tabish, both mailboxes
--     (marketing@, creative@): creative.
--
-- Still open, NOT in this file:
--   * Hammad (hammad.ilyas@outlook.com) and Sanaullah (sanaullah.abd@gmail.com). Both were full admin in the old
--     system. Decide the role before adding them: techmaster (includes the access screen and the CEO room), or a
--     new admin role without the CEO room.

update public.app_users
set role       = 'head_read',
    updated_by = 'access-decision-2026-12-04',
    updated_at = now()
where email in (
  'finance1@mendeez.com',
  'systems@mendeez.com',
  'audit.manager@siddiqsons.com.pk'
);

-- Check after running:
-- select email, role from public.app_users where role = 'head_read' order by email;
