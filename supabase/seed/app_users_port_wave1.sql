-- Access port, wave 1: the old directory (finance-dashboard/api/_lib/roles.js) into app_users.
-- NOT RUN. Review, then run in the Supabase SQL editor after migration 0006 is applied.
--
-- Included here: only rows with no open decision (docs/ACCESS_PORT_DRYRUN.md).
-- Left out until decided: Shoaib (finance1@), Asher (systems@), Wahid (audit.manager@), Hammad, Sanaullah,
-- Fawad (production@), creative@ alias, Usman (supermanthink@). Add them in a later wave once decided.
-- The owner (Ata, LOGIN_EMAIL) is not a row.
--
-- Upsert on email, so re-running the file is safe. shop_code is blank: none of these is a shop login.
--
-- What changes on the live table (checked read-only, 33 rows):
--   * south.rm@ and central.rm@ are role `retail` today. `retail` opens every shop's retail data, with no territory
--     limit. This file moves them to `regional_manager` with their territory. `regional_manager` keeps the retail
--     screen (per the access sheet). All 15 retail pages are now scoped to the person's shops. Regional managers
--     cannot save the roster: saving rewrites the whole month for every shop, so the roster is read-only for them.
--   * techmaster@ has no row today. The seed adds it.
--   * Everything else here already has the same role; the seed only fills in territory and department.
--   * The 10 shop logins (role `outlet`) and the other people are not in this file and are not touched.

insert into public.app_users (email, full_name, role, shop_code, territory, department, active, updated_by, updated_at)
values
  ('ahs_pk@hotmail.com',       'Hafiz',               'finance',           '', null,      'finance',   true, 'port-wave1', now()),
  ('planning@mendeez.com',     'Sufyan',              'planning',          '', null,      'planning',  true, 'port-wave1', now()),
  ('support@mendeez.com',      'Sameer',              'ecom_ops',          '', null,      'ecom',      true, 'port-wave1', now()),
  ('marketing@mendeez.com',    'Tabish',              'creative',          '', null,      'creative',  true, 'port-wave1', now()),
  ('warehouse@mendeez.com',    'Warehouse Manager',   'warehouse',         '', null,      'warehouse', true, 'port-wave1', now()),
  ('asm@mendeez.com',          'Faraz',               'area_manager',      '', null,      'retail',    true, 'port-wave1', now()),
  ('mshahrukh.sc@gmail.com',   'Shahrukh',            'area_manager',      '', null,      'retail',    true, 'port-wave1', now()),
  ('south.rm@mendeez.com',     'Umair (South RM)',    'regional_manager',  '', 'south',   'retail',    true, 'port-wave1', now()),
  ('central.rm@mendeez.com',   'Sheroz (Central RM)', 'regional_manager',  '', 'central', 'retail',    true, 'port-wave1', now()),
  ('techmaster@mendeez.com',   'Salar',               'techmaster',        '', null,      'all',       true, 'port-wave1', now())
on conflict (email) do update set
  full_name  = excluded.full_name,
  role       = excluded.role,
  shop_code  = excluded.shop_code,
  territory  = excluded.territory,
  department = excluded.department,
  active     = excluded.active,
  updated_by = excluded.updated_by,
  updated_at = excluded.updated_at;

-- Check after running: expect 10 rows here, and the two regional managers have territories south and central.
-- select email, role, territory, department, active from public.app_users order by email;
