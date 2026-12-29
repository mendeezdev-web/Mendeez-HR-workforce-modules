-- Every schedule in Supabase Cron that may run beside the old dashboard. Supabase counts in UTC: Pakistan is UTC + 5.
--
-- DO NOT RUN before the app version with app/api/cron/tie-out is live and 0032_job_runs.sql has been run.
-- Safe to run again: a job keeps its name, so it is replaced and never doubled. All of it is applied, or nothing.
-- promote-month has its own file, cron-promote-month.sql. The jobs that would send a message twice while the old
-- dashboard still runs are in cron-jobs-after-switch-off.sql.

do $do$
begin
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC') then
    raise exception 'The scheduler does not run on UTC, so every time would be wrong. Nothing was changed.';
  end if;

  -- As they ran on 2026-12-29                                                                        Pakistan time
  perform cron.schedule('feeds-today',       '*/5 5-18 * * *',    $$select public.mendeez_build_feeds('today')$$); -- every 5 minutes, 10:00 to 23:55
  perform cron.schedule('feeds-today-night', '0 19-23,0-4 * * *', $$select public.mendeez_build_feeds('today')$$); -- every hour, 00:00 to 09:00
  perform cron.schedule('feeds-stock',       '*/15 5-18 * * *',   $$select public.mendeez_build_feeds('stock')$$); -- every 15 minutes, 10:00 to 23:45
  perform cron.schedule('feeds-slow',        '7 * * * *',         $$select public.mendeez_build_feeds('slow')$$);  -- every hour, 7 minutes past

  -- New
  perform cron.schedule('feed-health',       '*/30 * * * *',      $$select public.mendeez_call_job('feed-health')$$); -- every 30 minutes
  perform cron.schedule('projection',        '0 21 * * *',        $$select public.mendeez_call_job('projection')$$);  -- 02:00
  perform cron.schedule('tie-out',           '45 1 * * *',        $$select public.mendeez_call_job('tie-out')$$);     -- 06:45
  perform cron.schedule('tie-out-late',      '30 3 * * *',        $$select public.mendeez_call_job('tie-out')$$);     -- 08:30
end
$do$;

-- What is scheduled now.
select jobname, schedule, active from cron.job order by jobname;

-- To stop one on purpose, so that no message says it is missing:
--   select cron.unschedule('projection'); delete from public.app_job_runs where job = 'projection';
