-- The schedule for the Workforce reminders: every 15 minutes. It sends the shift, task and meeting reminders to the
-- bell, and once a day deletes the location rows older than the number of days on Workforce > Settings.
--
-- DO NOT RUN before the app version with app/api/cron/workforce-reminders is live and 0034_workforce.sql has been run.
-- Safe to run again: the job keeps its name, so it is replaced and never doubled.

do $do$
begin
  perform cron.schedule('workforce-reminders', '*/15 * * * *', $$select public.mendeez_call_job('workforce-reminders')$$); -- every 15 minutes
end
$do$;

select jobname, schedule, active from cron.job where jobname = 'workforce-reminders';

-- To stop it: select cron.unschedule('workforce-reminders'); delete from public.app_job_runs where job = 'workforce-reminders';
