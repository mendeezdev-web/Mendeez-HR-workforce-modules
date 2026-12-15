-- Creative Studio video clips (the "Clip" part of app/creative/studio/[id]). Run once in the Supabase SQL editor,
-- after scripts/sql/creative-studio.sql. Until it exists the Studio still works and says clips are not set up.

-- One AI video clip made from a finished frame. The video file is in the storage bucket "creative-studio".
-- status: queued, running (the video service is working), saving (the file is being copied here), done, failed.
create table if not exists public.app_studio_clips (
  id text primary key,
  project_id text not null references public.app_studio_projects (id) on delete cascade,
  frame_id text not null references public.app_studio_frames (id) on delete cascade,
  take_path text not null,
  provider text not null,
  model text not null,
  request_id text not null default '',
  status_url text not null default '',
  status text not null default 'queued',
  error text not null default '',
  path text not null default '',
  prompt text not null default '',
  movement text not null default '',
  camera text not null default '',
  seconds integer not null default 5,
  resolution text not null default '720p',
  -- What the clip was expected to cost when it was asked for, in US dollars. The count behind the monthly video limit.
  cost_usd numeric(8, 3) not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists app_studio_clips_frame on public.app_studio_clips (frame_id, created_at);
create index if not exists app_studio_clips_project on public.app_studio_clips (project_id);
create index if not exists app_studio_clips_at on public.app_studio_clips (created_at desc);

-- Only the server (service key) reads and writes it. No policies: the public key gets nothing.
alter table public.app_studio_clips enable row level security;
