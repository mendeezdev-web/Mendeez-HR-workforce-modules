// Replies that come in on WhatsApp. A reply that quotes one of our messages, from the number it was sent to, is put with
// the question or task that message was about. Every other one waits on the review list. The text is only stored and
// shown: it answers nothing, closes nothing and is given to nothing that acts on it.
import { createHash } from "node:crypto";
import { WHATSAPP_LIMITS, WHATSAPP_OUTBOX_TABLE, WHATSAPP_REPLIES_TABLE } from "@/lib/constants";
import type { WaAbout, WaInbound, WaReply, WaRow } from "@/lib/types";
import { dbInsertIgnore, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { saveInbound } from "@/lib/records/aisha";
import { outboxMissing } from "@/lib/whatsapp/outbox";

/**
 * Saves one reply. False when this delivery was saved before: the provider's message number is the key, so a repeated or
 * replayed delivery adds nothing. Throws when it cannot be saved, so the provider delivers it again.
 */
export async function saveReply(m: WaInbound): Promise<boolean> {
  const from = m.from.replace(/\D/g, "").slice(0, 20);
  if (!from) return false;
  // Without a number of its own the message is known by its content, so a replay still finds the first copy.
  const id = m.id || "sha-" + createHash("sha256").update(JSON.stringify([from, m.at, m.text])).digest("hex");
  const quoted = m.quoted ? await dbSelect<WaRow>(WHATSAPP_OUTBOX_TABLE, `select=*&provider_id=${eq(m.quoted)}&limit=1`) : [];
  const ours = quoted[0]?.about_id && !quoted[0].is_group && quoted[0].recipient === from ? quoted[0] : null;
  const clean = (s: string, max: number) => s.replace(/\u0000/g, "").trim().slice(0, max);
  const added = await dbInsertIgnore<WaReply>(
    WHATSAPP_REPLIES_TABLE,
    [{ id, from_number: from, from_name: clean(m.name, 80), body: clean(m.text, WHATSAPP_LIMITS.chars), outbox_id: quoted[0]?.id ?? null, about_kind: ours?.about_kind ?? "", about_id: ours?.about_id ?? "" }],
    "id",
  );
  return added.length > 0;
}

/** Replies nobody has placed yet, newest first. */
export function repliesToReview(): Promise<WaReply[]> {
  return dbSelect<WaReply>(WHATSAPP_REPLIES_TABLE, "select=*&about_id=eq.&reviewed_at=is.null&order=received_at.desc&limit=100");
}

/** Takes a reply off the review list: put with a question or task, or only marked as seen. */
export async function reviewReply(id: string, by: string, about: WaAbout | null): Promise<boolean> {
  const rows = await dbUpdate<WaReply>(WHATSAPP_REPLIES_TABLE, `id=${eq(id)}&about_id=eq.&reviewed_at=is.null`, { reviewed_at: new Date().toISOString(), reviewed_by: by, ...(about ? { about_kind: about.kind, about_id: about.id } : {}) });
  return rows.length === 1;
}

/** The replies kept with one task, or with every question. None before 0029 is run. Null when they cannot be read, so the page can say so. */
export async function repliesAbout(kind: WaAbout["kind"], id?: string): Promise<WaReply[] | null> {
  try {
    return await dbSelect<WaReply>(WHATSAPP_REPLIES_TABLE, `select=*&about_kind=${eq(kind)}${id ? `&about_id=${eq(id)}` : ""}&order=received_at.asc&limit=1000`);
  } catch (e) {
    return outboxMissing(e) ? [] : null;
  }
}

/**
 * One incoming message from the webhook: kept with the replies, and on the Aisha page as before. Throws when it could not
 * be kept at all, so the provider delivers it again.
 */
export async function receiveReply(m: WaInbound): Promise<void> {
  // null: the reply table is not there yet (0029 not run), so the Aisha page is the only place to keep it
  const added = await saveReply(m).catch((e) => {
    if (outboxMissing(e)) return null;
    throw e;
  });
  if (added === false) return;
  try {
    await saveInbound(m);
  } catch (e) {
    if (added === null) throw e;
    console.warn("[whatsapp] reply kept, but not shown on the Aisha page:", e instanceof Error ? e.message.slice(0, 120) : "failed");
  }
}
