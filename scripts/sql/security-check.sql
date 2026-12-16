-- Read-only check of the database lock (supabase/migrations/0019_lock_public_key.sql). Changes nothing.
-- Run each query in the Supabase SQL editor. Every one of them should return NO rows.

-- 1. Tables in the public schema without row level security.
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 1;

-- 2. Rights the public key's roles still hold on tables.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
order by 1, 2, 3;

-- 3. Policies. The dashboard needs none (the server key bypasses row level security), so any row here opens a table
--    to somebody and should be understood or dropped.
select tablename, policyname, roles, cmd, qual
from pg_policies
where schemaname = 'public'
order by 1, 2;

-- 4. Functions the public key's roles may still run.
select p.proname as function_name, r.rolname as role
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join (select oid, rolname from pg_roles where rolname in ('anon', 'authenticated')) r
where n.nspname = 'public' and has_function_privilege(r.oid, p.oid, 'execute')
order by 1, 2;

-- 5. Views in the public schema. A view runs with its owner's rights unless it is marked security_invoker, so a view
--    can show a locked table. (Expected: no rows; the dashboard uses none.)
select c.relname as view_name
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('v', 'm')
order by 1;
