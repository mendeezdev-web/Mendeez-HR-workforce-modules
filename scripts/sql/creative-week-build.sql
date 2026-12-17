-- Builds a creative week in ONE transaction (lib/live/creative-jobs.ts, buildWeekAtomic). Run once in the Supabase SQL
-- editor. Until it exists the app builds the week as before (several writes, with a clean-up if one fails); with it, a
-- week is either there complete (week row, every job, every link, note, ad and format row) or not there at all, and two
-- people opening the plan at the same moment cannot both build it.
--
-- Returns true when this call built the week, false when the week already has jobs (someone else built it first).
create or replace function public.app_creative_build_week(p_week jsonb, p_jobs jsonb, p_links jsonb, p_notes jsonb, p_ads jsonb, p_formats jsonb)
returns boolean
language plpgsql
security invoker
as $$
declare
  w text := p_week->>'week';
begin
  if w is null or w = '' then
    raise exception 'week is required';
  end if;
  -- one builder per week at a time; the next caller waits here, then sees the finished week
  perform pg_advisory_xact_lock(hashtext('creative_week:' || w));
  if exists (select 1 from public.app_creative_jobs where week = w) then
    return false;
  end if;
  -- a week row left behind by an earlier half-built attempt is taken over
  delete from public.app_creative_weeks where week = w;
  -- explicit columns: a table's own id or default columns are left to the table
  insert into public.app_creative_weeks (week, built_at, built_from)
    select week, built_at, built_from from jsonb_populate_recordset(null::public.app_creative_weeks, jsonb_build_array(p_week));
  insert into public.app_creative_jobs (id, week, source, candidate_id, signal, score, design, description, title, cat, format, channel, message, why, needs_shoot, status, sort_order, due, due_by, item_base, adset_id, adset_name, adset_campaign, ads_at_request_taken, offer_text, dropped, status_by, status_at, shot_at, made_at, posted_at, edited_by, edited_at, added_by, added_at)
    select id, week, source, candidate_id, signal, score, design, description, title, cat, format, channel, message, why, needs_shoot, status, sort_order, due, due_by, item_base, adset_id, adset_name, adset_campaign, ads_at_request_taken, offer_text, dropped, status_by, status_at, shot_at, made_at, posted_at, edited_by, edited_at, added_by, added_at from jsonb_populate_recordset(null::public.app_creative_jobs, p_jobs);
  insert into public.app_creative_job_links (job_id, pos, url)
    select job_id, pos, url from jsonb_populate_recordset(null::public.app_creative_job_links, p_links);
  insert into public.app_creative_job_notes (job_id, pos, "by", "at", note)
    select job_id, pos, "by", "at", note from jsonb_populate_recordset(null::public.app_creative_job_notes, p_notes);
  insert into public.app_creative_job_ads (job_id, pos, ad_id)
    select job_id, pos, ad_id from jsonb_populate_recordset(null::public.app_creative_job_ads, p_ads);
  insert into public.app_creative_job_formats (job_id, pos, format)
    select job_id, pos, format from jsonb_populate_recordset(null::public.app_creative_job_formats, p_formats);
  return true;
end;
$$;

-- Only the server (service key) may call it.
revoke all on function public.app_creative_build_week(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.app_creative_build_week(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to service_role;
