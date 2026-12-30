// AED card vendors: the people the e-commerce team buys dirham card balance from, each with a card, a commission and a
// running balance. Built from the old dashboard's vendor ledger (doc screenshots, 2026-12-09).
//
// WHO: the e-commerce team adds vendors, top-ups, spends and statement rows (canEnterCard). Finance reviews the rows
// (canReviewCard): marks them reviewed, or raises a query the e-com team answers by editing. A reviewed row is locked.
// STORE: one app_config document, key AED_KEY ({ vendors, rows, rates }). Saves use the row's updated_at as a version
// stamp, so two saves at once never overwrite each other. Deleted vendors and rows are kept, marked deleted.
// RATE: rupees per AED. A top-up with rupees paid sets it (rupees after commission / AED credited); "Adjust rate" sets
// it by hand from a date. A row is valued at the rate in force on its date. A statement has no rupees column, but its
// top-ups say it in words, "(PKR 500,000 @ 76.5)": that is read when the rupees paid were not typed in (rupeesPaid).
// PRIVACY: only the last 4 digits of a card are stored; a statement's card column is dropped in the browser.
// Server-only.

import { AED_KEY, AED_MAX_ROWS, AED_PER_USD, MERCHANTS } from "@/lib/constants";
import type { AedDoc, AedLine, AedPlatform, AedRate, AedRow, AedVendor, AedVendorSummary, ReviewAction } from "@/lib/types";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { isDay, isOwnEntry } from "@/lib/live/card-entries";

export class AedConflict extends Error {}

const r2 = (x: number) => Math.round(x * 100) / 100;
const text = (v: unknown, max: number) => String(v ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown) => Number(String(v ?? "").replace(/[,\s]/g, "").replace(/^(aed|rs\.?|pkr)/i, ""));
const now = () => new Date().toISOString();
const newId = (p: string) => `${p}-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 46656).toString(36).toUpperCase().padStart(3, "0")}`;
export const toUsd = (aed: number) => r2(aed / AED_PER_USD);

// Keeps only well-formed records, so a hand edit of the document can never break the page.
function clean(raw: unknown): AedDoc {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<AedDoc>;
  const vendors = (Array.isArray(v.vendors) ? v.vendors : []).filter((x): x is AedVendor => !!x && typeof x.id === "string" && typeof x.name === "string")
    .map((x) => ({ ...x, commission_pct: Number(x.commission_pct) || 0, opening_aed: Number(x.opening_aed) || 0, card4: String(x.card4 || ""), note: String(x.note || "") }));
  const rows = (Array.isArray(v.rows) ? v.rows : []).filter((x): x is AedRow =>
    !!x && typeof x.id === "string" && typeof x.vendor === "string" && isDay(x.d) && (x.kind === "credit" || x.kind === "debit") && Number(x.aed) > 0,
  ).map((x) => ({ ...x, aed: Number(x.aed), pkr: x.pkr == null ? null : Number(x.pkr), desc: String(x.desc || ""), ref: String(x.ref || ""), note: String(x.note || ""), src: x.src === "statement" ? "statement" as const : "typed" as const }));
  const rates = (Array.isArray(v.rates) ? v.rates : []).filter((x): x is AedRate => !!x && typeof x.vendor === "string" && isDay(x.d) && Number(x.rate) > 0);
  return { vendors, rows, rates };
}

export async function readAed(): Promise<{ doc: AedDoc; stamp: string | null }> {
  const row = await readAppConfigRow<AedDoc>(AED_KEY);
  return { doc: clean(row?.value), stamp: row?.updated_at ?? null };
}

// Read, change, save only if nobody saved in between. fn returns the new document, or a message to show.
async function change(by: string, fn: (doc: AedDoc) => AedDoc | string): Promise<void> {
  const { doc, stamp } = await readAed();
  const next = fn(doc);
  if (typeof next === "string") throw new Error(next);
  if (next.rows.length > AED_MAX_ROWS) throw new Error("The AED ledger is full. Ask the developer to move old rows out.");
  const saved = await writeAppConfigIf<AedDoc>(AED_KEY, next, by, stamp);
  if (!saved) throw new AedConflict("Someone else saved at the same moment. Nothing was changed; try again.");
}

