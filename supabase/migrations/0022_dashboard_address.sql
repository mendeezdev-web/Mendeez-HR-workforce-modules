-- One setting for the dashboard's own address, used by the scheduled feed rebuild. Run in the Supabase SQL editor.
-- Safe to run twice: an address already saved is kept.
--
-- Why: the address was written inside the function below. When it changed around 2026-12-15 every scheduled rebuild was
-- lost until somebody edited the function. Now the function reads it from app_config (key dashboard_address).
-- Until this is run the old function keeps working as it is, with the old address.

-- 1. The setting. It starts with the address inside the function the schedule calls today, whatever that is, so running
--    this file changes nothing by itself. The address written here is used only when the function names none.
insert into public.app_config (key, value, updated_by)
select 'dashboard_address', jsonb_build_object('url', coalesce(
    (select substring(p.prosrc from '(https://[a-z0-9.-]+)/api/cron') from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = 'mendeez_build_feeds' limit 1),
    'https://mendeez-dashboard-delta.vercel.app')), 'migration 0022'
on conflict (key) do nothing;

-- 2. The function the Supabase Cron jobs call. The cron secret stays in the vault; nothing secret is here.
create or replace function public.mendeez_build_feeds(tier text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  address text;
begin
  select rtrim(c.value ->> 'url', '/') into address from public.app_config c where c.key = 'dashboard_address';
  -- The call carries the cron secret, so it goes only to a plain https address. A missing or wrong setting fails here,
  -- where cron.job_run_details shows it, instead of calling nowhere.
  if address is null or address !~ '^https://[a-z0-9.-]+$' then
    raise exception 'app_config dashboard_address is missing or is not a plain https address';
  end if;
  perform net.http_get(
    url := address || '/api/cron/build-feeds?tier=' || tier,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')
    ),
    timeout_milliseconds := 10000
  );
end;
$function$;

-- Only the server and the schedule call it (same rights as 0019_lock_public_key.sql gives).
revoke execute on function public.mendeez_build_feeds(text) from public, anon, authenticated;
grant execute on function public.mendeez_build_feeds(text) to service_role;

-- 3. To move the schedule to the new address, run this one line. If Cloudflare Access is already in front of it, first
--    add a Bypass rule there for the path /api/cron, or every rebuild is stopped at the Access page.
-- update public.app_config set value = '{"url": "https://dash.mendeez.com"}'::jsonb, updated_by = 'address change', updated_at = now() where key = 'dashboard_address';

-- 4. Check after the next scheduled run (on the hour, or seven minutes past): the top rows should say 200 or 202.
-- select status_code, left(content, 100) as reply, created from net._http_response order by created desc limit 10;
