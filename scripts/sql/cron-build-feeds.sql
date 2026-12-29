-- Moved to supabase/migrations/0022_dashboard_address.sql: the function the Supabase Cron jobs call to rebuild the
-- dashboard's saved feeds. The address it calls is now a setting (app_config, key dashboard_address) and is no longer
-- written in the function. This file keeps only the two things that are looked up here.

-- The address in use. Read-only.
select value ->> 'url' as address, updated_by, updated_at from public.app_config where key = 'dashboard_address';

-- What the last calls got back. 200 or 202 is right; 404 "deployment not found" means the address is wrong; 302 or 403
-- means something in front of the dashboard (Cloudflare Access) stopped the call. Read-only.
select status_code, left(content, 100) as reply, created from net._http_response order by created desc limit 10;
