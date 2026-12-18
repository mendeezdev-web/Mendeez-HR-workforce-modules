// Feedback from every login (app/feedback): what is wrong, ideas, questions. One app_config document per month
// (FEEDBACK_KEY + "YYYY-MM"), keyed by entry id. Everyone reads their own; admins (the Users screen) read all and set a
// status and a reply. Writes check that nobody saved in between and retry once. Server-only.
import { FEEDBACK_KEY, FEEDBACK_KINDS, FEEDBACK_MONTHS, FEEDBACK_SHOTS_MAX, FEEDBACK_STATUSES } from "@/lib/constants";
import type { Feedback, FeedbackKind, FeedbackMonth, FeedbackStatus } from "@/lib/types";
import { createHmac, randomBytes } from "node:crypto";
import { canOpen } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { monthStart, pktToday } from "@/lib/services/dates";

export const isFeedbackKind = (k: string): k is FeedbackKind => FEEDBACK_KINDS.some((x) => x.key === k);
export const isFeedbackStatus = (k: string): k is FeedbackStatus => FEEDBACK_STATUSES.some((x) => x.key === k);

/** Who reads every person's feedback and answers it: people with the Users screen. */
export const readsAllFeedback = (email: string) => canOpen(email, "users");

// Screenshots live in the private storage bucket under feedback/<month>/<owner>/<random>.jpg. <owner> is a keyed hash
// of the sender's email, so a sent path can only be one's own upload, and only its owner or an admin may open it.
const owner = (email: string) => createHmac("sha256", process.env.AUTH_SECRET || "mendeez-feedback").update(email.toLowerCase()).digest("hex").slice(0, 20);
const SHOT_PATH = /^feedback\/\d{4}-\d{2}\/([a-f0-9]{20})\/[a-f0-9]{16}\.jpg$/;

/** A fresh storage path for a screenshot `email` is uploading. */
export const newShotPath = (email: string) => `feedback/${pktToday().slice(0, 7)}/${owner(email)}/${randomBytes(8).toString("hex")}.jpg`;

/** Whether `email` may open the screenshot at `path`: their own, or any for an admin. */
export function mayOpenShot(email: string, path: string): boolean {
  const m = SHOT_PATH.exec(path);
  return !!m && (m[1] === owner(email) || readsAllFeedback(email));
}

/** The screenshot paths from a sent form that really are `email`'s own uploads, at most FEEDBACK_SHOTS_MAX. */
export function ownShots(email: string, raw: string): string[] {
  const mine = owner(email);
  const paths = raw.split(",").map((p) => p.trim()).filter((p) => SHOT_PATH.exec(p)?.[1] === mine);
  return [...new Set(paths)].slice(0, FEEDBACK_SHOTS_MAX);
}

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
