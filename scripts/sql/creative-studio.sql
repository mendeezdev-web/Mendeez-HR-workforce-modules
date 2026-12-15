-- Creative Studio: the Model Library and the Frame Studio (app/creative/models, app/creative/studio).
-- Run once in the Supabase SQL editor. Until it exists those two pages say the tables are missing.
-- The pictures themselves are files in the private storage bucket "creative-studio" (the app creates it on first use).

-- A Mendeez model: a face the AI reuses, so every post shows the same people. images = storage paths, first is the main one.
create table if not exists public.app_studio_models (
  id text primary key,
  name text not null,
  description text not null default '',
  images jsonb not null default '[]'::jsonb,
  archived boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now()
);

-- One video being made.
create table if not exists public.app_studio_projects (
  id text primary key,
  title text not null,
  note text not null default '',
  archived boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now()
);

-- One frame of the storyboard: the reference picture and what to change in it.
create table if not exists public.app_studio_frames (
  id text primary key,
  project_id text not null references public.app_studio_projects (id) on delete cascade,
  position integer not null default 0,
  ref_path text not null,
  width integer not null default 0,
  height integer not null default 0,
  model_id text,
  outfit_url text not null default '',
  outfit_title text not null default '',
  direction text not null default '',
  background text not null default '',
  chosen_take text,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists app_studio_frames_project on public.app_studio_frames (project_id, position);

-- One AI picture made for a frame. A frame can have several; chosen_take on the frame names the one to use.
create table if not exists public.app_studio_takes (
  id text primary key,
  frame_id text not null references public.app_studio_frames (id) on delete cascade,
  path text not null,
  model_name text not null default '',
  outfit_title text not null default '',
  quality text not null default 'fast',
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists app_studio_takes_frame on public.app_studio_takes (frame_id, created_at);

-- One row per AI picture asked for, kept even when the picture is deleted: it is the count behind the monthly limit.
create table if not exists public.app_studio_generations (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by_email text not null,
  kind text not null,
  quality text not null default 'fast'
);
create index if not exists app_studio_generations_at on public.app_studio_generations (at desc);

-- Only the server (service key) reads and writes these. No policies: the public key gets nothing.
alter table public.app_studio_models enable row level security;
alter table public.app_studio_projects enable row level security;
alter table public.app_studio_frames enable row level security;
alter table public.app_studio_takes enable row level security;
alter table public.app_studio_generations enable row level security;
