# 1 January targets: what to check, and how to run it by hand

At 00:10 Pakistan time on 1 January a job marks January's targets as active and closes the month before. At 00:20 a
second, separate check sends an alert to the CEO's phone if that did not happen.

The queries named here are in `scripts/sql/promote-month-check.sql`. They only read. Run them in the Supabase SQL editor,
one at a time.

## Before 31 December

1. Run query 3. Every shop and Online should say **approved**.
   - **set**: numbers are saved, but Ata has not approved them. January will not go live: shops see "target pending" and commission waits.
   - **missing**: no usable number. If the whole month is missing, January will not go live and the dashboard stays on
     the last active month.
   - To approve waiting numbers (Ata only): CEO > Sales targets (`/ceo/targets`). To type missing numbers: `/retail/targets`.
2. Run query 1. There should be exactly one `promote-month` job: schedule `10 19 * * *`, timezone GMT, active.
3. Send a test alert to the phone. This changes nothing on the dashboard:

   ```sql
   select net.http_get(
     url := 'https://mendeez-dashboard-delta.vercel.app/api/cron/feed-health?test=1',
     headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')),
     timeout_milliseconds := 60000
   );
   ```

   No alert within a minute means `NTFY_TOPIC` is missing or wrong in Vercel. Fix that first: without it every alert is silent.

## At 00:15 on 1 January

1. Look at the phone. **"2027-01 targets are live (new dashboard)"** means it worked. The old dashboard may send its own
   message, without "(new dashboard)"; that one says nothing about this job.
2. Run query 4. `2027-01` should be **active** and `2026-12` **closed**. If so, you are done.
3. If not, run query 2 to see what the app answered:

| What you see | What it means | What to do |
|---|---|---|
| 200, `"action":"activated"` | It worked | Nothing |
| 200, `already active` | It had already been done | Nothing |
| 200, `not approved` or `no targets for 2027-01` | January has no usable numbers | Type them on `/retail/targets` or approve them on `/ceo/targets`, then run query 4 again. If January is not active, run the job by hand |
| 401 | The secret in the Supabase vault differs from `CRON_SECRET` in Vercel | Correct the vault, then run by hand |
| 404 | The app's address has changed | Correct the address in `scripts/sql/cron-promote-month.sql`, run that file, then run by hand |
| 502 | The app could not read or save the targets | Wait two minutes, then run by hand |
| No row | The job did not run | Run query 1 to see why, then run by hand |

At 00:20 the separate check runs. When something is wrong you can get two alerts, one from the job and one from the
check. That is expected.

## Running it by hand

It is safe to run more than once: when the month is already active it writes nothing and sends nothing.

1. **Wait until after 00:00 Pakistan time on 1 January.** Earlier than that, it works on December.
2. Run query 3 and make sure January is approved.
3. Run this in the Supabase SQL editor. It makes the same call as the schedule:

   ```sql
   do $$
   declare job text;
   begin
     select command into strict job from cron.job where jobname = 'promote-month';
     execute job;
   end $$;
   ```

   "Query returned no rows" means the job is not scheduled: run `scripts/sql/cron-promote-month.sql` first.
4. Wait a minute. Run query 2 for the answer and query 4 for the result.

Do not edit the targets document by hand to mark the month active.

## If it still fails

Shops do not have to wait. Once January is approved, the target and commission pages use it from midnight, even
before the job has run. Send the results of queries 1, 2 and 4 to the tech team. The job tries again every night at 00:10.
