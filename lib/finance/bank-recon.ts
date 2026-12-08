// Bank reconciliation and cash flow (Finance TASK 01, port of finance-dashboard api/finance/bank.js + bankbook.js).
//
// Three sides meet here, all pure so the matching is unit-tested (bank-recon.test.ts):
//   BANK   - the uploaded statement lines (app_bank_lines). Statement credit = money in, debit = money out.
//   GTECH  - the bank ledger in GTech: receipt vouchers (tblReceiptVoucherMst, the customer ledger side: Party = the
//            GTech customer code), payment vouchers (tblPaymentVoucherMst), and journal lines. tblJVMst is empty;
//            the journals are direct bills (voucher no JV-…) whose detail account is the bank GL.
//   SHOP   - Cash Deposits and Card Settlements the shops enter in My Outlet > Cash (app_shop_cash_entries).
// Plus the BOOK: finance's own daily entries (app_bank_book, the old "bank book"), each carrying the GL on the other side.
//
// Highlights per line: matched, amount mismatch, date mismatch, missing in GTech; per GTech voucher: extra in GTech;
// per shop record: unmatched cash deposit / card settlement. Nothing is estimated: a missing side shows blank.

export type BankId = "hbl" | "hmb";
export const BANKS: { id: BankId; label: string; short: string; gl_code: string }[] = [
  { id: "hbl", label: "Habib Bank - PKR", short: "HBL", gl_code: "01020110020002" },
  { id: "hmb", label: "HMB Philips Chowrangi 4012-1238", short: "HMB", gl_code: "01020110020005" },
];
export const bankOf = (id: string) => BANKS.find((b) => b.id === id) || null;
export const bankByGl = (code: string) => BANKS.find((b) => b.gl_code === code) || null;

export const MODES = { in: "Incoming Receipt", out: "Outgoing Payment" } as const;
export type Mode = keyof typeof MODES;
// the mode a type implies (null = either): a cash deposit can only come in, a bank charge can only go out
export const TYPES: Record<string, { label: string; mode: Mode | null }> = {
  cash_deposit: { label: "Cash Deposit", mode: "in" },
  card_settlement: { label: "Card Settlement", mode: "in" },
  online_deposit: { label: "Online Deposit", mode: "in" },
  cheque_payment: { label: "Cheque Payment", mode: "out" },
  bank_charges: { label: "Bank Charges", mode: "out" },
  wht_tax: { label: "WHT Tax", mode: "out" },
  others: { label: "Others", mode: null },
};
// Asher's department list; a shop department carries its store code so a deposit ties to the shop's own record.
export const DEPTS: Record<string, { label: string; store: string | null }> = {
  dolmen: { label: "Dolmen Mall", store: "00100010023" },
  luckyone: { label: "Lucky One", store: "00100010009" },
  tariq: { label: "Tariq Road", store: "00100010008" },
  ho: { label: "Head Office", store: null },
  ecommerce: { label: "Ecommerce", store: null },
  atrium: { label: "Atrium Mall", store: "00100010004" },
  khadda: { label: "Khadda Market (DHA)", store: "00100010001" },
  malir: { label: "Malir Cantt", store: "00100010018" },
  ocean: { label: "Ocean Mall", store: "00100010003" },
  squareone: { label: "Square One", store: "00100010017" },
  badar: { label: "Badar Commercial", store: "00100010002" },
  advance: { label: "Advance Customer", store: null },
  staff: { label: "Staff Sales", store: null },
};
// GTech customer codes (tblClientMaster.ClientCode, the Party on a receipt voucher) -> the dashboard's shop code.
// Read from tblClientMaster on 2026-12-08; a code not listed here is shown by its GTech name only.
export const GTECH_PARTY_STORE: Record<string, string> = {
  "0060015": "00100010023", // Dolmen Mall Tariq Road
  "0060004": "00100010009", // Lucky One Kiosk
  "0060007": "00100010008", // Tariq Road Shop
  "0060001": "00100010004", // Atrium Mall Shop
  "0060016": "00100010003", // Ocean Mall - Shop
  "0060006": "00100010003", // Ocean Mall Kiosk
  "0060013": "00100010017", // Squar One
  "0060014": "00100010018", // SAFA Mall Kiosk - Malir Cant
  "0060002": "00100010002", // Badar Commercial
  "0060003": "00100010001", // Khadda Market (Shop-1)
};

export type StatementLine = {
  id: string;
  seq: number; // order within the statement file (ties on one date keep the bank's order)
  account: BankId;
  date: string;
  description: string;
  ref: string;
  debit: number; // out
  credit: number; // in
  balance: number | null;
  category: string;
  note: string;
};
export type BookEntry = {
  id: string;
  seq: number;
  account: BankId;
  date: string;
  mode: Mode;
  type: string;
  dept: string;
  gl_code: string;
  gl_name: string;
  amount: number;
  ref: string;
  note: string;
  by: string;
  by_name: string;
  at: string;
  void: boolean;
  void_reason?: string;
  void_by?: string;
  void_by_name?: string;
  void_at?: string;
  replaces?: string;
  replaced_by?: string;
};
export type GtechTxn = {
  id: string; // voucher no (or entry no); a journal line adds #p/#s and a line number, because one JV has many lines
  account: BankId;
  date: string;
  side: Mode; // in = bank debited (receipt, or a purchase-journal line), out = bank credited (payment, or a sales-journal line)
  amount: number;
  party: string; // customer code (receipts) or supplier code (payments)
  party_name: string;
  gl_code: string; // the account on the other side (receipt CreditAccount); blank for payments
  ref: string; // cheque / instrument no, or the direct-bill number for a journal line
};

