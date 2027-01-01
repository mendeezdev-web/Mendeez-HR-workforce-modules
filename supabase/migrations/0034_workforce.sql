-- HR & Workforce. Run once in the Supabase SQL editor BEFORE the push that carries the Workforce pages.
-- Safe to run twice: it only adds columns, widens two lists on app_tasks and makes five new tables.
-- Until it is run: the Workforce pages open and say what is not set up yet; a task cannot be made urgent, cancelled or
-- given to a second person; nothing else in the app changes.

-- 1. Tasks: more than one person on a task, an "urgent" priority, a "cancelled" status.
alter table public.app_tasks add column if not exists assignees jsonb not null default '[]'::jsonb;  -- the other people on it, lower-case emails; owner stays the first
alter table public.app_tasks drop constraint if exists app_tasks_priority_check;
alter table public.app_tasks add constraint app_tasks_priority_check
  check (priority = any (array['low'::text, 'medium'::text, 'high'::text, 'urgent'::text]));
alter table public.app_tasks drop constraint if exists app_tasks_status_check;
alter table public.app_tasks add constraint app_tasks_status_check
  check (status = any (array['todo'::text, 'doing'::text, 'blocked'::text, 'done'::text, 'cancelled'::text]));

-- 2. What happened on a task: comments, links to supporting documents, and every change (its history).
create table if not exists public.app_task_events (
  id      bigint generated always as identity primary key,
  task_id text not null,
  at      timestamptz not null default now(),
  by      text not null default '',
  kind    text not null check (kind in ('comment', 'link', 'change')),
  body    text not null default '',
  meta    jsonb not null default '{}'::jsonb
);
create index if not exists app_task_events_task on public.app_task_events (task_id, id);
alter table public.app_task_events enable row level security;
revoke all on public.app_task_events from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_task_events to service_role;

-- 3. The bell: what kind of alert a row is (task, meeting, payroll, shift, announcement, activity, system).
alter table public.app_alerts add column if not exists kind text not null default 'system';

-- 4. Location during a shift. A row is written only for a person who agreed, only while their own shift runs, and only
--    while the app is open on their phone. Rows older than the number of days on Workforce > Settings are deleted.
create table if not exists public.app_wf_pings (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  day         date not null,                 -- the day the shift began, in Pakistan
  email       text not null check (email = lower(email)),
  employee_id text not null,
  lat         double precision not null,
  lng         double precision not null,
  acc         double precision,
  place       text not null default '',      -- the person's own shop or office
  dist_m      integer,
  inside      boolean not null               -- within that place
);
create index if not exists app_wf_pings_person on public.app_wf_pings (employee_id, day, at);
create index if not exists app_wf_pings_at on public.app_wf_pings (at);
alter table public.app_wf_pings enable row level security;
revoke all on public.app_wf_pings from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_wf_pings to service_role;

-- 5. One row a person a day: the automatic sign-in (the first time the phone was seen at their place in the shift) and
--    where they were seen last. The shift times are kept as they were that day.
create table if not exists public.app_wf_days (
  employee_id text not null,
  day         date not null,
  email       text not null check (email = lower(email)),
  shift_id    text not null default '',
  shift_start text not null default '',      -- HH:MM
  shift_end   text not null default '',
  first_in_at timestamptz,
  last_in_at  timestamptz,
  last_at     timestamptz,
  last_inside boolean,
  pings       integer not null default 0,
  outside     integer not null default 0,
  primary key (employee_id, day)
);
create index if not exists app_wf_days_day on public.app_wf_days (day);
alter table public.app_wf_days enable row level security;
revoke all on public.app_wf_days from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_wf_days to service_role;

-- 6. Meetings. The agenda, people, notes, action items and recordings are in doc.
create table if not exists public.app_wf_meetings (
  id         text primary key,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  cancelled  boolean not null default false,
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists app_wf_meetings_when on public.app_wf_meetings (starts_at);
-- The transcript of a meeting, when its host put one in for Gemini to read. Kept apart from doc so the lists stay light.
alter table public.app_wf_meetings add column if not exists transcript text not null default '';
alter table public.app_wf_meetings enable row level security;
revoke all on public.app_wf_meetings from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_wf_meetings to service_role;

-- 7. Reminders already sent, so the reminder job never sends one twice.
create table if not exists public.app_wf_sent (
  key text primary key,
  at  timestamptz not null default now()
);
alter table public.app_wf_sent enable row level security;
revoke all on public.app_wf_sent from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_wf_sent to service_role;

notify pgrst, 'reload schema';
