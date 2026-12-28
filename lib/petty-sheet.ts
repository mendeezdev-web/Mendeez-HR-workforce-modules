// Petty cash sheet rules (Admin > Petty Cash), with no database or session in them: the rows of an uploaded Excel file
// in, checked lines and plain-words problems out. Also the duplicate checks and the dashboard's totals.
import { PETTY_SHEET_BACK_DAYS, PETTY_SHEET_COLUMNS, PETTY_SHEET_MAX_AMOUNT, PETTY_SHEET_MAX_ROWS, SHOPS } from "@/lib/constants";
import { addDays, isDay } from "@/lib/services/dates";
import type { PettyDraftLine, PettySheet, PettySheetCheck, PettySheetLine, PettySheetStatus } from "@/lib/types";

type Key = (typeof PETTY_SHEET_COLUMNS)[number]["key"];

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");
const clean = (s: string, max = 200) => String(s || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const money = (n: number) => Math.round(n * 100) / 100;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A date cell already comes as YYYY-MM-DD; typed text is read day first (07-12-2026 is 7 December). "" if it is no date. */
export function sheetDate(text: string): string {
  const s = text.trim();
  const pad = (n: string | number) => String(n).padStart(2, "0");
  let day = s;
  let m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/);
  if (m) day = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/^(\d{1,2})[-/. ]([a-z]{3,9})[-/., ]+(\d{4})$/i);
  if (m) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (month >= 0) day = `${m[3]}-${pad(month + 1)}-${pad(m[1])}`;
  }
  // isDay accepts 31 February, so the day must also survive a round trip through the calendar
  return isDay(day) && new Date(day + "T00:00:00Z").toISOString().slice(0, 10) === day ? day : "";
}

