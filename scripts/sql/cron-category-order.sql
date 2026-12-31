-- The schedule for the daily category order: 07:40 in Pakistan (02:40 UTC).
--
-- DO NOT RUN before the app version with app/api/cron/category-order is live and 0032_job_runs.sql has been run.
-- The job changes nothing until Ata switches it on in Website > Category order, after the job on the laptop is off.
-- Safe to run again: the job keeps its name, so it is replaced and never doubled.

do $do$
begin
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC') then
    raise exception 'The scheduler does not run on UTC, so the time would be wrong. Nothing was changed.';
  end if;
  perform cron.schedule('category-order', '40 2 * * *', $$select public.mendeez_call_job('category-order')$$); -- 07:40
end
$do$;

select jobname, schedule, active from cron.job where jobname = 'category-order';

-- To stop it: select cron.unschedule('category-order'); delete from public.app_job_runs where job = 'category-order';
