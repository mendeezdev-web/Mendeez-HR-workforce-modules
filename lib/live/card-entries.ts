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
// CARDS: the payment cards are set up by name (a nickname and the last 4 digits; no full card number is ever kept) in
// the same document. Once a card exists, every new top-up or spend is entered on one card, so each card has its own
// balance. An entry on a card always counts; the sheet rule above applies only to entries with no card (those made
// before cards were set up), because the sheet is not tied to a card.
// Server-only.

import { CARD_ENTRIES_KEY, ISO_DATE_STRICT_RE, READ_ONLY_ROLES } from "@/lib/constants";
import type { CardEntriesDoc, CardEntry, PayCard, ReviewAction } from "@/lib/types";
import { canOpen, decidesFinance, person, shopLock } from "@/lib/access";
import { samePerson } from "@/lib/powers";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";

/** The e-commerce team enters top-ups and spends. A shop-locked login never does, nor head office (read across, never enters). */
export const canEnterCard = (email: string) => !shopLock(email) && canOpen(email, "ecom") && !READ_ONLY_ROLES.has(person(email)?.role || "");
/** Finance reviews the entries. The read-only head-office role and the tech logins open finance pages but decide nothing. */
export const canReviewCard = (email: string) => decidesFinance(email);
/** Entered or changed by this person, so somebody else reviews it. An old entry kept only the name. */
export const isOwnEntry = (e: Pick<CardEntry, "by" | "edited_by" | "makers">, email: string) => {
  const name = person(email)?.name || email;
  return e.makers ? e.makers.some((m) => samePerson(m, email)) : e.by === name || e.edited_by === name;
};
/** The payment cards are set up by the people who enter on them, and by finance. */
export const canManageCards = (email: string) => canEnterCard(email) || canReviewCard(email);

/** A card as it is written on the page: the nickname and the last 4 digits. */
export const cardLabel = (c: Pick<PayCard, "name" | "card4">) => `${c.name} ••${c.card4}`;
/** The cards still in use. */
export const activeCards = (cards: PayCard[]) => cards.filter((c) => !c.deleted_at);

export class EntryConflict extends Error {}

export const isDay = (s: unknown) => {
  if (!ISO_DATE_STRICT_RE.test(String(s))) return false;
  const d = new Date(String(s) + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Keeps only well-formed entries, so a hand edit of the document can never break the ledger.
function clean(raw: unknown): CardEntry[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as CardEntriesDoc).entries) ? (raw as CardEntriesDoc).entries : [];
  return list.filter((e): e is CardEntry =>
    !!e && typeof e === "object" && typeof e.id === "string" && isDay(e.d) && (e.kind === "charge" || e.kind === "topup") &&
    Number.isFinite(Number(e.usd)) && Number(e.usd) > 0,
  ).map((e) => ({ ...e, card: typeof e.card === "string" && e.card ? e.card : undefined, usd: Number(e.usd), pkr: e.pkr == null ? null : Number(e.pkr), desc: String(e.desc ?? ""), note: String(e.note ?? "") }));
}

function cleanCards(raw: unknown): PayCard[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as CardEntriesDoc).cards) ? (raw as CardEntriesDoc).cards! : [];
  return list.filter((c): c is PayCard => !!c && typeof c === "object" && typeof c.id === "string" && !!c.id && typeof c.name === "string" && !!c.name && /^\d{4}$/.test(String(c.card4)));
}

export async function readEntries(): Promise<{ entries: CardEntry[]; cards: PayCard[]; stamp: string | null }> {
  const row = await readAppConfigRow<CardEntriesDoc>(CARD_ENTRIES_KEY);
  return { entries: clean(row?.value), cards: cleanCards(row?.value), stamp: row?.updated_at ?? null };
}

/** Entries still counting (not deleted), oldest first. */
export const live = (entries: CardEntry[]) =>
  entries.filter((e) => !e.deleted_at).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.at < b.at ? -1 : 1));

/** What a person typed, checked. Returns the fields to store, or an error to show. */
export function checkInput(form: { kind: string; d: string; desc: string; usd: string; pkr: string; note: string; card?: string }, today: string, cards: PayCard[] = []):
  { ok: EntryFields } | { error: string } {
  const kind = form.kind === "topup" ? "topup" : form.kind === "charge" ? "charge" : null;
  if (!kind) return { error: "Choose top-up or spend." };
  // once a card is set up, every entry is on one of the cards in use
  const inUse = activeCards(cards);
  let card: string | undefined;
  if (inUse.length) {
    if (!form.card) return { error: "Choose the card." };
    if (!inUse.some((c) => c.id === form.card)) return { error: "That card is not in the list any more. Choose another." };
    card = form.card;
  }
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
  return { ok: { kind, d: form.d, desc: kind === "topup" ? desc : desc.toUpperCase(), usd: r2(usd), pkr, note: text(form.note, 200), card } };
}

/** What a person types for one entry. */
export type EntryFields = Pick<CardEntry, "kind" | "d" | "desc" | "usd" | "pkr" | "note" | "card">;

// Read, change, save only if nobody saved in between. The cards live in the same document and are carried over.
async function change(by: string, fn: (entries: CardEntry[], cards: PayCard[]) => CardEntry[] | string): Promise<void> {
  const { entries, cards, stamp } = await readEntries();
  const next = fn(entries, cards);
  if (typeof next === "string") throw new Error(next);
  const saved = await writeAppConfigIf<CardEntriesDoc>(CARD_ENTRIES_KEY, { entries: next, cards }, by, stamp);
  if (!saved) throw new EntryConflict("Someone else saved a card entry at the same moment. Nothing was changed; try again.");
}