const liveVendor = (doc: AedDoc, id: string) => doc.vendors.find((v) => v.id === id && !v.deleted_at) || null;
const liveRows = (rows: AedRow[]) => rows.filter((r) => !r.deleted_at);

// ---------- input checks ----------

export type VendorInput = { name: string; commission: string; card: string; opening: string; note: string };
export function checkVendor(f: VendorInput): { ok: Pick<AedVendor, "name" | "commission_pct" | "card4" | "opening_aed" | "note"> } | { error: string } {
  const name = text(f.name, 60);
  if (name.length < 2) return { error: "Write the vendor's name." };
  const commission = f.commission.trim() === "" ? 0 : num(f.commission);
  if (!Number.isFinite(commission) || commission < 0 || commission > 30) return { error: "Commission is a percent from 0 to 30." };
  const digits = String(f.card || "").replace(/\D/g, "");
  if (digits && digits.length < 4) return { error: "Give at least the last 4 digits of the card, or leave it empty." };
  const opening = f.opening.trim() === "" ? 0 : num(f.opening);
  if (!Number.isFinite(opening) || Math.abs(opening) > 10_000_000) return { error: "The previous balance must be a number of dirhams." };
  return { ok: { name, commission_pct: r2(commission), card4: digits.slice(-4), opening_aed: r2(opening), note: text(f.note, 200) } };
}

export type RowInput = { kind: string; d: string; desc: string; aed: string; ref: string; pkr: string; note: string };
export function checkRow(f: RowInput, today: string): { ok: Pick<AedRow, "kind" | "d" | "desc" | "aed" | "ref" | "pkr" | "note"> } | { error: string } {
  const kind = f.kind === "credit" ? "credit" : f.kind === "debit" ? "debit" : null;
  if (!kind) return { error: "Choose top-up or spend." };
  if (!isDay(f.d)) return { error: "The date is not a real date." };
  if (f.d > today) return { error: "The date is in the future." };
  if (f.d < "2020-01-01") return { error: "The date is too far back." };
  const aed = num(f.aed);
  if (!Number.isFinite(aed) || aed <= 0 || aed > 5_000_000) return { error: "The AED amount must be a number above 0." };
  const desc = text(f.desc, 80);
  if (kind === "debit" && !desc) return { error: "Write what the spend was for (e.g. Facebook ads)." };
  let pkr: number | null = null;
  if (kind === "credit" && String(f.pkr || "").trim() !== "") {
    const n = num(f.pkr);
    if (!Number.isFinite(n) || n <= 0 || n > 500_000_000) return { error: "The rupees paid must be a plain number above 0." };
    pkr = Math.round(n);
  }
  return { ok: { kind, d: f.d, desc: desc || (kind === "credit" ? "Top-up" : ""), aed: r2(aed), ref: text(f.ref, 40), pkr, note: text(f.note, 200) } };
}

// ---------- writes ----------

export async function addVendor(fields: Pick<AedVendor, "name" | "commission_pct" | "card4" | "opening_aed" | "note">, by: string): Promise<string> {
  const id = newId("AV");
  await change(by, (doc) => {
    if (doc.vendors.some((v) => !v.deleted_at && v.name.toLowerCase() === fields.name.toLowerCase())) return `A vendor called ${fields.name} is already there.`;
    return { ...doc, vendors: [...doc.vendors, { id, ...fields, by, at: now() }] };
  });
  return id;
}

export async function editVendor(id: string, fields: Pick<AedVendor, "name" | "commission_pct" | "card4" | "opening_aed" | "note">, by: string): Promise<void> {
  await change(by, (doc) => {
    if (!liveVendor(doc, id)) return "That vendor is not there any more.";
    if (doc.vendors.some((v) => v.id !== id && !v.deleted_at && v.name.toLowerCase() === fields.name.toLowerCase())) return `A vendor called ${fields.name} is already there.`;
    return { ...doc, vendors: doc.vendors.map((v) => (v.id === id ? { ...v, ...fields, edited_by: by, edited_at: now() } : v)) };
  });
}

