-- Finance guards: who typed the profit adjustment, and courier clears that are always on the record.
-- Safe to run twice. It only adds columns, a table and a function; no data is changed.
-- Until this is run: the CEO cannot save an adjustment and nobody can clear, approve or re-open a courier item by hand.
-- Both say so on the screen. Everything else works as before.

-- 1. The adjustment to the ledger's profit: who typed it, when, and every earlier figure (oldest first).
alter table public.app_finance_inputs add column if not exists adjustment_by text not null default '';
alter table public.app_finance_inputs add column if not exists adjustment_at timestamptz;
alter table public.app_finance_inputs add column if not exists adjustment_log jsonb not null default '[]'::jsonb;

-- 2. The record of hand decisions on courier items (the same table as scripts/sql/courier-clear-log.sql, if that was not run).
create table if not exists public.app_courier_clear_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  act text not null check (act in ('clear', 'approve', 'reject', 'reopen')),
  key text not null,
  by text not null,
  note text not null default '',
  awaiting boolean not null default false,
  was jsonb
);
create index if not exists app_courier_clear_log_key on public.app_courier_clear_log (key, id);
alter table public.app_courier_clear_log enable row level security;
revoke all on table public.app_courier_clear_log from anon, authenticated;

-- 3. A hand decision and its record are saved together or not at all, and only if the item is still as the person saw it.
-- Each row: { act, key, by, note, doc (the clear, for clear and approve), seen (the clear's own time, for the others) }.
-- Returns the list of keys that were really changed. A key left out was changed by somebody else first.
create or replace function public.app_courier_clear_acts(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r jsonb;
  v_act text;
  v_key text;
  v_was jsonb;
  v_done boolean;
  v_out jsonb := '[]'::jsonb;
begin
  -- in key order, so two people working on the same items wait for each other instead of locking each other out
  for r in select t.x from jsonb_array_elements(p_rows) as t(x) order by t.x->>'key' loop
    v_act := r->>'act';
    v_key := r->>'key';
    v_was := null;
    if v_act = 'clear' then
      insert into public.app_courier_clears (key, doc, updated_at) values (v_key, r->'doc', now()) on conflict (key) do nothing;
      v_done := found;
    elsif v_act = 'approve' then
      update public.app_courier_clears set doc = r->'doc', updated_at = now()
        where key = v_key and doc->>'awaiting' = 'true' and doc->>'at' = r->>'seen';
      v_done := found;
    elsif v_act in ('reject', 'reopen') then
      delete from public.app_courier_clears
        where key = v_key and doc->>'at' = r->>'seen' and (v_act = 'reopen' or doc->>'awaiting' = 'true')
        returning doc into v_was;
      v_done := found;
    else
      raise exception 'unknown act %', v_act;
    end if;

    if v_done then
      insert into public.app_courier_clear_log (act, key, by, note, awaiting, was)
        values (v_act, v_key, r->>'by', left(coalesce(r->>'note', ''), 300), coalesce(r->'doc'->>'awaiting', '') = 'true', v_was);
      v_out := v_out || to_jsonb(v_key);
    -- the app asks again when the answer was lost on the way: its own first try counts as done, and is not recorded twice
    elsif v_act in ('clear', 'approve') and exists (select 1 from public.app_courier_clears c where c.key = v_key and c.doc = r->'doc') then
      v_out := v_out || to_jsonb(v_key);
    elsif v_act in ('reject', 'reopen') and exists (
      select 1 from public.app_courier_clear_log l where l.key = v_key and l.act = v_act and l.by = r->>'by' and l.was->>'at' = r->>'seen'
    ) then
      v_out := v_out || to_jsonb(v_key);
    end if;
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.app_courier_clear_acts(jsonb) from public, anon, authenticated;
grant execute on function public.app_courier_clear_acts(jsonb) to service_role;
