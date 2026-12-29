-- Check-in evidence (N8). Run once in the Supabase SQL editor, after scripts/sql/staff-attendance.sql. Safe to run twice.
-- It only adds two empty columns. Until it is run, checking in works as before and HR > Check-ins says that the warnings
-- are not being kept.
--   device  a random id kept in the phone's browser, so one phone used by two people can be noticed
--   flags   what looked odd: [{"k": "network" | "jump" | "shared", "note": "..."}]
alter table public.staff_attendance add column if not exists device text;
alter table public.staff_attendance add column if not exists flags jsonb not null default '[]'::jsonb;
create index if not exists staff_attendance_device on public.staff_attendance (device, day desc) where device is not null;
