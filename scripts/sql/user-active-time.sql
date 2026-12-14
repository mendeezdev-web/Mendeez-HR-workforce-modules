-- Time in app per person, for the Users list (lib/services/user-activity.ts activeTimeSince).
-- Run once in the Supabase SQL editor, after user-events.sql. Until it exists the "Time in app" column shows "–".
--
-- Time in app = the time on each page until the next page or until the tab was hidden, at most 30 minutes per page
-- (past that the person most likely walked away). The last page of a sign-in counts only up to its next step, so a
-- page left open with no further step adds nothing. The person page counts the same way.

create or replace function public.user_active_time(since timestamptz, cap_ms bigint default 1800000)
returns table (email text, active_ms bigint, pages bigint)
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select
      ue.email,
      ue.kind,
      ue.at,
      lead(ue.at) over (partition by ue.email, coalesce(ue.sid::text, '') order by ue.at, ue.id) as next_at
    from public.user_events ue
    where ue.at >= since and ue.kind in ('page', 'leave')
  )
  select
    e.email,
    coalesce(sum(least(extract(epoch from (e.next_at - e.at)) * 1000, cap_ms)) filter (where e.kind = 'page' and e.next_at is not null), 0)::bigint,
    count(*) filter (where e.kind = 'page')
  from e
  group by e.email;
$$;

-- Only the server (service key) may call it.
revoke execute on function public.user_active_time(timestamptz, bigint) from public, anon, authenticated;