export function sheetAmount(text: string): number {
  const s = text.trim().replace(/^(pkr|rs\.?)\s*/i, "").replace(/[,\s]/g, "").replace(/\/-$/, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return money(Number(s));
}

/** A branch typed as a shop's name in any letter case is stored under the shop's own name, so reports add up. */
const branchName = (s: string) => SHOPS.find((x) => norm(x.name) === norm(s))?.name || s;

export const voucherKey = (l: Pick<PettySheetLine, "branch" | "voucher">) => `${norm(l.branch)}|${l.voucher.toUpperCase().replace(/\s+/g, "")}`;

const voucherName = (l: Pick<PettySheetLine, "branch" | "voucher">) => (l.branch ? `${l.voucher} of ${l.branch}` : l.voucher);

/**
 * Only the amount is required. A date, serial number or voucher that is filled in is still checked.
 * `rows[i]` is Excel row i + 1. `today` is YYYY-MM-DD. `typed` rows were entered on the page: they are named "Entry n"
 * and none is skipped, so line n is always entry n.
 */
export function checkPettyRows(rows: string[][], today: string, typed = false): PettySheetCheck {
  const fail = (problem: string): PettySheetCheck => ({ ok: false, problems: [problem], lines: [], total: 0 });
  const labels = PETTY_SHEET_COLUMNS.map((c) => norm(c.label));

  const head = rows.slice(0, 15).findIndex((r) => r.filter((c) => labels.includes(norm(c))).length >= 4);
  if (head < 0) return fail("No header row was found. Use the standard template: download it, fill it in and upload that file.");
  const at = new Map<Key, number>();
  const missing: string[] = [];
  for (const c of PETTY_SHEET_COLUMNS) {
    const i = rows[head].findIndex((h) => norm(h) === norm(c.label));
    if (i < 0) missing.push(c.label);
    else at.set(c.key, i);
  }
  if (missing.length) return fail(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Keep the template's column names.`);

  const problems: string[] = [];
  const lines: PettySheetLine[] = [];
  const word = typed ? "Entry" : "Row";
  const srSeen = new Map<number, number>();
  const voucherSeen = new Map<string, number>();
  const oldest = addDays(today, -PETTY_SHEET_BACK_DAYS);

  for (let i = head + 1; i < rows.length; i++) {
    const get = (k: Key) => clean(rows[i]?.[at.get(k)!] ?? "", k === "description" || k === "remarks" ? 300 : 80);
    // nothing but (perhaps) a serial number, or the sheet's own total line
    if (!typed && PETTY_SHEET_COLUMNS.every((c) => c.key === "sr" || !get(c.key))) continue;
    if (!typed && !get("date") && !get("voucher") && (rows[i] || []).filter((c) => c.trim()).length <= 2 && (rows[i] || []).some((c) => /^\s*(grand\s*)?total\b/i.test(c))) continue;

    const row = typed ? i - head : i + 1;
    const wrong = (what: string) => problems.push(`${word} ${row}: ${what}`);
    const sr = get("sr") ? Number(get("sr")) : lines.length + 1;
    if (!Number.isInteger(sr) || sr < 1) wrong("Sr. No. must be a whole number.");
    else if (get("sr") && srSeen.has(sr)) wrong(`Sr. No. ${sr} is already used on row ${srSeen.get(sr)}.`);
    else if (get("sr")) srSeen.set(sr, row);

    const date = sheetDate(get("date"));
    if (get("date") && !date) wrong(`"${get("date")}" is not a date. Write it as DD-MM-YYYY.`);
    else if (date > today) wrong("Date is in the future.");
    else if (date && date < oldest) wrong(`Date is more than ${PETTY_SHEET_BACK_DAYS} days old.`);

    const amount = sheetAmount(get("amount"));
    if (!(amount > 0)) wrong(get("amount") ? `"${get("amount")}" is not an amount. Write a number above 0.` : "Amount is empty.");
    else if (amount > PETTY_SHEET_MAX_AMOUNT) wrong("Amount is above Rs 10,000,000.");

    const line: PettySheetLine = { sr, date, branch: branchName(get("branch")), category: get("category"), description: get("description"), voucher: get("voucher"), amount: amount > 0 ? amount : 0, requested_by: get("requested_by"), remarks: get("remarks") };
    if (line.voucher) {
      const key = voucherKey(line);
      if (voucherSeen.has(key)) wrong(`Voucher / Bill Number ${voucherName(line)} is already on ${word.toLowerCase()} ${voucherSeen.get(key)}.`);
      else voucherSeen.set(key, row);
    }
    lines.push(line);
    if (lines.length > PETTY_SHEET_MAX_ROWS) return fail(`A sheet may hold ${PETTY_SHEET_MAX_ROWS} lines. Split it into two files.`);
  }
  if (!lines.length) return fail("The sheet has no expense lines under the header row.");
  const total = money(lines.reduce((a, l) => a + l.amount, 0));
  return { ok: !problems.length, problems, lines, total };
}

/** The same rules for entries typed on the page. Line n of the answer is entry n, with its photos. */
export function checkPettyDraft(drafts: PettyDraftLine[], today: string): PettySheetCheck {
  if (!drafts.length) return { ok: false, problems: ["Add at least one entry."], lines: [], total: 0 };
  const rows = drafts.map((d, i) => PETTY_SHEET_COLUMNS.map((c) => (c.key === "sr" ? String(i + 1) : d[c.key])));
  const check = checkPettyRows([PETTY_SHEET_COLUMNS.map((c) => c.label), ...rows], today, true);
  return { ...check, lines: check.lines.map((l, i) => (drafts[i].photos.length ? { ...l, photos: [...new Set(drafts[i].photos)] } : l)) };
}

/** The sheet's photos in order, each with the entry numbers (from 1) it belongs to. */
export function sheetPhotos(lines: Pick<PettySheetLine, "photos">[]): { id: string; entries: number[] }[] {
  const by = new Map<string, number[]>();
  lines.forEach((l, i) => l.photos?.forEach((id) => by.set(id, [...(by.get(id) || []), i + 1])));
  return [...by].map(([id, entries]) => ({ id, entries }));
}

/**
 * What an edit changed, one line each, for the history the approver reads. An entry is matched to the same entry before,
 * then by branch and voucher, then (when a voucher is missing) by its description or amount.
 */
export function pettyChanges(before: PettySheetLine[], after: PettySheetLine[]): string[] {
  const name = (l: PettySheetLine) => (l.voucher ? voucherName(l) : l.description || "Entry with no description");
  const samePhotos = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((id) => b.includes(id));
  const same = (a: PettySheetLine, b: PettySheetLine) => PETTY_SHEET_COLUMNS.every((c) => c.key === "sr" || a[c.key] === b[c.key]) && samePhotos(a.photos, b.photos);
  const old = [...before];
  const pairs = new Map<PettySheetLine, PettySheetLine>();
  const rules: ((was: PettySheetLine, now: PettySheetLine) => boolean)[] = [
    same,
    (was, now) => !!now.voucher && !!was.voucher && voucherKey(was) === voucherKey(now),
    (was, now) => (!was.voucher || !now.voucher) && !!now.description && was.description === now.description,
    (was, now) => (!was.voucher || !now.voucher) && was.amount === now.amount,
  ];
  for (const rule of rules) {
    for (const l of after) {
      if (pairs.has(l)) continue;
      const i = old.findIndex((o) => rule(o, l));
      if (i >= 0) pairs.set(l, old.splice(i, 1)[0]);
    }
  }
  const out: string[] = [];
  for (const l of after) {
    const was = pairs.get(l);
    if (!was) {
      out.push(`Added ${name(l)}: ${l.voucher && l.description ? `${l.description}, ` : ""}Rs ${l.amount}`);
      continue;
    }
    for (const c of PETTY_SHEET_COLUMNS) {
      if (c.key !== "sr" && was[c.key] !== l[c.key]) out.push(`${name(l)}: ${c.label} changed from "${was[c.key]}" to "${l[c.key]}"`);
    }
    if (!samePhotos(was.photos, l.photos)) out.push(`${name(l)}: photos changed (${was.photos?.length || 0} before, ${l.photos?.length || 0} now)`);
  }
  for (const l of old) out.push(`Removed ${name(l)}: ${l.voucher && l.description ? `${l.description}, ` : ""}Rs ${l.amount}`);
  return out;
}

/** The photo reader's answer as entries. A box it could not read is empty; an answer that is not JSON gives none. */
export function parsePettyRead(text: string): PettyDraftLine[] {
  let raw: unknown;
  try {
    raw = (JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { entries?: unknown }).entries;
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).flatMap((r: unknown) => {
    if (!r || typeof r !== "object") return [];
    const get = (k: string, max = 80) => {
      const v = (r as Record<string, unknown>)[k];
      return typeof v === "string" || typeof v === "number" ? clean(String(v), max) : "";
    };
    const amount = sheetAmount(get("amount"));
    const line = { date: sheetDate(get("date")), branch: "", category: get("category"), description: get("description", 300), voucher: get("voucher"), amount: amount > 0 ? String(amount) : "", requested_by: "", remarks: "", photos: [] };
    return line.amount || line.description || line.voucher ? [line] : [];
  });
}

/** Lines already on a sheet that is waiting or approved. A rejected or sent-back sheet frees its vouchers. */
export function duplicateProblems(lines: PettySheetLine[], sheets: PettySheet[]): string[] {
  const taken = new Map<string, PettySheet>();
  for (const s of sheets) if (s.status === "waiting" || s.status === "approved") for (const l of s.lines) if (l.voucher) taken.set(voucherKey(l), s);
  return lines.flatMap((l) => {
    const s = l.voucher ? taken.get(voucherKey(l)) : undefined;
    return s ? [`Voucher / Bill Number ${voucherName(l)} was already sent on "${s.file_name}" (${s.status}).`] : [];
  });
}

export type PettyTotals = { requested: number; approved: number; pending: number; rejected: number; returned: number };

const BUCKET: Record<Exclude<PettySheetStatus, "replaced" | "deleted">, keyof PettyTotals> = { waiting: "pending", approved: "approved", rejected: "rejected", returned: "returned" };

const zero = (): PettyTotals => ({ requested: 0, approved: 0, pending: 0, rejected: 0, returned: 0 });

/** Totals over the sheets and for each branch. A replaced sheet is left out (its correction is counted instead), and so is a deleted one. */
export function pettyTotals(sheets: PettySheet[]): { all: PettyTotals; branches: (PettyTotals & { branch: string })[] } {
  const all = zero();
  const by = new Map<string, PettyTotals & { branch: string }>();
  for (const s of sheets) {
    if (s.status === "replaced" || s.status === "deleted") continue;
    const bucket = BUCKET[s.status];
    for (const l of s.lines) {
      const k = norm(l.branch);
      const b = by.get(k) || { branch: l.branch || "Not given", ...zero() };
      by.set(k, b);
      for (const t of [all, b]) {
        t.requested = money(t.requested + l.amount);
        t[bucket] = money(t[bucket] + l.amount);
      }
    }
  }
  return { all, branches: [...by.values()].sort((a, b) => b.requested - a.requested) };
}
