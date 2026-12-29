-- Shop cash and the commission close (N6). Run once in the Supabase SQL editor. Safe to run twice, and it changes no
-- entry that is already in the book. Until it is run the app works as before: a double tap on a reward is only caught
-- by the app's own check, and closing a month again says that the setup is not finished.

-- 1. One staff till reward per bill. Every live reward entry claims its bills here, and the database refuses a second
--    entry whose bills are all claimed already. A purchase that grew by a bill can still be topped up: the new bill is
--    free. Voiding an entry frees its bills.
create table if not exists public.app_cash_reward_bills (
  store      text not null,
  bill       text not null,
  entry_id   text not null,
  created_at timestamptz not null default now(),
  primary key (store, bill)
);
create index if not exists app_cash_reward_bills_entry on public.app_cash_reward_bills (entry_id);
alter table public.app_cash_reward_bills enable row level security;
revoke all on public.app_cash_reward_bills from anon, authenticated;
grant select, insert, delete on public.app_cash_reward_bills to service_role;

-- The bills a reward entry names: capital letters, no spaces, each once.
create or replace function public.app_cash_reward_bills_of(p_doc jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select distinct upper(regexp_replace(b, '\s', '', 'g'))
  from jsonb_array_elements_text(
    case when jsonb_typeof(p_doc->'details'->'bills') = 'array' and jsonb_array_length(p_doc->'details'->'bills') > 0
      then p_doc->'details'->'bills' else jsonb_build_array(coalesce(p_doc->'details'->>'bill', '')) end) as b
  where btrim(b) <> ''
$$;

create or replace function public.app_cash_reward_claim() returns trigger
language plpgsql set search_path = '' as $$
declare
  was_live boolean := tg_op = 'UPDATE' and not coalesce((old.doc->>'void')::boolean, false);
  named integer;
  claimed integer;
begin
  if new.type <> 'expense' or coalesce(new.doc->'details'->>'category', '') <> 'reward' then return null; end if;
  if coalesce((new.doc->>'void')::boolean, false) then
    delete from public.app_cash_reward_bills where entry_id = new.id;
    return null;
  end if;
  if was_live then return null; end if;
  select count(*) into named from public.app_cash_reward_bills_of(new.doc);
  if named = 0 then return null; end if;
  -- in bill order, so two saves of the same purchase wait for each other instead of locking each other out
  insert into public.app_cash_reward_bills (store, bill, entry_id)
    select new.store, b, new.id from public.app_cash_reward_bills_of(new.doc) as b order by b
    on conflict (store, bill) do nothing;
  get diagnostics claimed = row_count;
  if claimed = 0 then
    raise exception 'reward_bill_taken' using errcode = '23505', detail = 'A reward is already recorded on this bill at this shop.';
  end if;
  return null;
end $$;

-- The rewards already in the book claim their bills, oldest first. A bill that was paid twice keeps its first entry.
insert into public.app_cash_reward_bills (store, bill, entry_id)
  select e.store, b, e.id
  from public.app_shop_cash_entries e cross join lateral public.app_cash_reward_bills_of(e.doc) as b
  where e.type = 'expense' and e.doc->'details'->>'category' = 'reward' and not coalesce((e.doc->>'void')::boolean, false)
  order by e.created_at, e.id
  on conflict (store, bill) do nothing;

drop trigger if exists app_cash_reward_claim on public.app_shop_cash_entries;
create trigger app_cash_reward_claim after insert or update of doc on public.app_shop_cash_entries
  for each row execute function public.app_cash_reward_claim();

-- 2. An entry brought over from the old app (scripts/cash/import.mjs) comes over once.
create unique index if not exists app_shop_cash_legacy_once on public.app_shop_cash_entries (store, (doc->'details'->>'legacy_id'))
  where doc->'details'->>'legacy_id' is not null and not coalesce((doc->>'void')::boolean, false);

-- 3. The newest change to the book, which every server asks for before it trusts its own copy.
create index if not exists app_shop_cash_created on public.app_shop_cash_entries (created_at desc);

-- 4. Closing a pay month again. The statement it replaces is kept here with who did it and why; nothing is lost.
create table if not exists public.app_commission_recloses (
  id          bigint generated always as identity primary key,
  month       text not null references public.app_commission_history (month),
  replaced_at timestamptz not null default now(),
  replaced_by text not null,
  reason      text not null check (length(btrim(reason)) >= 8),
  -- the statement as it was
  closed_at   timestamptz not null,
  closed_by   text not null,
  rates_from  text not null,
  summary     jsonb not null,
  feed        jsonb not null,
  ledger      jsonb not null
);
create index if not exists app_commission_recloses_month on public.app_commission_recloses (month, replaced_at desc);
alter table public.app_commission_recloses enable row level security;
revoke all on public.app_commission_recloses from anon, authenticated;
grant select, insert on public.app_commission_recloses to service_role;

-- Keeps the old statement and stores the new one, together or not at all. Returns false when the month was closed again
-- by someone else after this person opened it (p_was is the closing time they saw).
create or replace function public.app_commission_reclose(p_month text, p_was timestamptz, p_by text, p_reason text, p_rates_from text, p_summary jsonb, p_feed jsonb, p_ledger jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare
  held public.app_commission_history%rowtype;
begin
  select * into held from public.app_commission_history where month = p_month for update;
  if not found or held.closed_at <> p_was then return false; end if;
  insert into public.app_commission_recloses (month, replaced_by, reason, closed_at, closed_by, rates_from, summary, feed, ledger)
    values (held.month, p_by, p_reason, held.closed_at, held.closed_by, held.rates_from, held.summary, held.feed, held.ledger);
  update public.app_commission_history
    set closed_at = now(), closed_by = p_by, rates_from = p_rates_from, summary = p_summary, feed = p_feed, ledger = p_ledger
    where month = p_month;
  return true;
end $$;
revoke all on function public.app_commission_reclose(text, timestamptz, text, text, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.app_commission_reclose(text, timestamptz, text, text, text, jsonb, jsonb, jsonb) to service_role;
revoke all on function public.app_cash_reward_claim() from public, anon, authenticated;
revoke all on function public.app_cash_reward_bills_of(jsonb) from public, anon, authenticated;
grant execute on function public.app_cash_reward_bills_of(jsonb) to service_role;

-- To see bills that were paid twice before this rule (reads only):
--   select e.store, b as bill, count(*) as entries, sum((e.doc->>'amount')::numeric) as rupees, string_agg(e.id, ', ' order by e.id) as entry_ids
--   from public.app_shop_cash_entries e cross join lateral public.app_cash_reward_bills_of(e.doc) as b
--   where e.type = 'expense' and e.doc->'details'->>'category' = 'reward' and not coalesce((e.doc->>'void')::boolean, false)
--   group by e.store, b having count(*) > 1 order by e.store, b;
