-- The old dashboard against the new one, day by day (N10). Run once in the Supabase SQL editor. Safe to run twice; it only
-- adds two tables. Until it is run nothing is stored, and Finance > Tie-out says so. The 12 checks work without it.

-- 1. What each daily comparison found. A row is never changed or deleted: a second run of the same day adds a row only
--    when it finds something else (line_key), so a difference stays on record after the figures are put right.
create table if not exists public.app_tieout_lines (
  id          bigint generated always as identity primary key,
  line_key    text not null unique,
  day         date not null,                      -- the closed day that was compared
  item        text not null check (item in ('shops_day', 'shops_month', 'online_day', 'online_month', 'all_day', 'all_month')),
  shop_code   text not null default '',           -- '' = not by shop
  shop_name   text not null default '',
  status      text not null check (status in ('same', 'different', 'not_compared')),
  old_value   bigint,
  new_value   bigint,
  difference  bigint,                             -- new less old, in rupees
  counts      boolean not null default false,     -- above the limit, so somebody has to explain it
  why         text not null default '',           -- why it was not compared
  old_as_of   text not null default '',           -- when each side was refreshed, Pakistan time
  new_as_of   text not null default '',
  created_at  timestamptz not null default now(),
  constraint app_tieout_lines_values check (
    (status = 'not_compared' and old_value is null and new_value is null and difference is null and not counts and why <> '')
    or (status = 'same' and old_value is not null and old_value = new_value and difference = 0 and not counts)
    or (status = 'different' and old_value is not null and new_value is not null and difference = new_value - old_value and difference <> 0))
);
create index if not exists app_tieout_lines_day on public.app_tieout_lines (day);
alter table public.app_tieout_lines enable row level security;
revoke all on public.app_tieout_lines from anon, authenticated, service_role;  -- Supabase grants the server everything by itself
grant select, insert on public.app_tieout_lines to service_role;

-- 2. The reasons people type. A new reason is added beside the old one, with who and when; none is changed or deleted.
create table if not exists public.app_tieout_reasons (
  id       bigint generated always as identity primary key,
  line_id  bigint not null references public.app_tieout_lines (id),
  reason   text not null check (length(btrim(reason)) >= 8),
  by_name  text not null default '',
  by_email text not null check (by_email <> ''),
  at       timestamptz not null default now()
);
create index if not exists app_tieout_reasons_line on public.app_tieout_reasons (line_id);
alter table public.app_tieout_reasons enable row level security;
revoke all on public.app_tieout_reasons from anon, authenticated, service_role;
grant select, insert on public.app_tieout_reasons to service_role;
