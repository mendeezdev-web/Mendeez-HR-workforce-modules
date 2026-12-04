-- Photo-walk photos, stored in the database (bytea). One row per station photo.
-- Run after 0011. Safe to re-run.
-- No audit or version triggers on purpose: the audit row would copy every photo's bytes.

create table if not exists public.app_photo_files (
  id           text primary key,                                  -- e.g. PF-<walk id>-<station>-<epoch ms>
  walk_id      text not null references public.app_photo_walks (id),
  shop_code    text not null default '',
  station      text not null default '',
  content_type text not null default 'image/jpeg',
  bytes        integer not null,
  sha256       text not null default '',
  data         bytea not null,
  created_at   timestamptz not null default now(),
  created_by   text
);

create index if not exists app_photo_files_walk_idx on public.app_photo_files (walk_id);

alter table public.app_photo_files enable row level security;
