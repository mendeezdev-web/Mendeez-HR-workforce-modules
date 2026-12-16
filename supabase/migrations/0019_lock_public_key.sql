-- Locks every table of the dashboard to the server. Run once in the Supabase SQL editor; safe to run again.
--
-- How the dashboard reaches the database: only the server does, with the service key (service_role). The public
-- (publishable) key is used for one thing, sending and checking the sign-in code, which goes through Supabase Auth and
-- touches no table. So the roles behind the public key (anon, authenticated) need no rights on any table, sequence or
-- function here.
--
-- State on 2026-12-17 (checked from outside with both keys): 87 tables in the public schema; the public key could not
-- read a row from any table that had rows. 44 tables were empty, so that test could not tell for them, and for 59 tables
-- no "enable row level security" statement existed in git. This file makes the rule explicit for all of them and for
-- tables created later.
--
-- What it does:
--   1. turns row level security on for every table in the public schema (already-on tables are unchanged; existing
--      policies are kept; the service key is not affected by row level security);
--   2. takes away every right of anon and authenticated on those tables, on the sequences and on the functions;
--   3. makes that the default for tables, sequences and functions created from now on.
-- Nothing is deleted and no data is changed.

do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
    execute format('revoke all on table %I.%I from anon, authenticated', t.schemaname, t.tablename);
  end loop;
end $$;

revoke all on all sequences in schema public from anon, authenticated;

-- Functions: only the server calls them (user_active_time, mendeez_build_feeds, to_pkt on 2026-12-17).
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- New objects made by the SQL editor (role postgres) start locked too.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
