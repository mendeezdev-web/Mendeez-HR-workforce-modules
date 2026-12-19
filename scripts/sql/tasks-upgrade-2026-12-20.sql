-- Tasks upgrade (20 Dec 2026): the new Tasks screen takes over from the live dashboard's tasks page, so app_tasks gets the
-- fields live's tasks carry (description, who gave it, notes, answer, completion time) and the three departments live uses
-- that the new list did not have (ceo, treasury, consultant). Safe to run more than once. Run it BEFORE the matching deploy.
-- Existing rows keep working: every new column has a default.

alter table public.app_tasks
  add column if not exists description text not null default '',
  add column if not exists assigned_by text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists response_type text not null default 'none',
  add column if not exists sheet_url text not null default '',
  add column if not exists answer text not null default '',
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by text not null default '',
  add column if not exists created_by text not null default '',
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by text not null default '',
  add column if not exists completed_at timestamptz;

alter table public.app_tasks drop constraint if exists app_tasks_response_type_check;
alter table public.app_tasks add constraint app_tasks_response_type_check
  check (response_type = any (array['none'::text, 'short'::text, 'sheet'::text]));

alter table public.app_tasks drop constraint if exists app_tasks_team_check;
alter table public.app_tasks add constraint app_tasks_team_check
  check (team = any (array['general'::text, 'retail'::text, 'warehouse'::text, 'planning'::text, 'ecom'::text,
                           'finance'::text, 'marketing'::text, 'hr'::text, 'ceo'::text, 'treasury'::text, 'consultant'::text]));
