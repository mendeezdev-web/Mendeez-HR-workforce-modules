-- Foundation for every new table (docs/BUILD_PLAN.md, "Rules every phase must follow").
-- APPLIED to the live database. Checked 2026-12-04 by reading the schema: audit and private schemas, audit.changes,
-- audit.log_change, bump_version and to_pkt are present.
--
-- Provides:
--   audit schema      : audit.changes, one row per insert/update/delete on a tracked table
--   audit.log_change  : trigger function that writes to audit.changes
--   bump_version      : trigger function that sets version = version + 1 and updated_at = now() on update
--   to_pkt            : the shared PKT (UTC+5) helper; timestamptz in, timestamp in Pakistan time out
--   private schema    : for cost, margin, pay, rent and authority data. Not exposed through the REST API.

create schema if not exists audit;
create schema if not exists private;

create table if not exists audit.changes (
  id          bigint generated always as identity primary key,
  table_name  text        not null,
  op          text        not null,            -- INSERT | UPDATE | DELETE
  row_key     text,                            -- the row's id, when it has one
  old_row     jsonb,
  new_row     jsonb,
  changed_by  text        not null default coalesce(nullif(current_setting('app.user_email', true), ''), 'service'),
  changed_at  timestamptz not null default now()
);

create index if not exists audit_changes_table_idx on audit.changes (table_name, changed_at desc);

create or replace function audit.log_change() returns trigger
language plpgsql as $$
begin
  insert into audit.changes (table_name, op, row_key, old_row, new_row)
  values (
    tg_table_schema || '.' || tg_table_name,
    tg_op,
    coalesce(to_jsonb(coalesce(new, old)) ->> 'id', ''),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create or replace function public.bump_version() returns trigger
language plpgsql as $$
begin
  new.version    := coalesce(old.version, 0) + 1;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.to_pkt(ts timestamptz) returns timestamp
language sql immutable as $$
  select ts at time zone 'Asia/Karachi'
$$;