export type DirectBillRow = {
  voucher: string;
  bill: string;
  date: string;
  bank: string;
  amount: unknown;
  gl: string;
  party: string;
  note: string;
  n: number;
  book: string;
};

/**
 * Journal lines that post a bank GL. A purchase direct-bill detail debits the bank (money in). A sales direct-bill
 * detail credits it (money out). One voucher has several lines, so the id is the voucher plus the line number.
 */
export function directBillTxns(rows: DirectBillRow[]): GtechTxn[] {
  const out: GtechTxn[] = [];
  for (const r of rows) {
    const b = bankByGl(String(r.bank || "").trim());
    const voucher = String(r.voucher || "").trim() || String(r.bill || "").trim();
    if (!b || !voucher) continue;
    const book = r.book === "sale" ? "s" : "p";
    out.push({
      id: `${voucher}#${book}${r.n}`,
      account: b.id,
      date: String(r.date || "").slice(0, 10),
      side: book === "s" ? "out" : "in",
      amount: money(r.amount),
      party: String(r.party || "").trim(),
      party_name: String(r.note || "").trim(),
      gl_code: String(r.gl || "").trim(),
      ref: String(r.bill || "").trim(),
    });
  }
  return out;
}
export type ShopRecord = {
  id: string;
  store: string;
  store_name: string;
  type: "deposit" | "card_settlement";
  date: string;
  amount: number;
  bank: string; // the bank the shop typed ('hbl' / 'hmb' / free text), blank when not given
  ref: string;
};
export type Opening = { date: string; amount: number; source?: string };

export const money = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  const x = Number(s.replace(/[()\s]/g, "").replace(/^-/, ""));
  return Number.isFinite(x) ? Math.round((neg ? -x : x) * 100) / 100 : 0;
};
export const byDateSeq = (a: { date: string; seq: number }, b: { date: string; seq: number }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq);
export const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const isDay = (v: unknown) => {
  const t = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const [y, m, d] = t.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};

// ---------------------------------------------------------------- statement parsing (the browser-free paste path)

/** Splits pasted text into rows. Comma, tab or | separated; double quotes respected. */
export function parseDelimited(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inq = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inq) {
      if (c === '"') {
        if (t[i + 1] === '"') { cell += '"'; i++; } else inq = false;
      } else cell += c;
    } else if (c === '"') inq = true;
    else if (c === "," || c === "\t" || c === "|") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const MON = "janfebmaraprmayjunjulaugsepoctnovdec";
