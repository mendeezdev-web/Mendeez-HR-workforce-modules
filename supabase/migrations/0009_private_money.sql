-- Wave 2 (docs/BUILD_PLAN.md): pay, cost, margin, rent and treasury data. Schema `private`.
-- APPLIED to the live database (found in place 2026-12-04; the header said it was not). The six tables hold 0 rows.
-- SUPERSEDED by 0013_public_money.sql (2026-12-04): the tables moved to public as app_* and schema private was dropped.
-- Approval for pay data: GIVEN 2026-12-04 by the team lead, who said so in the migration work ("im the lead now").
-- Approval covers the schema and these tables only. The importers and the way the server reads `private` are not built yet.
-- Still open before any import: how `private` is read (direct Postgres connection, or exposing the schema in Supabase settings).
--
-- Schema `private` is not exposed through the REST API (only `public` is). The server reads and writes these tables
-- with a direct Postgres connection or after adding `private` to the exposed schemas in Supabase settings. That
-- choice is open: decide before the importers are written.
--
-- Shape: as in 0008 (typed id and version, the document in `doc`, audit and version triggers, RLS on).

-- Petty cash book (old data/app/petty_cash.json)
create table if not exists private.petty_cash (
  id          text primary key,
  entry_date  date,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Regional manager pay (old data/app/rm_pay.json)
create table if not exists private.rm_pay (
  id          text primary key,
  person      text not null default '',
  month       text not null default '',    -- 'YYYY-MM'
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Treasury (old data/app/treasury.json)
create table if not exists private.treasury (
  id          text primary key,
  period      text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Transport bills (old data/app/transport_bills.json). Rates go in app_config (transport_rates).
create table if not exists private.transport_bills (
  id          text primary key,
  bill_date   date,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Gift card (GiftKarte) settlements (old data/app/giftkarte_settlements.json)
create table if not exists private.giftkarte_settlements (
  id          text primary key,
  period      text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Cost overrides (old data/cost_overrides.json)
create table if not exists private.cost_overrides (
  id          text primary key,
  sku         text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

alter table private.petty_cash           enable row level security;
alter table private.rm_pay               enable row level security;
alter table private.treasury             enable row level security;
alter table private.transport_bills      enable row level security;
alter table private.giftkarte_settlements enable row level security;
alter table private.cost_overrides       enable row level security;

-- Only the server (service_role) may touch this schema. anon and authenticated get nothing, even if `private` is
-- added to the exposed schemas. Without these grants, PostgREST refuses the schema even with the service key.
revoke all on schema private from anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on all tables in schema private to service_role;
alter default privileges in schema private grant select, insert, update, delete on tables to service_role;

do $$
declare t text;
begin
  foreach t in array array[
    'petty_cash', 'rm_pay', 'treasury', 'transport_bills', 'giftkarte_settlements', 'cost_overrides'
  ] loop
    execute format('drop trigger if exists %I_bump on private.%I', t, t);
    execute format('create trigger %I_bump before update on private.%I for each row execute function public.bump_version()', t, t);
    execute format('drop trigger if exists %I_audit on private.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on private.%I for each row execute function audit.log_change()', t, t);
  end loop;
end $$;
