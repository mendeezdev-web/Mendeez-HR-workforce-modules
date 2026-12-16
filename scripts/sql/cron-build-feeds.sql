-- The function the Supabase Cron jobs call to rebuild the dashboard's saved feeds.
-- Run in the Supabase SQL editor.
--
-- Why this file: until 2026-12-17 the function existed only in the database and still called the old address
-- (mendeez-dashboard.vercel.app), which answers 404 "deployment not found". Every scheduled rebuild was lost.
-- This is the same function with the live address. The cron secret stays in the vault; nothing secret is here.
-- If the dashboard's address changes again, change the url below and run this file again.

create or replace function public.mendeez_build_feeds(tier text)
returns void
language sql
security definer
set search_path to ''
as $function$
  select net.http_get(
    url := 'https://mendeez-dashboard-delta.vercel.app/api/cron/build-feeds?tier=' || tier,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'mendeez_cron_secret')
    ),
    timeout_milliseconds := 10000
  );
$function$;

-- Check after the next scheduled run (on the hour, or seven minutes past): the top rows should say 200 or 202, not 404.
-- select status_code, left(content, 100) as reply, created from net._http_response order by created desc limit 10;
