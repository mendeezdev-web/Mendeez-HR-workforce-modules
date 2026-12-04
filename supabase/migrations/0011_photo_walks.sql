-- One row per photo walk (old data/app/photo_walks/<YYYY-MM>.json, key "store|date").
-- Run once in the Supabase SQL editor, after 0007 and 0008. Safe to re-run.
-- Pins, defects and digests are already in 0008. Walks had no table, so this is the only new table for Phase 5.

create table if not exists public.app_photo_walks (
  id          text primary key,            -- e.g. PW-00100010009-2026-11-01
  shop_code   text not null default '',
  walk_date   date not null,
  doc         jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create index if not exists app_photo_walks_shop_date_idx on public.app_photo_walks (shop_code, walk_date);
create index if not exists app_photo_walks_date_idx on public.app_photo_walks (walk_date);

alter table public.app_photo_walks enable row level security;

do $$
begin
  drop trigger if exists app_photo_walks_bump on public.app_photo_walks;
  create trigger app_photo_walks_bump before update on public.app_photo_walks
    for each row execute function public.bump_version();
  drop trigger if exists app_photo_walks_audit on public.app_photo_walks;
  create trigger app_photo_walks_audit after insert or update or delete on public.app_photo_walks
    for each row execute function audit.log_change();
end $$;
