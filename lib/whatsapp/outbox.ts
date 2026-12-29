// The WhatsApp outbox: every message is written here, and runOutbox is the only code that gives one to the provider.
//
// Three things keep a message from going out twice. The database takes one row per event and recipient. It hands a row to
// one sender only. And a row whose sending did not end with a plain "sent" or "not sent" becomes "unsure" and is never
// tried again: it is better that Ata sees "may not have arrived" than that somebody gets the message twice.
//
// The switch, preview and quiet hours are read fresh before a row is taken and again just before it is sent.
import { randomUUID } from "node:crypto";
import { WHATSAPP_KEY, WHATSAPP_LIMITS, WHATSAPP_OUTBOX_TABLE, WHATSAPP_RETRY_MINUTES } from "@/lib/constants";
import type { WaGate, WaMessage, WaProvider, WaQueued, WaRow, WaRun, WaSettings, WaStatus } from "@/lib/types";
import { DbError, dbInsertIgnore, dbRpc, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { gateOf, readSettings, recipientsOf } from "@/lib/whatsapp/rules";
import { WaNotSent, whatsappProvider } from "@/lib/whatsapp/provider";

const why = (e: unknown) => (e instanceof Error ? e.message : "failed").slice(0, 200);
const ago = (ms: number) => encodeURIComponent(new Date(Date.now() - ms).toISOString());

/** True when supabase/migrations/0029_whatsapp_outbox.sql has not been run yet. */
export const outboxMissing = (e: unknown) => e instanceof DbError && /\(404\)|PGRST20[25]|42P01|does not exist/.test(e.message);

/** The settings as they are now, never a cached copy. Null when they cannot be read, which counts as "do not send". */
export async function whatsappSettings(): Promise<WaSettings | null> {
  try {
    return readSettings((await readAppConfigRow<unknown>(WHATSAPP_KEY))?.value);
  } catch (e) {
    console.warn("[whatsapp] settings not read, so nothing is sent:", why(e));
    return null;
  }
}

/**
 * Writes one message to the outbox, a row for each recipient. Call it where the thing happens; it sends nothing itself
 * and never throws, so the save or the job that calls it always goes on. `key` names the event: the same key goes once.
 */
export async function queueWhatsApp(m: WaMessage): Promise<WaQueued> {
  try {
    const settings = await whatsappSettings();
    const gate = gateOf(settings, !!whatsappProvider(), new Date());
    const live = gate === "open" || gate === "quiet";
    const to = m.to ? [m.to] : recipientsOf(settings, m.type, m.person);
    const status: WaStatus = !to.length ? "no_recipient" : live ? "queued" : gate === "stopped" ? "stopped" : "preview";
    const row = {
      event_key: `${m.type}:${m.key}`.slice(0, 300),
      type: m.type,
      // the database refuses a zero character, and nobody needs one
      body: m.body.replace(/\u0000/g, "").trim().slice(0, WHATSAPP_LIMITS.chars),
      status,
      live: status === "queued",
      created_by: m.by,
      about_kind: m.about?.kind ?? "",
      about_id: m.about?.id ?? "",
      error: !settings ? "The settings could not be read." : status === "stopped" ? "Written while the kill switch was on." : "",
    };
    const rows = to.length ? to.map((r) => ({ ...row, recipient: r.to, recipient_name: r.name, is_group: r.group })) : [{ ...row, recipient: "", recipient_name: m.person?.name || m.person?.email || "", is_group: false }];
    const added = await dbInsertIgnore<{ id: number }>(WHATSAPP_OUTBOX_TABLE, rows, "event_key,recipient,live");
    return added.length ? status : "repeat";
  } catch (e) {
    if (outboxMissing(e)) return "not_set_up";
    console.warn(`[whatsapp] a ${m.type} message was not written to the outbox:`, why(e));
    return "failed";
  }
}

const mark = (filter: string, status: WaStatus, error: string) => dbUpdate<WaRow>(WHATSAPP_OUTBOX_TABLE, filter, { status, error });

/** Puts away what must not be sent any more, each with its reason, so the log never shows a message as waiting for ever. */
async function tidy(settings: WaSettings | null): Promise<void> {
  // Taken by a sender that never came back with an answer: it may have gone out, so it is not tried again.
  await mark(`status=eq.sending&claimed_at=lt.${ago(WHATSAPP_LIMITS.unsureAfterMs)}`, "unsure", "The sender stopped before it recorded an answer. It may have arrived. Not sent again.");
  if (settings?.stopped) await mark("status=eq.queued", "stopped", "Stopped by the kill switch while it was waiting.");
  else if (settings?.preview) await mark("status=eq.queued", "stopped", "Preview was turned on while it was waiting.");
  else if (settings?.live_since) await mark(`status=eq.queued&created_at=lt.${encodeURIComponent(settings.live_since)}`, "stopped", "Written before sending was turned on.");
  await mark(`status=eq.queued&created_at=lt.${ago(WHATSAPP_LIMITS.tooOldMs)}`, "stopped", "Waited more than two days, too old to send.");
}

/** Saves what became of a taken row. Only the sender that took it can, and also after it was marked unsure in between. */
const finish = (row: WaRow, values: Partial<WaRow>) => dbUpdate<WaRow>(WHATSAPP_OUTBOX_TABLE, `id=${eq(row.id)}&claim_id=${eq(row.claim_id ?? "")}&status=in.(sending,unsure)`, values);

async function sendOne(provider: WaProvider, row: WaRow): Promise<{ values: Partial<WaRow>; again: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("no answer in time")), WHATSAPP_LIMITS.answerMs);
    });
    const { id } = await Promise.race([provider.send({ to: row.recipient, group: row.is_group, text: row.body, key: `${row.id}` }), late]);
    return { values: { status: "sent", sent_at: new Date().toISOString(), provider: provider.name, provider_id: id, error: "" }, again: false };
  } catch (e) {
    if (!(e instanceof WaNotSent)) return { values: { status: "unsure", provider: provider.name, error: `No clear answer (${why(e)}). It may have arrived. Not sent again.` }, again: false };
    const wait = WHATSAPP_RETRY_MINUTES[row.attempts - 1];
    if (!e.again || wait === undefined) return { values: { status: "failed", provider: provider.name, error: why(e) }, again: false };
    return { values: { status: "queued", provider: provider.name, error: `Try ${row.attempts} failed: ${why(e)}`, not_before: new Date(Date.now() + wait * 60_000).toISOString() }, again: true };
  } finally {
    clearTimeout(timer);
  }
}

