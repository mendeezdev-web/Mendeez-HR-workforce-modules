-- Staff check-in and check-out (My profile > Attendance, HR > Check-ins). lib/services/staff-attendance.ts.
-- Run once in the Supabase SQL editor. Until it exists, staff can sign in and see their pay and leave, but the
-- Attendance tab says check-in is not switched on yet.
--
-- One row per check-in or check-out. It is written only after the phone's fingerprint or Face ID was verified on the
-- server and the phone's GPS was inside the shop or office. place is the shop code or the office pin id.

create table if not exists public.staff_attendance (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  day date not null,
  email text not null,
  employee_id text,
  kind text not null check (kind in ('in', 'out')),
  place text not null,
  place_name text,
  dist_m integer,
  lat double precision,
  lng double precision,
  acc double precision,
  ip text,
  user_agent text
);

create index if not exists staff_attendance_email_day on public.staff_attendance (email, day desc);
create index if not exists staff_attendance_day on public.staff_attendance (day desc);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.staff_attendance enable row level security;
