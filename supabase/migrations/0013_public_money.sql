-- Moves the six money tables from schema `private` into `public` (names prefixed app_), and drops schema `private`.
-- Decided by the lead on 2026-12-04: nothing is kept private. The server reaches these tables through the service key,
-- the same as every other app_ table. Business rule still applies in code: pay, cost and margin never go to shop sessions.
-- Safe to run once: it stops if any private table has rows, so no data is dropped.

-- 1. Refuse to drop anything that has data.
do $$
declare t text; n bigint;
begin
  foreach t in array array['petty_cash', 'rm_pay', 'treasury', 'transport_bills', 'giftkarte_settlements', 'cost_overrides'] loop
    execute format('select count(*) from private.%I', t) into n;
    if n > 0 then
      raise exception 'private.% has % rows; move them before running 0013', t, n;
    end if;
  end loop;
end $$;

-- 2. The same tables in public, with the same shape, version and audit triggers, and row-level security on.
create table if not exists public.app_petty_cash (
  id          text primary key,
  entry_date  date,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_rm_pay (
  id          text primary key,
  person      text not null default '',
  month       text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_treasury (
  id          text primary key,
  period      text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_transport_bills (
  id          text primary key,
  bill_date   date,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_giftkarte_settlements (
  id          text primary key,
  period      text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_cost_overrides (
  id          text primary key,
  sku         text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

alter table public.app_petty_cash            enable row level security;
alter table public.app_rm_pay                enable row level security;
alter table public.app_treasury              enable row level security;
alter table public.app_transport_bills       enable row level security;
alter table public.app_giftkarte_settlements enable row level security;
alter table public.app_cost_overrides        enable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'app_petty_cash', 'app_rm_pay', 'app_treasury', 'app_transport_bills', 'app_giftkarte_settlements', 'app_cost_overrides'
  ] loop
    execute format('drop trigger if exists %I_bump on public.%I', t, t);
    execute format('create trigger %I_bump before update on public.%I for each row execute function public.bump_version()', t, t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function audit.log_change()', t, t);
  end loop;
end $$;

-- 3. Remove the private schema. The drop fails (and nothing is lost) if anything else is still in it.
drop table if exists private.petty_cash;
drop table if exists private.rm_pay;
drop table if exists private.treasury;
drop table if exists private.transport_bills;
drop table if exists private.giftkarte_settlements;
drop table if exists private.cost_overrides;
drop schema if exists private;
