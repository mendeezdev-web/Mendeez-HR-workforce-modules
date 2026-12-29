-- The log of every change this app makes in Shopify, and the claim that stops a batch being published twice.
-- Until this is run the app writes nothing to Shopify: a change that cannot be logged is refused before it starts.
-- Only adds. Safe to run twice.

create table if not exists public.app_shopify_changes (
  id          bigint generated always as identity primary key,
  key         text        not null,                 -- the same change asked for twice carries the same key
  kind        text        not null,                 -- publish, draft_create, draft_delete, ... (SHOPIFY_KINDS in lib/constants.ts)
  target      text        not null,                 -- the Shopify id, or a name of our own until Shopify gives one
  title       text        not null default '',
  batch_id    bigint,                               -- the uploader batch, when there is one
  undo_of     bigint references public.app_shopify_changes (id),
  status      text        not null default 'planned'
              check (status in ('planned', 'done', 'skipped', 'failed', 'undone')),
  plan        jsonb       not null default '{}'::jsonb,  -- what the person asked for
  before      jsonb,                                -- what Shopify had just before the write
  live        jsonb,                                -- what Shopify had just after it, read back
  error       text        not null default '',
  by          text        not null,
  by_role     text        not null default '',
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);

-- A change that is running or done holds its key; a failed or undone one lets go of it, so it can be tried again.
create unique index if not exists app_shopify_changes_key_once on public.app_shopify_changes (key) where status in ('planned', 'done');
-- One change at a time on one product, page or picture.
create unique index if not exists app_shopify_changes_target_busy on public.app_shopify_changes (target) where status = 'planned';
create index if not exists app_shopify_changes_recent on public.app_shopify_changes (created_at desc);

alter table public.app_shopify_changes enable row level security;
revoke all on table public.app_shopify_changes from anon, authenticated;
grant select, insert, update on table public.app_shopify_changes to service_role;

-- Set while one press is publishing a batch, cleared when it ends.
alter table public.app_upload_batches add column if not exists publishing_at timestamptz;
alter table public.app_upload_batches add column if not exists publishing_by text;
