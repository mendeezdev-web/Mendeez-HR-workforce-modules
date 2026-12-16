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

-- 3. What the calls got back in the last few hours. Read-only. 404 "deployment not found" = wrong address.
select status_code, timed_out, error_msg, left(content, 100) as reply, created
from net._http_response
order by created desc
limit 20;

-- 4. The fix, if the replies are 404: the address lives inside the function the jobs call, not in the jobs.
--    Run scripts/sql/cron-build-feeds.sql, which recreates that function with the live address.
