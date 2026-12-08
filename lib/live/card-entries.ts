// Dollar-card entries typed by the e-commerce team (top-ups and spends), reviewed by finance.
//
// WHO: the e-commerce team adds, edits and deletes entries on the E-com Card Balances tab. Finance does not enter; it
// reviews: marks an entry reviewed, or raises a query the e-com team answers by editing. A reviewed entry is locked
// for the e-com team; finance can reopen it.
// STORE: one app_config document, key "card_entries" ({ entries: [...] }). Saves use the document's updated_at as a
// version stamp, so two people saving at once never overwrite each other (the second is told to try again).
// Deleted entries are kept, marked deleted, so finance can see what was removed and by whom.
// HOW THEY MEET THE SHEET: finance's sheet upload (card-ledger.ts) is the history up to its last date. Entries dated
// after that date are added to the ledger and move the balance; entries on or before it are shown as covered by the
// sheet and not counted, so nothing is counted twice.
// Server-only.

import { canOpen, person, shopLock } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";

export const CARD_ENTRIES_KEY = "card_entries";

/** The e-commerce team enters top-ups and spends. A shop-locked login never does, nor head office (read across, never enters). */
export const canEnterCard = (email: string) => !shopLock(email) && canOpen(email, "ecom") && person(email)?.role !== "head_read";
/** Finance reviews the entries. */
export const canReviewCard = (email: string) => !shopLock(email) && canOpen(email, "finance");

export type EntryKind = "charge" | "topup";
export type CardEntry = {
  id: string;
  d: string; // YYYY-MM-DD
  kind: EntryKind;
  desc: string; // charges: the merchant as it shows on the card; top-ups: who it was bought through is NOT kept, so "" or a short note
  usd: number; // dollars charged, or dollars received on a top-up
  pkr: number | null; // top-ups only: rupees paid, commission included
  note: string;
  by: string;
  at: string;
  edited_by?: string;
  edited_at?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  query?: string; // finance's open question; cleared when the entry is edited or reviewed
  query_by?: string;
  deleted_by?: string;
  deleted_at?: string;
};
type Doc = { entries: CardEntry[] };

export class EntryConflict extends Error {}

const DATE = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
export const isDay = (s: unknown) => {
  if (!DATE.test(String(s))) return false;
  const d = new Date(String(s) + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Keeps only well-formed entries, so a hand edit of the document can never break the ledger.
function clean(raw: unknown): CardEntry[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as Doc).entries) ? (raw as Doc).entries : [];
  return list.filter((e): e is CardEntry =>
    !!e && typeof e === "object" && typeof e.id === "string" && isDay(e.d) && (e.kind === "charge" || e.kind === "topup") &&
    Number.isFinite(Number(e.usd)) && Number(e.usd) > 0,
  ).map((e) => ({ ...e, usd: Number(e.usd), pkr: e.pkr == null ? null : Number(e.pkr), desc: String(e.desc ?? ""), note: String(e.note ?? "") }));
}

export async function readEntries(): Promise<{ entries: CardEntry[]; stamp: string | null }> {
  const row = await readAppConfigRow<Doc>(CARD_ENTRIES_KEY);
  return { entries: clean(row?.value), stamp: row?.updated_at ?? null };
}

/** Entries still counting (not deleted), oldest first. */
export const live = (entries: CardEntry[]) =>
  entries.filter((e) => !e.deleted_at).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.at < b.at ? -1 : 1));

