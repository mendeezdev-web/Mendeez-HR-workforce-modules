-- The 1 January target promotion: what is scheduled, what it answered, and where January stands.
-- READ-ONLY: only selects. Supabase SQL editor; run one query at a time (select it, then Run).
-- Runbook: docs/promote-month-runbook.md

-- 1. Every job in the Supabase scheduler with its last result.
--    "succeeded" only means the web call was sent. What the app answered is in query 2.
--    Any key typed into a job's text is hidden, so the result is safe to paste.
select
  j.jobid,
  j.jobname,
  j.schedule,
  coalesce(current_setting('cron.timezone', true), 'GMT') as schedule_timezone,
  j.active,
  regexp_replace(j.command, 'Bearer\s+[A-Za-z0-9._~+/=-]+', 'Bearer [hidden]', 'gi') as command,
  r.status as last_status,
  r.start_time at time zone 'Asia/Karachi' as last_run_pakistan,
  left(r.return_message, 200) as last_message
from cron.job j
left join lateral (
  select d.status, d.start_time, d.return_message
  from cron.job_run_details d
  where d.jobid = j.jobid
  order by d.runid desc
  limit 1
) r on true
order by j.jobid;

-- 2. What the app answered to the promotion in the last few hours (Supabase keeps replies for about 6 hours).
--    Good: 200 with "action":"activated", or "already active" for a second run.
select
  created at time zone 'Asia/Karachi' as pakistan_time,
  status_code,
  timed_out,
  error_msg,
  left(content, 300) as reply
from net._http_response
where created at time zone 'Asia/Karachi' >= date_trunc('day', now() at time zone 'Asia/Karachi')
  and (content ilike '%"action"%' or status_code is null or status_code >= 400)
order by created desc
limit 20;

-- 3. January for each shop and online: approved, set or missing.
--    No rows at all means the targets document itself is missing.
with doc as (
  select value -> 'store_map' as shops, value #> '{months,2027-01}' as mo
  from public.app_config
  where key = 'targets'
),
lines as (
  select
    1 as sort,
    s.value as shop,
    s.key as code,
    (
      select max((t ->> 'target')::numeric)
      from jsonb_array_elements(case when jsonb_typeof(d.mo #> '{retail,stores}') = 'array' then d.mo #> '{retail,stores}' else '[]'::jsonb end) t
      where t ->> 'code' = s.key
    ) as target,
    null::text as own_status,
    d.mo
  from doc d
  cross join lateral jsonb_each_text(d.shops) s
  union all
  select 2, 'Online', 'online', (d.mo #>> '{ecom,target}')::numeric, d.mo #>> '{ecom,status}', d.mo
  from doc d
)
select
  shop,
  code,
  case
    when coalesce(target, 0) <= 0 then 'missing'
    when mo ->> 'approved' = 'true' and own_status is distinct from 'set' then 'approved'
    when mo ->> 'approved' = 'true' or coalesce(mo ->> 'set_by', '') <> '' then 'set'
    else 'missing' -- a number was proposed, but nobody set or approved it, so the app does not use it
  end as january,
  target,
  mo ->> 'status' as month_status, -- "proposed" until the promotion, then "active"
  mo ->> 'approved_by' as approved_by,
  mo ->> 'set_by' as set_by
from lines
order by sort, shop;

-- 4. The status of every month. Exactly one should be "active": December before the promotion, January after it.
select m.key as month, m.value ->> 'status' as status, m.value ->> 'approved' as approved, m.value ->> 'activated_at' as activated_at
from public.app_config c
cross join lateral jsonb_each(c.value -> 'months') m
where c.key = 'targets'
order by m.key desc;