/** Sends what is waiting, one message at a time, until the queue is empty, the limit is reached or sending closes. */
export async function runOutbox(provider: WaProvider | null = whatsappProvider()): Promise<WaRun> {
  const run: WaRun = { gate: "open", sent: 0, retry: 0, failed: 0, unsure: 0 };
  const gate = (s: WaSettings | null): WaGate => gateOf(s, !!provider, new Date());
  const started = Date.now();
  await tidy(await whatsappSettings());
  while (provider && Date.now() - started < WHATSAPP_LIMITS.runMs) {
    run.gate = gate(await whatsappSettings());
    if (run.gate !== "open") return run;
    const [row] = await dbRpc<WaRow[]>("app_whatsapp_claim", { p_claim: randomUUID(), p_per_minute: WHATSAPP_LIMITS.perMinute, p_per_day: WHATSAPP_LIMITS.perDay });
    if (!row) return run;
    // The switch may have been pulled while the row was being handed over. Nothing has been sent yet, so it goes back.
    const now = await whatsappSettings();
    run.gate = gate(now);
    if (run.gate !== "open") {
      await finish(row, { status: "queued", attempts: row.attempts - 1 });
      await tidy(now);
      return run;
    }
    const { values, again } = await sendOne(provider, row);
    // If this save fails the row stays "sending" and becomes "unsure" later. It is not sent a second time.
    await finish(row, values);
    if (values.status === "sent") run.sent++;
    else if (values.status === "unsure") run.unsure++;
    else if (values.status === "failed") run.failed++;
    else run.retry++;
    // The provider asked for time: the rest waits for the next run.
    if (again) return run;
  }
  run.gate = gate(await whatsappSettings());
  return run;
}

/**
 * Changes the settings at the version read, trying again when somebody saved in between. Opening (both the switch and
 * preview off) starts a new `live_since`, and nothing written before that moment is ever sent. Closing also takes every
 * waiting message out of the queue. The caller checks who is asking.
 */
export async function changeWhatsApp(by: string, change: Partial<WaSettings>): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await readAppConfigRow<unknown>(WHATSAPP_KEY);
    const was = readSettings(row?.value);
    const next = { ...was, ...change };
    const on = !next.stopped && !next.preview;
    next.live_since = on ? (!was.stopped && !was.preview && was.live_since) || new Date().toISOString() : null;
    if (!(await writeAppConfigIf(WHATSAPP_KEY, next, by, row?.updated_at ?? null))) continue;
    await recordConfigChange({ key: WHATSAPP_KEY, by, screen: "/aisha/outbox", before: row?.value ?? null, after: next });
    // The switch is already saved and holds by itself; this only makes the log say so at once.
    await tidy(next).catch((e) => console.warn("[whatsapp] waiting messages not marked yet:", why(e)));
    return;
  }
  throw new Error("Somebody else is saving these settings. Try again.");
}

/** The newest messages, for the log. Throws when it cannot be read (outboxMissing says whether the SQL is still to run). */
export function listOutbox(status?: WaStatus): Promise<WaRow[]> {
  return dbSelect<WaRow>(WHATSAPP_OUTBOX_TABLE, `select=*${status ? `&status=${eq(status)}` : ""}&order=id.desc&limit=200`);
}
