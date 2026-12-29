-- The WhatsApp outbox (N11). Run once in the Supabase SQL editor. Safe to run twice; it only adds, and it sends nothing.
-- Until it is run nothing can be sent and nothing is listed: the outbox page says so, and the pushes to Ata's phone go on.

-- 1. Every message the dashboard wants to send, and what became of it. Also the log: there is no right to delete a row.
create table if not exists public.app_whatsapp_outbox (
  id             bigint generated always as identity primary key,
  event_key      text not null,                 -- what happened, e.g. question:12
  type           text not null,                 -- WHATSAPP_TYPES in lib/constants.ts
  recipient      text not null default '',      -- a number in digits, or a group's name; '' = nobody is set for this type
  recipient_name text not null default '',
  is_group       boolean not null default false,
  body           text not null,
  live           boolean not null,              -- false = written while sending was off, so it is never sent
  status         text not null check (status in ('queued', 'sending', 'sent', 'failed', 'unsure', 'stopped', 'preview', 'no_recipient')),
  created_by     text not null,                 -- a person's email, or the job that wrote it
  created_at     timestamptz not null default now(),
  not_before     timestamptz,                   -- a try that failed waits until then
  attempts       integer not null default 0,
  claim_id       uuid,
  claimed_at     timestamptz,
  sent_at        timestamptz,
  provider       text not null default '',
  provider_id    text not null default '',      -- the provider's own number for the message; a reply quotes it
  error          text not null default '',
  about_kind     text not null default '' check (about_kind in ('', 'question', 'task')),
  about_id       text not null default '',
  -- One event goes to one recipient once. A preview does not use the event up: `live` keeps the two apart.
  constraint app_whatsapp_outbox_once unique (event_key, recipient, live),
  constraint app_whatsapp_outbox_queue_live check (status not in ('queued', 'sending', 'sent', 'unsure', 'failed') or (live and recipient <> ''))
);
create index if not exists app_whatsapp_outbox_waiting on public.app_whatsapp_outbox (id) where status in ('queued', 'sending');
create index if not exists app_whatsapp_outbox_claimed on public.app_whatsapp_outbox (claimed_at) where claimed_at is not null;
create unique index if not exists app_whatsapp_outbox_provider_id on public.app_whatsapp_outbox (provider_id) where provider_id <> '';
alter table public.app_whatsapp_outbox enable row level security;
revoke all on public.app_whatsapp_outbox from anon, authenticated, service_role;  -- Supabase grants the server everything by itself, deleting too
grant select, insert, update on public.app_whatsapp_outbox to service_role;

-- A message that was sent, may have been sent, was given up or was stopped never goes back into the queue, whatever the app asks.
create or replace function public.app_whatsapp_outbox_final() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status not in ('queued', 'sending') and new.status in ('queued', 'sending') then
    raise exception 'whatsapp_message_is_final' using errcode = '23514', detail = 'This message is finished and cannot be sent again.';
  end if;
  return new;
end $$;
drop trigger if exists app_whatsapp_outbox_final on public.app_whatsapp_outbox;
create trigger app_whatsapp_outbox_final before update of status on public.app_whatsapp_outbox
  for each row execute function public.app_whatsapp_outbox_final();

-- 2. Hands one waiting message to one sender. Two senders asking at the same moment wait for each other here, so they
--    never get the same row and the limits hold. The same p_claim asked twice (a lost answer) gives the same row again.
--    It gives nothing unless the saved settings say, in so many words, that sending is on. The app asks again just before it sends.
create or replace function public.app_whatsapp_claim(p_claim uuid, p_per_minute integer, p_per_day integer)
returns setof public.app_whatsapp_outbox
language plpgsql set search_path = '' as $$
declare
  settings jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('app_whatsapp_claim'));
  select value into settings from public.app_config where key = 'whatsapp';
  if settings is null
     or settings->'stopped' is distinct from 'false'::jsonb
     or settings->'preview' is distinct from 'false'::jsonb
     or coalesce(settings->>'live_since', '') = '' then
    return;
  end if;
  if exists (select 1 from public.app_whatsapp_outbox where claim_id = p_claim) then
    return query select * from public.app_whatsapp_outbox where claim_id = p_claim and status = 'sending';
    return;
  end if;
  if (select count(*) from public.app_whatsapp_outbox where claimed_at > now() - interval '1 minute') >= p_per_minute
     or (select count(*) from public.app_whatsapp_outbox where claimed_at > now() - interval '1 day') >= p_per_day then
    return;
  end if;
  return query
    update public.app_whatsapp_outbox o
      set status = 'sending', claim_id = p_claim, claimed_at = now(), attempts = o.attempts + 1, error = ''
      where o.id = (
        select w.id from public.app_whatsapp_outbox w
        where w.status = 'queued' and w.created_at >= (settings->>'live_since')::timestamptz
          and (w.not_before is null or w.not_before <= now())
        order by w.id for update skip locked limit 1)
      returning o.*;
end $$;
revoke all on function public.app_whatsapp_claim(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.app_whatsapp_claim(uuid, integer, integer) to service_role;
revoke all on function public.app_whatsapp_outbox_final() from public, anon, authenticated;

-- 3. Replies that came in. The provider's own message number is the key, so the same delivery twice adds nothing.
create table if not exists public.app_whatsapp_replies (
  id          text primary key,
  received_at timestamptz not null default now(),
  from_number text not null,
  from_name   text not null default '',
  body        text not null,                    -- what the person wrote. Only ever shown, never acted on
  outbox_id   bigint references public.app_whatsapp_outbox (id),
  about_kind  text not null default '' check (about_kind in ('', 'question', 'task')),
  about_id    text not null default '',
  reviewed_at timestamptz,
  reviewed_by text not null default ''
);
create index if not exists app_whatsapp_replies_about on public.app_whatsapp_replies (about_kind, about_id) where about_id <> '';
create index if not exists app_whatsapp_replies_review on public.app_whatsapp_replies (received_at desc) where about_id = '' and reviewed_at is null;
create index if not exists app_whatsapp_replies_outbox on public.app_whatsapp_replies (outbox_id) where outbox_id is not null;
alter table public.app_whatsapp_replies enable row level security;
revoke all on public.app_whatsapp_replies from anon, authenticated, service_role;
grant select, insert, update on public.app_whatsapp_replies to service_role;
