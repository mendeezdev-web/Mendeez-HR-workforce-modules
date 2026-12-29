-- The schedule for the monthly target promotion: Supabase Cron calls /api/cron/promote-month every day at 19:10 UTC,
-- which is 00:10 in Pakistan (19:10 on 31 December is 00:10 on 1 January).
--
-- DO NOT RUN until query 1 of scripts/sql/promote-month-check.sql has been read and shows no job that already does this,
-- and the app version with /api/cron/promote-month-check is live.
--
-- Daily, not only on the 1st, so a missed night is made up the next night. Only the first run of a month writes. The
-- first run after applying this works on the month of that day: if December was never marked active, it does that.
--
-- Safe to run again: the job keeps one name, so a second run replaces it instead of adding another. It stops with a
-- message, and adds nothing, when another job already calls the promotion.
-- The cron secret stays in the vault; nothing secret is here.

do $do$
begin
  if exists (select 1 from cron.job where jobname is distinct from 'promote-month' and command ~* 'promote[-_]month') then
    raise exception 'Another job already calls promote-month. Nothing was added.';
  end if;
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC') then
    raise exception 'The scheduler does not run on UTC, so 19:10 would be the wrong time. Nothing was added.';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'mendeez_cron_secret' and decrypted_secret <> '') then
    raise exception 'The vault has no mendeez_cron_secret. Nothing was added.';
  end if;

  perform cron.schedule('promote-month', '10 19 * * *', $job$
    select net.http_get(
      url := 'https://mendeez-dashboard-delta.vercel.app/api/cron/promote-month',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')
      ),
      timeout_milliseconds := 60000
    );
  $job$);
end
$do$;

-- One row, schedule 10 19 * * *, active true.
select jobid, jobname, schedule, active from cron.job where jobname = 'promote-month';

-- To remove it: select cron.unschedule('promote-month');