/** What a person typed, checked. Returns the fields to store, or an error to show. */
export function checkInput(form: { kind: string; d: string; desc: string; usd: string; pkr: string; note: string }, today: string):
  { ok: Pick<CardEntry, "kind" | "d" | "desc" | "usd" | "pkr" | "note"> } | { error: string } {
  const kind = form.kind === "topup" ? "topup" : form.kind === "charge" ? "charge" : null;
  if (!kind) return { error: "Choose top-up or spend." };
  if (!isDay(form.d)) return { error: "The date is not a real date." };
  if (form.d > today) return { error: "The date is in the future." };
  if (form.d < "2020-01-01") return { error: "The date is too far back." };
  const usd = Number(String(form.usd).replace(/[,$\s]/g, ""));
  if (!Number.isFinite(usd) || usd <= 0) return { error: "The dollar amount must be a number above 0." };
  if (usd > (kind === "topup" ? 1_000_000 : 100_000)) return { error: "The dollar amount is too large. Check it." };
  const desc = text(form.desc, 80);
  if (kind === "charge" && !desc) return { error: "Write what the spend was for (the merchant on the card, e.g. Facebook ads)." };
  let pkr: number | null = null;
  if (kind === "topup") {
    const p = String(form.pkr).replace(/[,\s]/g, "").replace(/^rs\.?/i, "");
    if (p !== "") {
      const n = Number(p);
      if (!Number.isFinite(n) || n <= 0 || n > 500_000_000) return { error: "The rupees paid must be a plain number above 0." };
      pkr = Math.round(n);
    }
  }
  return { ok: { kind, d: form.d, desc: kind === "topup" ? desc : desc.toUpperCase(), usd: r2(usd), pkr, note: text(form.note, 200) } };
}

// Read, change, save only if nobody saved in between.
async function change(by: string, fn: (entries: CardEntry[]) => CardEntry[] | string): Promise<void> {
  const { entries, stamp } = await readEntries();
  const next = fn(entries);
  if (typeof next === "string") throw new Error(next);
  const saved = await writeAppConfigIf<Doc>(CARD_ENTRIES_KEY, { entries: next }, by, stamp);
  if (!saved) throw new EntryConflict("Someone else saved a card entry at the same moment. Nothing was changed; try again.");
}

const find = (entries: CardEntry[], id: string) => entries.find((e) => e.id === id) || null;
const now = () => new Date().toISOString();

export async function addEntry(fields: Pick<CardEntry, "kind" | "d" | "desc" | "usd" | "pkr" | "note">, by: string, confirmDouble: boolean): Promise<string> {
  const id = `CE-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`;
  await change(by, (entries) => {
    const twin = live(entries).find((e) => e.kind === fields.kind && e.d === fields.d && e.usd === fields.usd && e.desc === fields.desc);
    if (twin && !confirmDouble) return `The same ${fields.kind === "topup" ? "top-up" : "spend"} (${fields.d}, $${fields.usd}) is already entered as ${twin.id}. Tick "save anyway" only if it really is a second one.`;
    return [...entries, { id, ...fields, by, at: now() }];
  });
  return id;
}

export async function editEntry(id: string, fields: Pick<CardEntry, "kind" | "d" | "desc" | "usd" | "pkr" | "note">, by: string): Promise<void> {
  await change(by, (entries) => {
    const e = find(entries, id);
    if (!e || e.deleted_at) return "That entry is not there any more.";
    if (e.reviewed_at) return "Finance has reviewed this entry, so it is locked. Ask finance to reopen it.";
    return entries.map((x) => (x.id === id ? { ...x, ...fields, edited_by: by, edited_at: now(), query: undefined, query_by: undefined } : x));
  });
}

export async function deleteEntry(id: string, by: string): Promise<void> {
  await change(by, (entries) => {
    const e = find(entries, id);
    if (!e || e.deleted_at) return "That entry is not there any more.";
    if (e.reviewed_at) return "Finance has reviewed this entry, so it is locked. Ask finance to reopen it.";
    return entries.map((x) => (x.id === id ? { ...x, deleted_by: by, deleted_at: now() } : x));
  });
}

export type ReviewAction = "review" | "reopen" | "query";
export async function reviewEntry(ids: string[], action: ReviewAction, by: string, question = ""): Promise<number> {
  const want = new Set(ids);
  let n = 0;
  const q = text(question, 200);
  if (action === "query" && !q) throw new Error("Write the question for the e-commerce team.");
  await change(by, (entries) => {
    const out = entries.map((x) => {
      if (!want.has(x.id) || x.deleted_at) return x;
      if (action === "review" && !x.reviewed_at) { n++; return { ...x, reviewed_by: by, reviewed_at: now(), query: undefined, query_by: undefined }; }
      if (action === "reopen" && x.reviewed_at) { n++; return { ...x, reviewed_by: undefined, reviewed_at: undefined }; }
      if (action === "query" && !x.reviewed_at) { n++; return { ...x, query: q, query_by: by }; }
      return x;
    });
    return n ? out : "Nothing to change: the entry is already in that state.";
  });
  return n;
}