/** Hides a vendor. Its rows are kept (marked deleted with it) so finance can still see what was there. */
export async function deleteVendor(id: string, by: string): Promise<void> {
  await change(by, (doc) => {
    if (!liveVendor(doc, id)) return "That vendor is not there any more.";
    const at = now();
    return {
      ...doc,
      vendors: doc.vendors.map((v) => (v.id === id ? { ...v, deleted_by: by, deleted_at: at } : v)),
      rows: doc.rows.map((r) => (r.vendor === id && !r.deleted_at ? { ...r, deleted_by: by, deleted_at: at } : r)),
    };
  });
}

export async function addRow(vendor: string, fields: Pick<AedRow, "kind" | "d" | "desc" | "aed" | "ref" | "pkr" | "note">, by: string, confirmDouble: boolean): Promise<string> {
  const id = newId("AR");
  await change(by, (doc) => {
    if (!liveVendor(doc, vendor)) return "That vendor is not there any more.";
    const twin = liveRows(doc.rows).find((r) => r.vendor === vendor && r.kind === fields.kind && r.d === fields.d && r.aed === fields.aed && (fields.ref ? r.ref === fields.ref : r.desc === fields.desc));
    if (twin && !confirmDouble) return `The same ${fields.kind === "credit" ? "top-up" : "spend"} (${fields.d}, AED ${fields.aed}) is already there as ${twin.id}. Tick "save anyway" only if it really is a second one.`;
    return { ...doc, rows: [...doc.rows, { id, vendor, ...fields, card4: liveVendor(doc, vendor)?.card4 || "", src: "typed", by, at: now() }] };
  });
  return id;
}

export async function editRow(id: string, fields: Pick<AedRow, "kind" | "d" | "desc" | "aed" | "ref" | "pkr" | "note">, by: string): Promise<void> {
  await change(by, (doc) => {
    const r = doc.rows.find((x) => x.id === id);
    if (!r || r.deleted_at) return "That row is not there any more.";
    if (r.reviewed_at) return "Finance has reviewed this row, so it is locked. Ask finance to reopen it.";
    return { ...doc, rows: doc.rows.map((x) => (x.id === id ? { ...x, ...fields, edited_by: by, edited_at: now(), query: undefined, query_by: undefined } : x)) };
  });
}

export async function deleteRow(id: string, by: string): Promise<void> {
  await change(by, (doc) => {
    const r = doc.rows.find((x) => x.id === id);
    if (!r || r.deleted_at) return "That row is not there any more.";
    if (r.reviewed_at) return "Finance has reviewed this row, so it is locked. Ask finance to reopen it.";
    return { ...doc, rows: doc.rows.map((x) => (x.id === id ? { ...x, deleted_by: by, deleted_at: now() } : x)) };
  });
}

export async function setRate(vendor: string, d: string, rate: number, by: string): Promise<void> {
  await change(by, (doc) => {
    if (!liveVendor(doc, vendor)) return "That vendor is not there any more.";
    const rates = doc.rates.filter((x) => !(x.vendor === vendor && x.d === d));
    return { ...doc, rates: [...rates, { vendor, d, rate: r2(rate), by, at: now() }] };
  });
}

export type StatementLine = { d: string; desc: string; ref: string; card4: string; debit: number; credit: number };

/** Adds statement lines to a vendor. A line already there (same day, kind, amount and tracking id or description) is
 *  skipped, so the same statement can be uploaded again safely. Returns how many were added and skipped. */
