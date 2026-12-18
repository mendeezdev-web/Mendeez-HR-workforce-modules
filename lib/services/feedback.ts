// Feedback from every login (app/feedback): what is wrong, ideas, questions. One app_config document per month
// (FEEDBACK_KEY + "YYYY-MM"), keyed by entry id. Everyone reads their own; admins (the Users screen) read all and set a
// status and a reply. Writes check that nobody saved in between and retry once. Server-only.
import { FEEDBACK_KEY, FEEDBACK_KINDS, FEEDBACK_MONTHS, FEEDBACK_STATUSES } from "@/lib/constants";
import type { Feedback, FeedbackKind, FeedbackMonth, FeedbackStatus } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { canOpen } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { monthStart, pktToday } from "@/lib/services/dates";

export const isFeedbackKind = (k: string): k is FeedbackKind => FEEDBACK_KINDS.some((x) => x.key === k);
export const isFeedbackStatus = (k: string): k is FeedbackStatus => FEEDBACK_STATUSES.some((x) => x.key === k);

/** Who reads every person's feedback and answers it: people with the Users screen. */
export const readsAllFeedback = (email: string) => canOpen(email, "users");

const keyOf = (month: string) => FEEDBACK_KEY + month;
const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

function recentMonths(): string[] {
  const today = pktToday();
  return Array.from({ length: FEEDBACK_MONTHS }, (_, i) => monthStart(today, -i).slice(0, 7));
}

/** Feedback of the last FEEDBACK_MONTHS months, newest first; only `email`'s own unless `all`. Throws when unreadable. */
export async function listFeedback(email: string, all: boolean): Promise<Feedback[]> {
  const rows = await Promise.all(recentMonths().map((m) => readAppConfigRow<FeedbackMonth>(keyOf(m))));
  const me = email.toLowerCase();
  return rows
    .flatMap((r) => Object.values(r?.value || {}))
    .filter((f) => all || f.email.toLowerCase() === me)
    .sort((a, b) => b.at.localeCompare(a.at));
}

async function change(month: string, by: string, edit: (doc: FeedbackMonth) => void) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<FeedbackMonth>(keyOf(month));
    const doc: FeedbackMonth = { ...(row?.value || {}) };
    edit(doc);
    if (await writeAppConfigIf(keyOf(month), doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

export async function addFeedback(entry: Omit<Feedback, "id" | "at" | "status">): Promise<void> {
  const id = randomBytes(6).toString("hex");
  const at = new Date().toISOString();
  // the month of the Pakistan date it was sent on
  await change(pktToday().slice(0, 7), entry.email, (doc) => {
    doc[id] = { ...entry, id, at, status: "new" };
  });
}

/** Sets the status and the reply of one entry (admins). Throws "gone" when it is not there. */
export async function answerFeedback(month: string, id: string, status: FeedbackStatus, reply: string, by: string): Promise<void> {
  if (!isMonth(month)) throw new Error("gone");
  await change(month, by, (doc) => {
    const f = doc[id];
    if (!f) throw new Error("gone");
    const changed = reply !== (f.reply || "");
    doc[id] = { ...f, status, ...(reply ? { reply } : { reply: undefined }), ...(changed ? { reply_by: by, reply_at: new Date().toISOString() } : {}) };
  });
}

/** The month document an entry lives in (from its send time, Pakistan date). */
export const monthOf = (f: Feedback) => new Date(Date.parse(f.at) + 5 * 3_600_000).toISOString().slice(0, 7);
