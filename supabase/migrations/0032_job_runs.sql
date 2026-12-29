-- The log of the scheduled jobs (N10, part 2). Run once in the Supabase SQL editor, after 0022. Safe to run twice; it only
-- adds a table and two functions, and it schedules nothing. Until it is run the jobs work as before, but a failed or
-- missing run sends no message.

-- 1. One row per run. A run that never came back stays 'running'; after 15 minutes it counts as failed.
create table if not exists public.app_job_runs (
  id          bigint generated always as identity primary key,
  job         text not null,                    -- the names in JOB_WATCH, lib/constants.ts
  by          text not null default 'other' check (by in ('schedule', 'other')),  -- schedule = Supabase or Vercel called it
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  detail      text not null default ''          -- the error, or the feeds that failed
);
create index if not exists app_job_runs_job on public.app_job_runs (job, started_at desc);
alter table public.app_job_runs enable row level security;
revoke all on public.app_job_runs from anon, authenticated, service_role;
grant select, insert, update, delete on public.app_job_runs to service_role;  -- rows older than 60 days are deleted

-- 2. Where every job stands. Only a job that a schedule has called at least once: the others are not expected to run.
create or replace function public.app_job_state()
returns table (job text, last_at timestamptz, last_good_at timestamptz, recent text[], detail text)
language sql stable set search_path = '' as $$
  with runs as (
    select r.job, r.by, r.started_at, r.id,
      case when r.status = 'running' and r.started_at < now() - interval '15 minutes' then 'failed' else r.status end as status,
      case when r.status = 'running' then 'it started and did not finish' else r.detail end as detail
    from public.app_job_runs r
  )
  select r.job, max(r.started_at), max(r.started_at) filter (where r.status in ('ok', 'partial')),
    coalesce((array_agg(r.status order by r.started_at desc, r.id desc) filter (where r.status <> 'running'))[1:3], '{}'),
    coalesce((array_agg(r.detail order by r.started_at desc, r.id desc) filter (where r.status <> 'running'))[1], '')
  from runs r group by r.job having bool_or(r.by = 'schedule')
$$;
revoke all on function public.app_job_state() from public, anon, authenticated;
grant execute on function public.app_job_state() to service_role;

-- 3. What the schedules of scripts/sql/cron-jobs.sql call: the address from the setting of 0022, the secret from the vault.
create or replace function public.mendeez_call_job(job text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  address text;
begin
  select rtrim(c.value ->> 'url', '/') into address from public.app_config c where c.key = 'dashboard_address';
  if address is null or address !~ '^https://[a-z0-9.-]+$' then
    raise exception 'app_config dashboard_address is missing or is not a plain https address';
  end if;
  if job !~ '^[a-z0-9-]+$' then raise exception 'not a job name: %', job; end if;
  perform net.http_get(
    url := address || '/api/cron/' || job,
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')),
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function public.mendeez_call_job(text) from public, anon, authenticated;
grant execute on function public.mendeez_call_job(text) to service_role;

notify pgrst, 'reload schema';