export async function importStatement(vendor: string, lines: StatementLine[], by: string, today: string): Promise<{ added: number; skipped: number; refused: number }> {
  let added = 0;
  let skipped = 0;
  let refused = 0;
  await change(by, (doc) => {
    if (!liveVendor(doc, vendor)) return "That vendor is not there any more.";
    const have = new Set(liveRows(doc.rows).filter((r) => r.vendor === vendor).map((r) => `${r.d}|${r.kind}|${r.aed}|${r.ref || r.desc.toUpperCase()}`));
    const at = now();
    const fresh: AedRow[] = [];
    for (const l of lines) {
      const kind = l.credit > 0 ? "credit" : l.debit > 0 ? "debit" : null;
      const aed = r2(kind === "credit" ? l.credit : l.debit);
      const desc = text(l.desc, 80);
      if (!kind || !isDay(l.d) || l.d > today || !(aed > 0) || aed > 5_000_000) { refused++; continue; }
      const ref = text(l.ref, 40);
      const key = `${l.d}|${kind}|${aed}|${ref || desc.toUpperCase()}`;
      if (have.has(key)) { skipped++; continue; }
      have.add(key);
      const card4 = String(l.card4 || "").replace(/\D/g, "").slice(-4);
      fresh.push({ id: newId("AR"), vendor, d: l.d, kind, desc: desc || (kind === "credit" ? "Top-up" : "Spend"), aed, ref, card4, pkr: null, src: "statement", note: "", by, at });
      added++;
    }
    if (!fresh.length) return lines.length ? `Nothing new: ${skipped} line${skipped === 1 ? " was" : "s were"} already there${refused ? `, ${refused} could not be read` : ""}.` : "The statement had no lines.";
    return { ...doc, rows: [...doc.rows, ...fresh] };
  });
  return { added, skipped, refused };
}

/** Finance's decision on rows. A row this person entered, uploaded or changed is left for somebody else, as on the card entries. */
export async function reviewRows(ids: string[], action: ReviewAction, by: string, email: string, question = ""): Promise<{ n: number; own: number }> {
  const want = new Set(ids);
  const q = text(question, 200);
  if (action === "query" && !q) throw new Error("Write the question for the e-commerce team.");
  let n = 0;
  let own = 0;
  await change(by, (doc) => {
    n = own = 0;
    const rows = doc.rows.map((x) => {
      if (!want.has(x.id) || x.deleted_at) return x;
      if (isOwnEntry(x, email)) { own++; return x; }
      if (action === "review" && !x.reviewed_at) { n++; return { ...x, reviewed_by: by, reviewed_at: now(), query: undefined, query_by: undefined }; }
      if (action === "reopen" && x.reviewed_at) { n++; return { ...x, reviewed_by: undefined, reviewed_at: undefined }; }
      if (action === "query" && !x.reviewed_at) { n++; return { ...x, query: q, query_by: by }; }
      return x;
    });
    return n ? { ...doc, rows } : own ? "You entered or changed this, so somebody else in finance reviews it." : "Nothing to change: the row is already in that state.";
  });
  return { n, own };
}

// ---------- the ledger ----------

/** "FACEBK *RR5G5AWS64" -> "Facebook"; unknown merchants keep their own words. */
export function platformOf(desc: string): string {
  const t = desc.toUpperCase();
  const hit = MERCHANTS.find((m) => m.re.test(t));
  if (hit) return hit.label;
  return desc.replace(/[0-9]{5,}/g, "").replace(/\s+/g, " ").trim().slice(0, 50) || "(no description)";
}

const byDate = (a: AedRow, b: AedRow) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.kind !== b.kind ? (a.kind === "credit" ? -1 : 1) : a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

/** The rupees paid for a top-up: what was typed in, or else what its description says, as "(PKR 500,000 @ 76.5)". The
 *  words count only when rupees / rate comes to the dirhams credited (within 1%), so a mistyped line sets no rate. */
export function rupeesPaid(r: Pick<AedRow, "kind" | "pkr" | "desc" | "aed">): number | null {
  if (r.kind !== "credit") return null;
  if (r.pkr) return r.pkr;
  const m = r.desc.match(/PKR\s*([\d,]+(?:\.\d+)?)\s*@\s*(\d+(?:\.\d+)?)/i);
  if (!m) return null;
  const paid = num(m[1]);
  return paid > 0 && Math.abs(paid / Number(m[2]) - r.aed) <= r.aed * 0.01 ? Math.round(paid) : null;
}

