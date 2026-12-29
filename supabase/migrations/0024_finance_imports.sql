-- The upload history of the audited accounts: who saved which file, what it changed, and the copy it replaced.
-- Safe to run twice. It only adds a table and a function; no figures are loaded or changed.
-- Until this is run: a file of audited accounts can be checked but not saved, and the screen says so.

create table if not exists public.app_audited_uploads (
  id bigint generated always as identity primary key,
  ref uuid not null unique,
  at timestamptz not null default now(),
  by text not null,
  file text not null default '',
  source text not null default '',
  as_of text not null default '',
  months integer not null,
  first text not null,
  last text not null,
  added jsonb not null default '[]'::jsonb,
  changed jsonb not null default '[]'::jsonb,
  dropped jsonb not null default '[]'::jsonb,
  was jsonb
);
alter table public.app_audited_uploads enable row level security;
revoke all on table public.app_audited_uploads from anon, authenticated;

-- The accounts and their history line are saved together or not at all, and only if nobody saved since the file was checked
-- (p_seen is the stored copy's updated_at as it was then; null when there was none). Returns false when somebody did.
create or replace function public.app_audited_save(p_key text, p_doc jsonb, p_seen timestamptz, p_row jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_was jsonb;
begin
  -- the app asks again when the answer was lost on the way: a save already in the history is done
  if exists (select 1 from public.app_audited_uploads u where u.ref = (p_row->>'ref')::uuid) then
    return true;
  end if;
  if p_seen is null then
    insert into public.app_config (key, value, updated_by, updated_at) values (p_key, p_doc, p_row->>'by', now()) on conflict (key) do nothing;
    if not found then return false; end if;
  else
    select c.value into v_was from public.app_config c where c.key = p_key and c.updated_at = p_seen for update;
    if not found then return false; end if;
    update public.app_config set value = p_doc, updated_by = p_row->>'by', updated_at = now() where key = p_key;
  end if;
  insert into public.app_audited_uploads (ref, by, file, source, as_of, months, first, last, added, changed, dropped, was)
    values ((p_row->>'ref')::uuid, p_row->>'by', left(coalesce(p_row->>'file', ''), 200), left(coalesce(p_row->>'source', ''), 300), left(coalesce(p_row->>'as_of', ''), 40),
      (p_row->>'months')::integer, p_row->>'first', p_row->>'last', p_row->'added', p_row->'changed', p_row->'dropped', v_was);
  return true;
end;
$$;
revoke execute on function public.app_audited_save(text, jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.app_audited_save(text, jsonb, timestamptz, jsonb) to service_role;