async function changeCards(by: string, fn: (cards: PayCard[], entries: CardEntry[]) => PayCard[] | string): Promise<void> {
  const { entries, cards, stamp } = await readEntries();
  const next = fn(cards, entries);
  if (typeof next === "string") throw new Error(next);
  const saved = await writeAppConfigIf<CardEntriesDoc>(CARD_ENTRIES_KEY, { entries, cards: next }, by, stamp);
  if (!saved) throw new EntryConflict("Someone else saved at the same moment. Nothing was changed; try again.");
}

/** A card's nickname and last 4 digits, checked. */
export function checkCard(form: { name: string; card4: string }): { ok: { name: string; card4: string } } | { error: string } {
  const name = text(form.name, 40);
  if (!name) return { error: "Give the card a name, for example Meta ads card." };
  const card4 = String(form.card4 ?? "").replace(/\s/g, "");
  if (!/^\d{4}$/.test(card4)) return { error: "Type the last 4 digits of the card number, and only those 4." };
  return { ok: { name, card4 } };
}

const sameCard = (a: Pick<PayCard, "name" | "card4">, b: Pick<PayCard, "name" | "card4">) => a.card4 === b.card4 && a.name.toLowerCase() === b.name.toLowerCase();

export async function addCard(fields: { name: string; card4: string }, by: string): Promise<string> {
  const id = `PC-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`;
  await changeCards(by, (cards) => {
    if (activeCards(cards).some((c) => sameCard(c, fields))) return `${cardLabel(fields)} is already in the list.`;
    if (activeCards(cards).length >= 30) return "30 cards at most. Remove one that is no longer used.";
    return [...cards, { id, ...fields, by, at: now() }];
  });
  return id;
}

export async function editCard(id: string, fields: { name: string; card4: string }, by: string): Promise<void> {
  await changeCards(by, (cards) => {
    const c = cards.find((x) => x.id === id);
    if (!c || c.deleted_at) return "That card is not in the list any more.";
    if (activeCards(cards).some((x) => x.id !== id && sameCard(x, fields))) return `${cardLabel(fields)} is already in the list.`;
    return cards.map((x) => (x.id === id ? { ...x, ...fields, edited_by: by, edited_at: now() } : x));
  });
}

/** Removes a card from the list. Refused while entries still count on it, so no balance disappears. */
export async function deleteCard(id: string, by: string): Promise<void> {
  await changeCards(by, (cards, entries) => {
    const c = cards.find((x) => x.id === id);
    if (!c || c.deleted_at) return "That card is not in the list any more.";
    const used = live(entries).filter((e) => e.card === id).length;
    if (used) return `${cardLabel(c)} has ${used} ${used === 1 ? "entry" : "entries"} on it. Move or delete them first.`;
    return cards.map((x) => (x.id === id ? { ...x, deleted_by: by, deleted_at: now() } : x));
  });
}

const find = (entries: CardEntry[], id: string) => entries.find((e) => e.id === id) || null;
const now = () => new Date().toISOString();

export async function addEntry(fields: EntryFields, by: string, confirmDouble: boolean, email: string): Promise<string> {
  const id = `CE-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`;
  await change(by, (entries) => {
    const twin = live(entries).find((e) => e.kind === fields.kind && e.d === fields.d && e.usd === fields.usd && e.desc === fields.desc && (e.card ?? "") === (fields.card ?? ""));
    if (twin && !confirmDouble) return `The same ${fields.kind === "topup" ? "top-up" : "spend"} (${fields.d}, $${fields.usd}) is already entered as ${twin.id}. Tick "save anyway" only if it really is a second one.`;
    return [...entries, { id, ...fields, by, makers: [email], at: now() }];
  });
  return id;
}

export async function editEntry(id: string, fields: EntryFields, by: string, email: string): Promise<void> {
  await change(by, (entries) => {
    const e = find(entries, id);
    if (!e || e.deleted_at) return "That entry is not there any more.";
    if (e.reviewed_at) return "Finance has reviewed this entry, so it is locked. Ask finance to reopen it.";
    return entries.map((x) => (x.id === id ? { ...x, ...fields, edited_by: by, edited_at: now(), ...(x.makers ? { makers: [...new Set([...x.makers, email])] } : {}), query: undefined, query_by: undefined } : x));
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

/** Marks entries reviewed, reopens them or sends them back. The person's own entries are left alone; `own` counts them. */
export async function reviewEntry(ids: string[], action: ReviewAction, by: string, email: string, question = ""): Promise<{ n: number; own: number }> {
  const want = new Set(ids);
  let n = 0, own = 0;
  const q = text(question, 200);
  if (action === "query" && !q) throw new Error("Write the question for the e-commerce team.");
  await change(by, (entries) => {
    const out = entries.map((x) => {
      if (!want.has(x.id) || x.deleted_at) return x;
      if (isOwnEntry(x, email)) { own++; return x; }
      if (action === "review" && !x.reviewed_at) { n++; return { ...x, reviewed_by: by, reviewed_at: now(), query: undefined, query_by: undefined }; }
      if (action === "reopen" && x.reviewed_at) { n++; return { ...x, reviewed_by: undefined, reviewed_at: undefined }; }
      if (action === "query" && !x.reviewed_at) { n++; return { ...x, query: q, query_by: by }; }
      return x;
    });
    return n ? out : own ? "You entered or changed this, so somebody else in finance reviews it." : "Nothing to change: the entry is already in that state.";
  });
  return { n, own };
}
