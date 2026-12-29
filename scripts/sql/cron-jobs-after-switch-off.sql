-- The jobs that send a message to a person. The old dashboard sends the first three as well.
--
-- DO NOT RUN while the old dashboard's Vercel project still runs its jobs, or everybody gets each message twice.
-- Run cron-jobs.sql first. Safe to run again. All of it is applied, or nothing.

do $do$
begin
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC') then
    raise exception 'The scheduler does not run on UTC, so every time would be wrong. Nothing was changed.';
  end if;
  --                                                                                                         Pakistan time
  perform cron.schedule('morning-watch',   '0 3 * * *',  $$select public.mendeez_call_job('morning-watch')$$);   -- 08:00
  perform cron.schedule('projection-15th', '0 4 15 * *', $$select public.mendeez_call_job('projection-15th')$$); -- 09:00 on the 15th
  perform cron.schedule('pwalk-digest',    '0 12 * * *', $$select public.mendeez_call_job('pwalk-digest')$$);    -- 17:00
  perform cron.schedule('product-list',    '0 13 * * *', $$select public.mendeez_call_job('product-list')$$);    -- 18:00, new
end
$do$;

select jobname, schedule, active from cron.job order by jobname;
