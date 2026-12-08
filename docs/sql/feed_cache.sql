-- Saved feeds for the live dashboard (docs/SPEED_PLAN.md, step 3).
-- Run once in the Supabase SQL editor. Safe to run again.

-- ─── Part 1: the table ──────────────────────────────────────────────────────────────────────────────────────────────
-- One row per feed, replaced on every build. `payload` is the feed, serialized and gzipped, as base64.
-- It holds cost and margin figures: row-level security is ON with no policy, so the anon and authenticated roles
-- (the browser) can read nothing. Only the service key, used by the app server, can.

create table if not exists public.app_feed_cache (
  key       text primary key,
  payload   text        not null,
  built_at  timestamptz not null,
  version   text        not null,
  bytes     integer     not null default 0
);

alter table public.app_feed_cache enable row level security;
revoke all on public.app_feed_cache from anon, authenticated;

-- After running part 1: set FEED_STORE=1 where the app runs (and in .env.local), then restart or redeploy.


-- ─── Part 2: the schedule (Supabase Cron) ───────────────────────────────────────────────────────────────────────────
-- Replace the two placeholders below and run this part. The first two lines switch on the scheduler (pg_cron) and
-- outgoing web requests (pg_net); turning on Cron in the dashboard enables only pg_cron.
--   <APP_URL>      the live app's address, e.g. https://dashboard.example.com (no trailing slash)
--   <CRON_SECRET>  the same CRON_SECRET the app has. It is kept in Supabase Vault, not in the job text.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<CRON_SECRET>', 'mendeez_cron_secret')
where not exists (select 1 from vault.secrets where name = 'mendeez_cron_secret');

create or replace function public.mendeez_build_feeds(tier text) returns void
language sql security definer set search_path = '' as $$
  select net.http_get(
    url := '<APP_URL>/api/cron/build-feeds?tier=' || tier,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')
    ),
    timeout_milliseconds := 10000
  );
$$;
revoke all on function public.mendeez_build_feeds(text) from public, anon, authenticated;

-- Times are UTC. Pakistan is UTC+5, so 05:00-18:59 UTC is 10:00-23:59 PKT (shop hours).
select cron.schedule('feeds-today',       '*/5 5-18 * * *', $$select public.mendeez_build_feeds('today')$$);
select cron.schedule('feeds-today-night', '0 19-23,0-4 * * *', $$select public.mendeez_build_feeds('today')$$);
select cron.schedule('feeds-stock',       '*/15 5-18 * * *', $$select public.mendeez_build_feeds('stock')$$);
select cron.schedule('feeds-slow',        '7 * * * *',      $$select public.mendeez_build_feeds('slow')$$);

-- Check it is running:   select * from cron.job_run_details order by start_time desc limit 20;
-- Pause everything:      select cron.unschedule(jobname) from cron.job where jobname like 'feeds-%';