/** A statement date to YYYY-MM-DD. Slashed dates are day/month/year (Pakistani banks), unless `mdy`. */
export function toIsoDate(v: string, mdy = false): string {
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { const s = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`; return isDay(s) ? s : ""; }
  m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    const d = mdy ? m[2] : m[1];
    const mo = mdy ? m[1] : m[2];
    const s = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    return isDay(s) ? s : "";
  }
  m = t.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]+(\d{2,4})/);
  if (m) {
    const mo = MON.indexOf(m[2].toLowerCase()) / 3 + 1;
    if (mo < 1) return "";
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    const s = `${y}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return isDay(s) ? s : "";
  }
  m = t.match(/^([A-Za-z]{3})[a-z]*[ .-]+(\d{1,2}),?[ -]+(\d{4})/);
  if (m) {
    const mo = MON.indexOf(m[1].toLowerCase()) / 3 + 1;
    if (mo < 1) return "";
    const s = `${m[3]}-${String(mo).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    return isDay(s) ? s : "";
  }
  return "";
}

export type StatementCols = { date: number; description: number; ref: number; debit: number; credit: number; balance: number; amount: number; type: number; comment: number };
/** Guesses the columns from the header row, the way the old import screen did. -1 = not present. */
export function guessCols(header: string[]): StatementCols {
  const h = header.map((x) => String(x || "").toLowerCase().trim());
  const typeRe = /^type$|dr\s*\/\s*cr|cr\s*\/\s*dr|^d\/c$|indicator/;
  const find = (res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => !typeRe.test(x) && re.test(x)); if (i >= 0) return i; } return -1; };
  return {
    date: find([/^(txn|trans|transaction|value|posting|tran)? ?date$/, /date/]),
    description: find([/narration|particular|description|details|remarks|memo/, /desc/]),
    ref: find([/cheque|chq|ref|instrument|doc/]),
    debit: find([/debit|withdraw|dr\b|^out$/, /paid out/]),
    credit: find([/credit|deposit|cr\b|^in$/, /paid in/]),
    balance: find([/balance|running/]),
    amount: find([/^amount$/, /amount/]),
    type: h.findIndex((x) => typeRe.test(x)),
    comment: find([/comment|note|category|where/]),
  };
}

export type ParsedRow = { date: string; description: string; ref: string; debit: number; credit: number; balance: number | null; comment: string };

/** The header row of a statement: the first row with 3+ filled cells, one of them naming a date. -1 when none. */
export function findStatementHeader(all: string[][]): number {
  return all.findIndex((r) => r.filter((x) => String(x ?? "").trim()).length >= 3 && r.some((x) => /date/i.test(String(x ?? ""))));
}

/**
 * Statement rows (header row somewhere near the top) -> usable rows + how many rows were left out (no date or no
 * amount). `override` replaces guessed columns (the upload screen lets finance pick them, as the old screen did).
 */
export function statementFromRows(all: string[][], override: Partial<StatementCols> = {}): { rows: ParsedRow[]; skipped: number; cols: StatementCols | null; header: string[] } {
  const hi = findStatementHeader(all);
  if (hi < 0) return { rows: [], skipped: all.length, cols: null, header: [] };
  const header = all[hi].map((x) => String(x ?? ""));
  const cols = { ...guessCols(header), ...override };
  const data = all.slice(hi + 1);
  const g = (r: string[], i: number) => (i >= 0 && i < r.length ? String(r[i] ?? "").trim() : "");
  // day/month unless a slashed date shows a value over 12 in the second position and never in the first
  let dmy = false, mdy = false;
  for (const r of data) { const m = g(r, cols.date).match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.]/); if (!m) continue; if (+m[1] > 12) dmy = true; if (+m[2] > 12) mdy = true; }
  const useMdy = mdy && !dmy;
  const rows: ParsedRow[] = [];
  let skipped = 0;
  for (const r of data) {
    let debit = Math.abs(money(g(r, cols.debit)));
    let credit = Math.abs(money(g(r, cols.credit)));
    if (cols.debit < 0 && cols.credit < 0 && cols.amount >= 0) {
      const a = money(g(r, cols.amount));
      const ty = g(r, cols.type).toLowerCase();
      const isDr = /^d|dr|debit|withdraw|out/.test(ty) || (!ty && a < 0);
      if (isDr) debit = Math.abs(a); else credit = Math.abs(a);
    }
    const date = toIsoDate(g(r, cols.date), useMdy);
    if (!date || (!debit && !credit)) { skipped++; continue; }
    const b = g(r, cols.balance);
    rows.push({ date, description: g(r, cols.description).replace(/\s+/g, " ").slice(0, 240), ref: g(r, cols.ref).slice(0, 60), debit, credit, balance: b === "" ? null : money(b), comment: g(r, cols.comment).slice(0, 200) });
  }
  return { rows, skipped, cols, header };
}

/** Pasted statement (header row first) -> usable rows + how many rows were left out (no date or no amount). */
export function parseStatement(text: string, override: Partial<StatementCols> = {}): { rows: ParsedRow[]; skipped: number; cols: StatementCols | null } {
  const { rows, skipped, cols } = statementFromRows(parseDelimited(text), override);
  return { rows, skipped, cols };
}

/** The bank a file belongs to, from its name or its first rows (account no 4012-1238 / "HMB" / "Habib"). Null when unsure. */
export function guessBank(name: string, rows: string[][] = []): BankId | null {
  const t = (name + " " + rows.slice(0, 15).map((r) => r.join(" ")).join(" ")).toLowerCase();
  const hmb = /\bhmb\b|habib metro|philips|1238/.test(t);
  const hbl = /\bhbl\b|habib bank/.test(t);
  return hmb && !hbl ? "hmb" : hbl && !hmb ? "hbl" : null;
}

/** Usable rows back to the plain CSV the import action reads (ISO dates, so nothing is re-guessed on the server). */
export function statementCsv(rows: ParsedRow[]): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return ["Date,Narration,Reference,Debit,Credit,Balance,Comment", ...rows.map((r) => [r.date, r.description, r.ref, r.debit || "", r.credit || "", r.balance ?? "", r.comment].map(q).join(","))].join("\n");
}

// ---------------------------------------------------------------- categories (built-in; a comment on the line wins)
const BUILTIN: [RegExp, string, "credit" | "debit" | "any"][] = [
  [/keenu|hbl ?pos|merchant|settle|acquir|visa|master ?card|debit ?card/i, "Card settlement", "credit"],
  [/giftkarte|gift ?karte|gift ?card/i, "GiftKarte", "credit"],
  [/postex|post ex|m ?& ?p|mnp|blueex|blue ex|\bcod\b|courier|payfast/i, "COD / online remittance", "credit"],
  [/cash ?dep|cdm|cash deposit|counter dep|dep by/i, "Shop deposit", "credit"],
  [/salar|payroll|wages/i, "Salaries", "debit"],
  [/\brent\b|lease/i, "Rent", "debit"],
  [/k-?electric|kelectric|ssgc|sui gas|ptcl|internet|electric|utility/i, "Utilities", "debit"],
  [/fbr|withholding|w\.?h\.?t|sales tax|income tax|\btax\b/i, "Tax", "debit"],
  [/charges|fee|commission|sms|markup|excise|\bfed\b/i, "Bank charges", "debit"],
  [/cheque|chq|clearing/i, "Cheque", "any"],
  [/transfer|ibft|rtgs|raast|\bft\b|online/i, "Transfer", "any"],
];
export function categorise(description: string, credit: number): string {
  const side = credit > 0 ? "credit" : "debit";
  for (const [re, cat, sd] of BUILTIN) if ((sd === "any" || sd === side) && re.test(description)) return cat;
  return "Unclassified";
}

// ---------------------------------------------------------------- the bank book (finance's own entries)
export function checkEntry(
  b: Record<string, unknown>,
  opening: Partial<Record<BankId, Opening>>,
  gl: { code: string; name: string }[],
  today: string,
): { error: string } | { entry: Omit<BookEntry, "id" | "seq" | "by" | "by_name" | "at" | "void"> } {
  const s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const bank = bankOf(s(b.account, 10));
  if (!bank) return { error: "Pick the bank" };
  const date = s(b.date, 10);
  if (!isDay(date)) return { error: "Pick the date (it must look like 2026-10-14)" };
  if (date > today) return { error: "The date cannot be in the future" };
  const open = opening[bank.id];
  if (open && date < open.date) return { error: `${bank.short} opens on ${open.date}: an earlier date is before the opening balance` };
  const mode = s(b.mode, 4) as Mode;
  if (!(mode in MODES)) return { error: "Pick Incoming Receipt or Outgoing Payment" };
  const type = s(b.type, 24);
  const td = TYPES[type];
  if (!td) return { error: "Pick the transaction type" };
  if (td.mode && td.mode !== mode) return { error: `${td.label} is ${td.mode === "in" ? "an Incoming Receipt" : "an Outgoing Payment"}: check the mode` };
  const dept = s(b.dept, 16);
  if (!DEPTS[dept]) return { error: "Pick the department" };
  const code = s(b.gl_code, 20).match(/^\d{6,}/)?.[0] || "";
  const acc = gl.find((x) => x.code === code);
  if (gl.length && !acc) return { error: `Pick the ${mode === "in" ? "Incoming Receipt" : "Outgoing"} GL from the GTech list` };
  if (!code) return { error: "Type the GL code" };
  if (code === bank.gl_code) return { error: "The other side of the entry cannot be the same bank account" };
  const amount = money(b.amount);
  if (!(amount > 0)) return { error: "The amount must be more than 0" };
  if (amount > 100_000_000) return { error: "That amount looks like a typo: check it" };
  return { entry: { account: bank.id, date, mode, type, dept, gl_code: code, gl_name: acc?.name || "", amount, ref: s(b.ref, 60), note: s(b.note, 200) } };
}

/** A second entry with the same bank, day, direction, amount, department and reference is almost always a double tap. */
export function duplicateOf(e: Pick<BookEntry, "account" | "date" | "mode" | "amount" | "dept" | "ref">, entries: BookEntry[]) {
  return entries.find((x) => !x.void && x.account === e.account && x.date === e.date && x.mode === e.mode && x.amount === e.amount && x.dept === e.dept && (x.ref || "") === (e.ref || "")) || null;
}

/** Opening + in - out per bank from the book (entries before the opening date are not counted). */
export function bookBalances(entries: BookEntry[], opening: Partial<Record<BankId, Opening>>) {
  const live = entries.filter((e) => !e.void);
  return BANKS.map((bank) => {
    const open = opening[bank.id] || null;
    const mine = live.filter((e) => e.account === bank.id && (!open || e.date >= open.date));
    let inn = 0, out = 0;
    for (const e of mine) if (e.mode === "in") inn += e.amount; else out += e.amount;
    const last = mine.reduce((m, e) => (e.date > m ? e.date : m), "");
    return { ...bank, opening: open, in: money(inn), out: money(out), balance: open ? money(open.amount + inn - out) : null, entries: mine.length, last_date: last || null };
  });
}

// ---------------------------------------------------------------- matching

export type LineStatus = "matched" | "amount_mismatch" | "date_mismatch" | "missing_in_gtech";
export type LineMatch = {
  line: StatementLine;
  status: LineStatus;
  gtech: GtechTxn | null; // the voucher it was paired with (null when missing)
  gap_days: number | null;
  gap_amount: number | null; // statement minus GTech, for an amount mismatch
  shop: ShopMatch | null; // credits only
  book: BookEntry | null;
  party_store_conflict: boolean; // the GTech customer is a shop, and the shop record found is a different shop
};
export type ShopMatch = { records: ShopRecord[]; how: string; fee: number | null };

export const DATE_WINDOW = 3; // a statement line and a voucher up to this many days apart = date mismatch
export const AMOUNT_TOLERANCE = 0.02; // same day, same side, within 2% (and Rs 5,000) = amount mismatch

/**
 * Pairs statement lines with GTech vouchers, one to one, in three passes over the same bank and direction:
 *   1. same date and same amount (matched)
 *   2. same amount, up to DATE_WINDOW days apart, nearest first (date mismatch)
 *   3. same date, amount within AMOUNT_TOLERANCE, closest first, only if a single candidate (amount mismatch)
 * What is left: statement lines = missing in GTech; vouchers inside the statement's dates = extra in GTech.
 */
export function matchGtech(lines: StatementLine[], gtech: GtechTxn[]) {
  const side = (l: StatementLine): Mode => (l.credit > 0 ? "in" : "out");
  const amt = (l: StatementLine) => (l.credit > 0 ? l.credit : l.debit);
  const used = new Set<string>();
  const pair = new Map<string, { g: GtechTxn; status: LineStatus }>();
  const sorted = lines.slice().sort(byDateSeq);
  const pool = gtech.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  const free = (l: StatementLine) => pool.filter((g) => !used.has(g.id) && g.account === l.account && g.side === side(l));
  // pass 1
  for (const l of sorted) {
    const g = free(l).find((x) => x.date === l.date && Math.abs(x.amount - amt(l)) < 0.01);
    if (g) { used.add(g.id); pair.set(l.id, { g, status: "matched" }); }
  }
  // pass 2
  for (const l of sorted) {
    if (pair.has(l.id)) continue;
    const c = free(l).filter((x) => Math.abs(x.amount - amt(l)) < 0.01 && Math.abs(days(l.date, x.date)) <= DATE_WINDOW)
      .sort((a, b) => Math.abs(days(l.date, a.date)) - Math.abs(days(l.date, b.date)));
    if (c[0]) { used.add(c[0].id); pair.set(l.id, { g: c[0], status: "date_mismatch" }); }
  }
  // pass 3
  for (const l of sorted) {
    if (pair.has(l.id)) continue;
    const a = amt(l);
    const tol = Math.min(a * AMOUNT_TOLERANCE, 5000);
    const c = free(l).filter((x) => x.date === l.date && Math.abs(x.amount - a) <= tol);
    if (c.length === 1) { used.add(c[0].id); pair.set(l.id, { g: c[0], status: "amount_mismatch" }); }
  }
  // the statement's date span per bank: a voucher outside it is not "extra", the statement just does not cover it
  const span = new Map<BankId, { from: string; to: string }>();
  for (const l of lines) {
    const s = span.get(l.account);
    if (!s) span.set(l.account, { from: l.date, to: l.date });
    else { if (l.date < s.from) s.from = l.date; if (l.date > s.to) s.to = l.date; }
  }
  const extra = pool.filter((g) => {
    if (used.has(g.id)) return false;
    const s = span.get(g.account);
    return !!s && g.date >= s.from && g.date <= s.to;
  });
  return { pair, extra, span };
}

const DEP_BACK = 5; // a shop deposit is banked up to 5 days after the sales day
const DEP_FWD = 1; // or a day before (value date)
const FEE_MAX = 0.035; // the acquirer keeps 0 - 3.5% of a card slip

/**
 * One statement credit against the shops' own records. Already-used records are skipped (`used` is updated).
 *   cash deposit     : same amount, bank date 0..5 days after the shop's date (or 1 before); the slip number in the
 *                      narration decides ties; else 2-3 deposits of ONE shop banked together (within Rs 1)
 *   card settlement  : one slip less the acquirer's fee (0 - 3.5%) within 5 days, or one shop's slips of one day
 * A record whose shop typed a bank is only matched to that bank.
 */
export function matchShop(l: StatementLine, records: ShopRecord[], used: Set<string>): ShopMatch | null {
  const credit = l.credit;
  if (!(credit > 0)) return null;
  const bankOk = (r: ShopRecord) => { const b = r.bank.toLowerCase(); return !b || !bankOf(b) || b === l.account; };
  const win = (r: ShopRecord, back: number, fwd: number) => { const g = days(r.date, l.date); return g >= -fwd && g <= back; };
  const deps = records.filter((r) => r.type === "deposit" && !used.has(r.id) && bankOk(r) && win(r, DEP_BACK, DEP_FWD));
  const same = deps.filter((r) => Math.abs(r.amount - credit) < 0.01);
  if (same.length) {
    const withSlip = same.find((r) => { const m = r.ref.match(/\d{3,}/); return !!m && (l.description + " " + l.ref).includes(m[0]); });
    const hit = withSlip || (same.length === 1 ? same[0] : same.slice().sort((a, b) => Math.abs(days(a.date, l.date)) - Math.abs(days(b.date, l.date)))[0]);
    used.add(hit.id);
    return { records: [hit], how: withSlip ? "amount + date + slip no" : "amount + date", fee: null };
  }
  // several deposits of one shop banked together
  const byStore = new Map<string, ShopRecord[]>();
  for (const r of deps) (byStore.get(r.store) || byStore.set(r.store, []).get(r.store)!).push(r);
  for (const list of byStore.values()) {
    const L = list.filter((r) => r.amount > 0).slice(0, 12);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      if (Math.abs(L[i].amount + L[j].amount - credit) <= 1) { used.add(L[i].id); used.add(L[j].id); return { records: [L[i], L[j]], how: "2 shop deposits banked together", fee: null }; }
      for (let k = j + 1; k < L.length; k++) if (Math.abs(L[i].amount + L[j].amount + L[k].amount - credit) <= 1) {
        used.add(L[i].id); used.add(L[j].id); used.add(L[k].id);
        return { records: [L[i], L[j], L[k]], how: "3 shop deposits banked together", fee: null };
      }
    }
  }
  const slips = records.filter((r) => r.type === "card_settlement" && !used.has(r.id) && bankOk(r) && win(r, DEP_BACK, 0));
  const feeOk = (slip: number) => credit <= slip + 0.01 && credit >= slip * (1 - FEE_MAX);
  const one = slips.filter((r) => feeOk(r.amount)).sort((a, b) => (a.amount - credit) - (b.amount - credit));
  if (one.length) { used.add(one[0].id); return { records: [one[0]], how: "card slip less the acquirer's fee", fee: money(one[0].amount - credit) }; }
  const byDay = new Map<string, ShopRecord[]>();
  for (const r of slips) (byDay.get(r.store + "|" + r.date) || byDay.set(r.store + "|" + r.date, []).get(r.store + "|" + r.date)!).push(r);
  for (const arr of byDay.values()) {
    const tot = arr.reduce((s, r) => s + r.amount, 0);
    if (arr.length > 1 && feeOk(tot)) { for (const r of arr) used.add(r.id); return { records: arr, how: `${arr.length} card slips of one day less the fee`, fee: money(tot - credit) }; }
  }
  return null;
}

/** Book entries against statement lines: same bank, same direction, same amount, within 3 days (nearest first). */
export function matchBook(entries: BookEntry[], lines: StatementLine[]) {
  const used = new Set<string>();
  const byLine = new Map<string, BookEntry>();
  const live = entries.filter((e) => !e.void).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  for (const e of live) {
    const c = lines.filter((t) => !used.has(t.id) && t.account === e.account && (e.mode === "in" ? Math.abs(t.credit - e.amount) < 0.01 : Math.abs(t.debit - e.amount) < 0.01) && Math.abs(days(e.date, t.date)) <= DATE_WINDOW)
      .sort((a, b) => Math.abs(days(e.date, a.date)) - Math.abs(days(e.date, b.date)));
    if (c[0]) { used.add(c[0].id); byLine.set(c[0].id, e); }
  }
  return byLine;
}

export type Recon = {
  lines: LineMatch[];
  extra_in_gtech: GtechTxn[];
  unmatched_shop: ShopRecord[];
  counts: Record<LineStatus | "extra_in_gtech" | "unmatched_deposits" | "unmatched_settlements" | "credits_with_shop", number>;
  span: { account: BankId; from: string; to: string }[];
};

/** The whole reconciliation for a set of statement lines (already filtered to the banks and dates wanted). */
export function reconcile(lines: StatementLine[], gtech: GtechTxn[], shop: ShopRecord[], book: BookEntry[]): Recon {
  const { pair, extra, span } = matchGtech(lines, gtech);
  const byBook = matchBook(book, lines);
  const usedShop = new Set<string>();
  const ordered = lines.slice().sort(byDateSeq);
  const out: LineMatch[] = ordered.map((l) => {
    const p = pair.get(l.id) || null;
    const amount = l.credit > 0 ? l.credit : l.debit;
    const sm = matchShop(l, shop, usedShop);
    const partyStore = p ? GTECH_PARTY_STORE[p.g.party] : undefined;
    return {
      line: l,
      status: p ? p.status : "missing_in_gtech",
      gtech: p ? p.g : null,
      gap_days: p ? days(l.date, p.g.date) : null,
      gap_amount: p && p.status === "amount_mismatch" ? money(amount - p.g.amount) : null,
      shop: sm,
      book: byBook.get(l.id) || null,
      party_store_conflict: !!(partyStore && sm && sm.records.every((r) => r.store !== partyStore)),
    };
  });
  // shop records inside the statement's dates (for a bank the shop named, or any bank when it named none) left unmatched
  const spans = [...span.entries()].map(([account, s]) => ({ account, ...s }));
  const inSpan = (r: ShopRecord) => spans.some((s) => {
    const b = r.bank.toLowerCase();
    if (bankOf(b) && b !== s.account) return false;
    return r.date >= s.from && r.date <= s.to;
  });
  const unmatched = shop.filter((r) => !usedShop.has(r.id) && inSpan(r));
  const counts = {
    matched: 0, amount_mismatch: 0, date_mismatch: 0, missing_in_gtech: 0,
    extra_in_gtech: extra.length,
    unmatched_deposits: unmatched.filter((r) => r.type === "deposit").length,
    unmatched_settlements: unmatched.filter((r) => r.type === "card_settlement").length,
    credits_with_shop: out.filter((x) => x.shop).length,
  };
  for (const x of out) counts[x.status]++;
  return { lines: out, extra_in_gtech: extra, unmatched_shop: unmatched, counts, span: spans };
}

// ---------------------------------------------------------------- cash flow report

export type CashFlow = {
  account: BankId | "all";
  from: string;
  to: string;
  opening: number | null;
  opening_source: string;
  inflows: { label: string; amount: number; lines: number }[];
  outflows: { label: string; amount: number; lines: number }[];
  total_in: number;
  total_out: number;
  closing: number | null;
  statement_closing: number | null; // the running balance on the last line, when the statement has one
  difference: number | null; // closing - statement_closing
};

/**
 * Cash flow for [from, to] from the statement lines (the bank's own record of every rupee):
 *   opening  = the running balance just before `from` (the line before, or the first line's balance less its own
 *              movement); without a balance column, the book's opening carried forward by the lines before `from`
 *              (only when the opening date is on or before `from`); otherwise blank.
 *   inflows  = every credit, grouped by what it matched (shop deposit, card settlement, GTech customer) or its category
 *   outflows = every debit, classified by the GL on the book entry that claims it, else the note finance typed,
 *              else the GTech voucher's party, else the line's category
 */
export function cashFlow(all: StatementLine[], recon: Map<string, LineMatch>, account: BankId | "all", from: string, to: string, opening: Partial<Record<BankId, Opening>>): CashFlow {
  const banks = account === "all" ? BANKS.map((b) => b.id) : [account];
  let openSum: number | null = 0;
  const src: string[] = [];
  let closeSum: number | null = 0;
  for (const b of banks) {
    const mine = all.filter((l) => l.account === b).sort(byDateSeq);
    const before = mine.filter((l) => l.date < from);
    const inside = mine.filter((l) => l.date >= from && l.date <= to);
    let open: number | null = null;
    if (before.length && before[before.length - 1].balance != null) { open = before[before.length - 1].balance; src.push(`${b.toUpperCase()}: statement balance on ${before[before.length - 1].date}`); }
    else if (!before.length && inside.length && inside[0].balance != null) { open = money(inside[0].balance! - inside[0].credit + inside[0].debit); src.push(`${b.toUpperCase()}: first statement line`); }
    else {
      const o = opening[b];
      // lines dated before the opening are already inside it; only those from the opening date on move it
      if (o && o.date <= from) {
        open = money(o.amount + before.filter((l) => l.date >= o.date).reduce((s, l) => s + l.credit - l.debit, 0));
        src.push(`${b.toUpperCase()}: opening ${o.date} carried forward by the lines since`);
      }
    }
    if (open == null) { openSum = null; src.push(`${b.toUpperCase()}: no opening balance`); }
    else if (openSum != null) openSum = money(openSum + open);
    const last = inside[inside.length - 1];
    if (!last || last.balance == null) closeSum = null;
    else if (closeSum != null) closeSum = money(closeSum + last.balance);
  }
  const lines = all.filter((l) => banks.includes(l.account) && l.date >= from && l.date <= to);
  const inn = new Map<string, { amount: number; lines: number }>();
  const outm = new Map<string, { amount: number; lines: number }>();
  const add = (m: Map<string, { amount: number; lines: number }>, k: string, a: number) => { const x = m.get(k) || { amount: 0, lines: 0 }; x.amount = money(x.amount + a); x.lines++; m.set(k, x); };
  for (const l of lines) {
    const r = recon.get(l.id);
    if (l.credit > 0) {
      let k = l.category || "Unclassified";
      if (r?.shop) k = r.shop.records[0].type === "deposit" ? "Shop cash deposits" : "Card settlements";
      else if (r?.book) k = r.book.type === "cash_deposit" ? "Shop cash deposits" : r.book.type === "card_settlement" ? "Card settlements" : TYPES[r.book.type]?.label || k;
      else if (r?.gtech?.party_name) k = `Receipt: ${r.gtech.party_name}`;
      add(inn, k, l.credit);
    }
    if (l.debit > 0) {
      let k = "";
      if (r?.book) k = r.book.gl_name ? `${r.book.gl_code} ${r.book.gl_name}` : r.book.gl_code;
      if (!k && l.note) k = l.note;
      if (!k && r?.gtech?.party_name) k = `Paid: ${r.gtech.party_name}`;
      if (!k) k = l.category || "Unclassified";
      add(outm, k, l.debit);
    }
  }
  const list = (m: Map<string, { amount: number; lines: number }>) => [...m.entries()].map(([label, v]) => ({ label, ...v })).sort((a, b) => b.amount - a.amount);
  const total_in = money(lines.reduce((s, l) => s + l.credit, 0));
  const total_out = money(lines.reduce((s, l) => s + l.debit, 0));
  const closing = openSum == null ? null : money(openSum + total_in - total_out);
  return {
    account, from, to, opening: openSum, opening_source: src.join("; "), inflows: list(inn), outflows: list(outm), total_in, total_out, closing,
    statement_closing: closeSum, difference: closing != null && closeSum != null ? money(closing - closeSum) : null,
  };
}

/** Running-balance arithmetic: places where a line's balance does not follow from the one before (a missing or extra line). */
export function balanceBreaks(lines: StatementLine[]) {
  const out: { id: string; account: BankId; date: string; expected: number; found: number }[] = [];
  for (const b of BANKS) {
    const rows = lines.filter((l) => l.account === b.id).sort(byDateSeq);
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i - 1].balance, c = rows[i].balance;
      if (p == null || c == null) continue;
      const exp = money(p + rows[i].credit - rows[i].debit);
      if (Math.abs(exp - c) > 0.01) out.push({ id: rows[i].id, account: b.id, date: rows[i].date, expected: exp, found: c });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the bank side when no statement is uploaded
//
// The statement is the bank's own record and always wins. For a bank and period with no statement line, the page falls
// back, and says so: first to finance's bank book (entries typed from the bank's portal, each with the GL on the other
// side and a note), then to GTech's bank ledger vouchers. Each source is turned into statement-shaped lines so the same
// matching and cash flow run on it; balance is blank (only a statement carries the bank's running balance).

export type BankSide = "statement" | "book" | "gtech";
export const SIDE_LABEL: Record<BankSide, string> = {
  statement: "bank statement",
  book: "bank book (finance's entries; no statement for these dates)",
  gtech: "GTech bank ledger vouchers (no statement or bank book for these dates)",
};

/** Live bank book entries as statement-shaped lines (id = the BB number). */
export function bookLines(entries: BookEntry[]): StatementLine[] {
  return entries.filter((e) => !e.void).map((e) => ({
    id: e.id, seq: e.seq, account: e.account, date: e.date,
    description: [TYPES[e.type]?.label || e.type, DEPTS[e.dept]?.label || e.dept, e.note].filter(Boolean).join(" · "),
    ref: e.ref, debit: e.mode === "out" ? e.amount : 0, credit: e.mode === "in" ? e.amount : 0, balance: null,
    category: e.gl_name ? `${e.gl_code} ${e.gl_name}` : e.gl_code, note: e.note,
  }));
}

/** GTech receipt and payment vouchers as statement-shaped lines (id = the voucher no). `glName` names the GL credited. */
export function gtechLines(txns: GtechTxn[], glName: Map<string, string> = new Map()): StatementLine[] {
  return txns.map((g, i) => ({
    id: `${g.account}:${g.id}`, seq: i + 1, account: g.account, date: g.date, description: g.party_name || g.party, ref: g.ref,
    debit: g.side === "out" ? g.amount : 0, credit: g.side === "in" ? g.amount : 0, balance: null,
    category: g.gl_code ? `${g.gl_code}${glName.get(g.gl_code) ? " " + glName.get(g.gl_code) : ""}` : g.side === "in" ? "Receipt" : "Payment",
    note: "",
  }));
}

/** Which source speaks for each bank over [from, to]: the statement if it has a line there, else the book, else GTech. */
export function pickSides(banks: BankId[], from: string, to: string, statement: StatementLine[], book: BookEntry[], gtech: GtechTxn[], force?: BankSide, opts: { keepBook?: boolean } = {}): Record<BankId, BankSide> {
  const inside = (d: string) => d >= from && d <= to;
  const out = {} as Record<BankId, BankSide>;
  for (const b of banks) {
    if (force) { out[b] = force; continue; }
    if (statement.some((l) => l.account === b && inside(l.date))) out[b] = "statement";
    // `keepBook` (cash flow): a bank book that stops before these dates still carries the balance to its last entry, so the
    // opening stays on the book instead of switching to GTech, and the days after it show as not entered yet.
    else if (book.some((e) => !e.void && e.account === b && (inside(e.date) || (opts.keepBook && e.date < from)))) out[b] = "book";
    else if (gtech.some((g) => g.account === b && inside(g.date))) out[b] = "gtech";
    else out[b] = "statement";
  }
  return out;
}

/**
 * The bank-side lines (all dates, for the opening) and the reconciliation of the ones inside [from, to], per the source
 * picked for each bank. A book line carries its own entry as `book`; a GTech line carries its own voucher as `gtech`
 * (and is never called missing or extra against itself).
 */
export function bankSide(opts: {
  banks: BankId[]; from: string; to: string; sides: Record<BankId, BankSide>;
  statement: StatementLine[]; book: BookEntry[]; gtech: GtechTxn[]; shop: ShopRecord[]; glName?: Map<string, string>;
}) {
  const { banks, from, to, sides, statement, book, gtech, shop } = opts;
  const coverage = {} as Record<BankId, { lastBook: string }>;
  const all: StatementLine[] = [];
  const recons: Recon[] = [];
  const voucherOf = new Map<string, GtechTxn>();
  for (const g of gtech) voucherOf.set(`${g.account}:${g.id}`, g);
  const entryOf = new Map(book.map((e) => [e.id, e]));
  const usedShop = new Set<string>();
  for (const b of banks) {
    const side = sides[b];
    const freeShop = shop.filter((r) => !usedShop.has(r.id));
    const mineG = gtech.filter((g) => g.account === b);
    let lines: StatementLine[];
    if (side === "book") {
      lines = bookLines(book.filter((e) => e.account === b));
      // the last day finance has entered: after it the book says nothing, and the page says so
      coverage[b] = { lastBook: lines.reduce((m, l) => (l.date > m ? l.date : m), "") };
    }
    else if (side === "gtech") lines = gtechLines(mineG, opts.glName);
    else lines = statement.filter((l) => l.account === b);
    all.push(...lines);
    const inRange = lines.filter((l) => l.date >= from && l.date <= to);
    if (side === "gtech") {
      const r = reconcile(inRange, [], freeShop, book);
      for (const x of r.lines) { const v = voucherOf.get(x.line.id) || null; x.gtech = v; x.status = "matched"; x.gap_days = v ? 0 : null; }
      r.counts.matched = r.lines.length; r.counts.missing_in_gtech = 0;
      recons.push(r);
    } else if (side === "book") {
      const r = reconcile(inRange, mineG, freeShop, []);
      for (const x of r.lines) x.book = entryOf.get(x.line.id) || null;
      recons.push(r);
    } else recons.push(reconcile(inRange, mineG, freeShop, book));
    for (const x of recons[recons.length - 1].lines) for (const r of x.shop?.records || []) usedShop.add(r.id);
  }
  // one reconciliation for the page: the per-bank results joined
  const recon: Recon = {
    lines: recons.flatMap((r) => r.lines).sort((a, b) => byDateSeq(a.line, b.line)),
    extra_in_gtech: recons.flatMap((r) => r.extra_in_gtech),
    unmatched_shop: [...new Map(recons.flatMap((r) => r.unmatched_shop).filter((s) => !usedShop.has(s.id)).map((s) => [s.id, s])).values()],
    counts: { matched: 0, amount_mismatch: 0, date_mismatch: 0, missing_in_gtech: 0, extra_in_gtech: 0, unmatched_deposits: 0, unmatched_settlements: 0, credits_with_shop: 0 },
    span: recons.flatMap((r) => r.span),
  };
  for (const r of recons) for (const k of Object.keys(recon.counts) as (keyof Recon["counts"])[]) if (k !== "unmatched_deposits" && k !== "unmatched_settlements") recon.counts[k] += r.counts[k];
  // a shop record can sit in two banks' spans: count it once
  recon.counts.unmatched_deposits = recon.unmatched_shop.filter((r) => r.type === "deposit").length;
  recon.counts.unmatched_settlements = recon.unmatched_shop.filter((r) => r.type === "card_settlement").length;
  return { all, recon, map: new Map(recon.lines.map((x) => [x.line.id, x])), coverage };
}
