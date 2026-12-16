-- Phase 2 to 4 tables for features that have no table yet (docs/BUILD_PLAN.md). No pay, cost or margin data here:
-- those are in 0009 (schema private, needs approval).
-- APPLIED to the live database. Checked 2026-12-04 by reading the schema: every table below exists, with RLS on and triggers.
--
-- Shape: one row per record. Typed `id` and `version`, the document in `doc` (same shape the old JSON file had),
-- and the audit and version triggers from 0007. Row-level security is on with no policy, so only the service key
-- (server side) can read or write.
--
-- Not created here, because they already have a table or a config key:
--   ceo_decisions           -> app_ceo_notes
--   aisha_inbox, aisha_outbox -> app_messages
--   roster_overrides        -> app_roster_months
--   self_audit              -> app_self_audit_docs
--   transport_entries       -> app_transport_trips
--   shop_cash_records       -> app_shop_cash_entries
--   shop_requests           -> app_shop_requests
--   bounty_plan, push plan, targets, ecom_targets, buy_policy, segment_targets, red_november_offers,
--   outlet_demands, po_confirmations, campaign_plan, calendar, shop_capacity -> app_config keys

-- Developer requests (old data/app/dev_requests.json; Tech board)
create table if not exists public.app_dev_requests (
  id          text primary key,
  title       text not null,
  status      text not null default 'new',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Photo walks: pins, defects and the digest (old data/app/photo_walk_*.json)
create table if not exists public.app_photo_walk_pins (
  id          text primary key,
  shop_code   text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists app_photo_walk_pins_shop_idx on public.app_photo_walk_pins (shop_code);

create table if not exists public.app_photo_walk_defects (
  id          text primary key,
  shop_code   text not null default '',
  status      text not null default 'open',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists app_photo_walk_defects_shop_idx on public.app_photo_walk_defects (shop_code, status);

create table if not exists public.app_photo_walk_digests (
  id          text primary key,            -- e.g. '2026-12-04'
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Follow-ups, questions and reminders (old followups.json, questions.json, ata_reminders.json)
create table if not exists public.app_followups (
  id          text primary key,
  status      text not null default 'open',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_questions (
  id          text primary key,
  status      text not null default 'open',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_reminders (
  id          text primary key,
  due_at      timestamptz,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Control reviews and the morning brief (old control_reviews.json, morning_brief.json)
create table if not exists public.app_control_reviews (
  id          text primary key,
  period      text not null default '',     -- 'YYYY-MM'
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_morning_briefs (
  brief_date  date primary key,              -- PKT date
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Stock-out memory, SMS sends, store space and recordings (old stockout_memory.json, sms_sends.json,
-- store_space.json, recordings_2026-07.json)
create table if not exists public.app_stockout_memory (
  id          text primary key,
  shop_code   text not null default '',
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_sms_sends (
  id          text primary key,
  sent_at     timestamptz,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_store_space (
  shop_code   text primary key,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.app_recordings (
  id          text primary key,
  period      text not null default '',     -- 'YYYY-MM'
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Row-level security on every table above: on, with no policy. The service key bypasses RLS on the server.
alter table public.app_dev_requests      enable row level security;
alter table public.app_photo_walk_pins   enable row level security;
alter table public.app_photo_walk_defects enable row level security;
alter table public.app_photo_walk_digests enable row level security;
alter table public.app_followups         enable row level security;
alter table public.app_questions         enable row level security;
alter table public.app_reminders         enable row level security;
alter table public.app_control_reviews   enable row level security;
alter table public.app_morning_briefs    enable row level security;
alter table public.app_stockout_memory   enable row level security;
alter table public.app_sms_sends         enable row level security;
alter table public.app_store_space       enable row level security;
alter table public.app_recordings        enable row level security;

-- Version and audit triggers on every table above.
do $$
declare t text;
begin
  foreach t in array array[
    'app_dev_requests', 'app_photo_walk_pins', 'app_photo_walk_defects', 'app_photo_walk_digests',
    'app_followups', 'app_questions', 'app_reminders', 'app_control_reviews', 'app_morning_briefs',
    'app_stockout_memory', 'app_sms_sends', 'app_store_space', 'app_recordings'
  ] loop
    execute format('drop trigger if exists %I_bump on public.%I', t, t);
    execute format('create trigger %I_bump before update on public.%I for each row execute function public.bump_version()', t, t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function audit.log_change()', t, t);
  end loop;
end $$;