/** The rate timeline of one vendor: hand rates and top-ups with rupees paid, oldest first. */
function rateTimeline(vendor: AedVendor, rows: AedRow[], rates: AedRate[]) {
  const points: { d: string; at: string; rate: number }[] = [];
  for (const r of rows) if (r.kind === "credit" && r.pkr) points.push({ d: r.d, at: r.at, rate: r2((r.pkr * (1 - vendor.commission_pct / 100)) / r.aed) });
  for (const x of rates) if (x.vendor === vendor.id) points.push({ d: x.d, at: x.at, rate: x.rate });
  return points.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.at < b.at ? -1 : 1));
}
function rateOn(points: { d: string; rate: number }[], d: string): number | null {
  let hit: number | null = null;
  for (const p of points) {
    if (p.d <= d) hit = p.rate;
    else break;
  }
  return hit ?? points[0]?.rate ?? null; // before the first known rate, the first one is the best guess
}

/** One vendor's ledger, with the lines in [from, to] (either may be ""). */
export function vendorSummary(doc: AedDoc, vendor: AedVendor, from: string, to: string, today: string): AedVendorSummary {
  const rows = liveRows(doc.rows).filter((r) => r.vendor === vendor.id).map((r) => ({ ...r, pkr: rupeesPaid(r) })).sort(byDate);
  const points = rateTimeline(vendor, rows, doc.rates);
  let balance = vendor.opening_aed;
  const all: AedLine[] = rows.map((r) => {
    balance = r2(balance + (r.kind === "credit" ? r.aed : -r.aed));
    const rate = rateOn(points, r.d);
    return {
      ...r,
      balance,
      rate,
      pkr_value: rate == null ? null : Math.round(r.aed * rate),
      after_comm: r.kind === "credit" && r.pkr ? Math.round(r.pkr * (1 - vendor.commission_pct / 100)) : null,
      usd: toUsd(r.aed),
    };
  });
  const inRange = all.filter((l) => (!from || l.d >= from) && (!to || l.d <= to));
  const debits = inRange.filter((l) => l.kind === "debit");
  const credits = inRange.filter((l) => l.kind === "credit");
  const sumPkr = (ls: AedLine[]) => (ls.some((l) => l.pkr_value == null) ? null : ls.reduce((a, l) => a + (l.pkr_value ?? 0), 0));
  const month = today.slice(0, 7);
  const mtdLines = all.filter((l) => l.kind === "debit" && l.d.startsWith(month));
  const mtdNet = r2(all.filter((l) => l.d.startsWith(month)).reduce((a, l) => a + (l.kind === "credit" ? l.aed : -l.aed), 0));
  const plat = new Map<string, AedPlatform>();
  for (const l of debits) {
    const label = platformOf(l.desc);
    const p = plat.get(label) ?? { label, n: 0, aed: 0, pkr: 0 };
    p.n++;
    p.aed = r2(p.aed + l.aed);
    p.pkr = p.pkr == null || l.pkr_value == null ? null : p.pkr + l.pkr_value;
    plat.set(label, p);
  }
  const last = points.at(-1);
  return {
    vendor,
    balance: r2(balance),
    debits: { n: debits.length, aed: r2(debits.reduce((a, l) => a + l.aed, 0)), pkr: sumPkr(debits) },
    credits: {
      n: credits.length,
      aed: r2(credits.reduce((a, l) => a + l.aed, 0)),
      pkr_paid: credits.reduce((a, l) => a + (l.pkr ?? 0), 0),
      after_comm: credits.reduce((a, l) => a + (l.after_comm ?? 0), 0),
      n_paid: credits.filter((l) => l.pkr).length,
    },
    rate: last ? { rate: last.rate, d: last.d } : null,
    mtd: { aed: r2(mtdLines.reduce((a, l) => a + l.aed, 0)), pkr: sumPkr(mtdLines), month, net: mtdNet },
    platforms: [...plat.values()].sort((a, b) => b.aed - a.aed),
    lines: inRange.reverse(),
    open: rows.filter((r) => !r.reviewed_at).length,
    last: rows.at(-1)?.d ?? "",
  };
}

export const liveVendors = (doc: AedDoc) => doc.vendors.filter((v) => !v.deleted_at).sort((a, b) => a.name.localeCompare(b.name));
