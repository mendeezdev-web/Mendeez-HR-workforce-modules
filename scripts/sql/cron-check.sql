-- The schedule that keeps the dashboard's saved feeds warm (Supabase Cron calling /api/cron/build-feeds).
-- Run in the Supabase SQL editor.
--
-- Why: on 2026-12-17 the app's logs showed the feed builds starting only right after a deploy, not every few minutes.
-- The dashboard's address changed around 2026-12-15 (the old one, mendeez-dashboard.vercel.app, now answers
-- "deployment not found"). If the jobs below still call the old address, nothing warms the feeds between deploys and
-- the first person to open a heavy page waits for GTech.

-- 1. The jobs and the address each one calls. Read-only.
select jobid, jobname, schedule, active, command
from cron.job
order by jobid;

-- 2. The last 20 runs and whether they worked. Read-only.
select jobid, status, left(return_message, 120) as message, start_time
from cron.job_run_details
order by start_time desc
limit 20;

-- 3. ONLY if query 1 shows the old address: point every job at the new one. This changes the jobs.
--    Remove the two dashes at the start of the next three lines, then run them.
-- select cron.alter_job(jobid, command := replace(command, 'mendeez-dashboard.vercel.app', 'mendeez-dashboard-delta.vercel.app'))
-- from cron.job
-- where command like '%mendeez-dashboard.vercel.app%';
