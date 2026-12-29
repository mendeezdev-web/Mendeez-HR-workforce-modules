// Audited P&L by month, from Shoaib's management accounts (finance_pl_bs.json, stored whole in app_config).
// The file stores each line as a list that runs parallel to `monthly.month`. This file turns those lists into one row per month.
// Pure: no I/O. A line that the file leaves blank stays null here, and the screen shows it blank. Nothing is estimated.

import { AUDITED_COLUMNS, MO, MONTH_RE, REQUIRED_LINES } from "@/lib/constants";
import type { AuditedCheck, AuditedMonth, AuditedPlan } from "@/lib/types";
import { parseDelimited } from "@/lib/finance/bank-recon";

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function at(list: unknown, i: number): number | null {
  return Array.isArray(list) ? num(list[i]) : null;
}

function pctOf(part: number | null, whole: number | null): number | null {
  if (part == null || whole == null || whole === 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** One row per month, oldest first. Returns [] when the document has no monthly block. */
export function auditedMonths(doc: unknown): AuditedMonth[] {
  const monthly = (doc as { monthly?: Record<string, unknown> } | null)?.monthly;
  const months = monthly?.month;
  if (!Array.isArray(months)) return [];
  const rows: AuditedMonth[] = [];
  months.forEach((raw, i) => {
    const month = String(raw ?? "");
    if (!MONTH_RE.test(month)) return;
    const netSales = at(monthly?.net_sales, i);
    const grossProfit = at(monthly?.gross_profit, i);
    rows.push({
      month,
      netSales,
      grossProfit,
      operatingProfit: at(monthly?.operating_profit, i),
      otherIncome: at(monthly?.other_income, i),
      financialCost: at(monthly?.financial_cost, i),
      tax: at(monthly?.tax, i),
      net: at(monthly?.net, i),
      grossMargin: pctOf(grossProfit, netSales),
      saleInclGst: at(monthly?.sales, i),
      discount: at(monthly?.discount, i),
      returns: at(monthly?.returns, i),
      salesTax: at(monthly?.sales_tax, i),
    });
  });
  return rows.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
}

/** One audited financial year (the file's `yearly` block, one list per line running parallel to `fy`). */
export type AuditedYear = { fy: string; netSales: number | null; costOfSales: number | null; grossProfit: number | null; opex: number | null; ebit: number | null; financialCost: number | null; net: number | null };

export function auditedYears(doc: unknown): AuditedYear[] {
  const y = (doc as { yearly?: Record<string, unknown> } | null)?.yearly;
  if (!y || !Array.isArray(y.fy)) return [];
  return (y.fy as unknown[]).map((fy, i) => ({
    fy: String(fy ?? ""),
    netSales: at(y.net_sales, i),
    costOfSales: at(y.cost_of_sales, i),
    grossProfit: at(y.gross_profit, i),
    opex: at(y.opex_total, i),
    ebit: at(y.ebit, i),
    financialCost: at(y.financial_cost, i),
    net: at(y.net, i),
  })).filter((r) => r.fy);
}

/** The audited row for one month, or null when the management accounts do not have it yet. */
export function auditedFor(rows: AuditedMonth[], month: string): AuditedMonth | null {
  return rows.find((r) => r.month === month) ?? null;
}

// ---- Checking an uploaded file before it replaces the stored copy ----

/** Checks a parsed finance_pl_bs.json before it is stored. Refuses anything that would make the screen wrong. */
export function checkAuditedDoc(doc: unknown): AuditedCheck {
  const d = doc as { source?: unknown; as_of?: unknown; monthly?: Record<string, unknown> } | null;
  const monthly = d && typeof d === "object" ? d.monthly : null;
  if (!monthly || typeof monthly !== "object") return { ok: false, error: "The file has no monthly block." };
  const months = monthly.month;
  if (!Array.isArray(months) || months.length === 0) return { ok: false, error: "The monthly block has no month list." };
  const seen = new Set<string>();
  for (const m of months) {
    const s = String(m ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return { ok: false, error: `A month is not YYYY-MM: "${s}".` };
    if (seen.has(s)) return { ok: false, error: `The month ${s} appears twice.` };
    seen.add(s);
  }
  for (const line of REQUIRED_LINES) {
    if (!Array.isArray(monthly[line])) return { ok: false, error: `The monthly block has no "${line}" list.` };
  }
  for (const [name, list] of Object.entries(monthly)) {
    if (Array.isArray(list) && list.length !== months.length) {
      return { ok: false, error: `"${name}" has ${list.length} values but there are ${months.length} months.` };
    }
  }
  const sorted = [...seen].sort();
  return {
    ok: true,
    months: months.length,
    first: sorted[0],
    last: sorted[sorted.length - 1],
    source: typeof d?.source === "string" ? d.source : "",
    asOf: typeof d?.as_of === "string" ? d.as_of : "",
  };
}

/** Parses uploaded text and checks it. */
export function checkAuditedText(text: string): AuditedCheck & { doc?: unknown } {
  let doc: unknown;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  const res = checkAuditedDoc(doc);
  return res.ok ? { ...res, doc } : res;
}

// ---- What an upload would do to the stored copy ----

type Doc = Record<string, unknown> & { monthly?: Record<string, unknown> };
const monthsOf = (doc: unknown): string[] => {
  const m = (doc as Doc | null)?.monthly?.month;
  return Array.isArray(m) ? m.map(String) : [];
};
/** Every figure of one month, by line. */
function linesOf(doc: unknown, month: string): Record<string, number | null> {
  const at = monthsOf(doc).indexOf(month);
  const out: Record<string, number | null> = {};
  if (at < 0) return out;
  for (const [line, list] of Object.entries((doc as Doc).monthly ?? {})) if (line !== "month" && Array.isArray(list)) out[line] = num(list[at]);
  return out;
}
const hasFigures = (lines: Record<string, number | null>) => REQUIRED_LINES.some((l) => lines[l] != null);
const BLOCKS: [string, string][] = [["yearly", "the yearly accounts"], ["balance_sheet", "the balance sheet"]];

/** The months an upload adds, changes and drops. A month whose main figures all go blank counts as dropped, and so does a whole block. */
export function auditedChange(stored: unknown, next: unknown): Pick<AuditedPlan, "added" | "changed" | "dropped"> {
  const had = monthsOf(stored).filter((m) => MONTH_RE.test(m)).sort();
  const has = monthsOf(next).sort();
  const dropped: string[] = [], changed: string[] = [];
  for (const m of had) {
    const a = linesOf(stored, m), b = linesOf(next, m);
    if (!has.includes(m) || (hasFigures(a) && !hasFigures(b))) dropped.push(m);
    else if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some((l) => (a[l] ?? null) !== (b[l] ?? null))) changed.push(m);
  }
  for (const [key, label] of BLOCKS) if ((stored as Doc | null)?.[key] && !(next as Doc | null)?.[key]) dropped.push(label);
  return { added: has.filter((m) => !had.includes(m)), changed, dropped };
}

const plain = (v: unknown) => String(v ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
/** "2026-06", "2026-06-30", "Jun 2026", "June-26" to YYYY-MM; "" when it is none of these. */
function sheetMonth(v: string): string {
  const iso = v.trim().match(/^(\d{4}-(?:0[1-9]|1[0-2]))(?:-\d{2})?$/);
  if (iso) return iso[1];
  const name = v.trim().match(/^([a-z]{3,9})[\s\-/,']+(\d{4}|\d{2})$/i);
  const at = name ? MO.findIndex((m) => name[1].toLowerCase().startsWith(m.toLowerCase())) : -1;
  return name && at >= 0 ? `${name[2].length === 2 ? "20" : ""}${name[2]}-${String(at + 1).padStart(2, "0")}` : "";
}
/** Blank or a dash is null, brackets are a minus; NaN when it is not a figure. */
function sheetFigure(v: string): number | null {
  const t = v.replace(/[,\s]/g, "").replace(/^(rs\.?|pkr)/i, "");
  if (t === "" || t === "-") return null;
  const neg = t.match(/^\((.+)\)$/);
  return neg ? -Number(neg[1]) : Number(t);
}

/** A sheet with one row a month, put into the stored accounts: only its months change, every other month stays as it was. */
export function mergeAuditedSheet(stored: unknown, rows: string[][]): { ok: true; doc: Doc } | { ok: false; error: string } {
  const base = (stored && typeof stored === "object" ? stored : {}) as Doc;
  const lines = new Map<string, string>([...Object.entries(AUDITED_COLUMNS), ...Object.keys(base.monthly ?? {}).map((k) => [plain(k), k] as [string, string])]);
  const top = rows.findIndex((r) => r.some((x) => plain(x) === "month"));
  if (top < 0) return { ok: false, error: "The sheet has no column called Month. It needs one row for each month." };
  const heads = rows[top].map(plain);
  const cols = heads.map((h) => (h ? lines.get(h) ?? "?" : ""));
  const unknown = rows[top].filter((_, i) => cols[i] === "?");
  if (unknown.length) return { ok: false, error: `These columns are not known: ${unknown.join(", ")}. Rename them or take them out, so that no figure is left behind.` };
  const twice = cols.find((c, i) => c && cols.indexOf(c) !== i);
  if (twice) return { ok: false, error: `Two columns are both "${twice}".` };
  const missing = REQUIRED_LINES.filter((l) => !cols.includes(l));
  if (missing.length) return { ok: false, error: `The sheet has no column for: ${missing.map((l) => l.replace(/_/g, " ")).join(", ")}.` };

  const typed = new Map<string, Record<string, number | null>>();
  for (const r of rows.slice(top + 1)) {
    if (!r.some((x) => x.trim())) continue;
    const raw = r[cols.indexOf("month")] ?? "";
    const month = sheetMonth(raw);
    if (!month) return { ok: false, error: `A month could not be read: "${raw}". Write it as 2026-06 or Jun 2026.` };
    if (typed.has(month)) return { ok: false, error: `The month ${month} appears twice.` };
    const figures: Record<string, number | null> = {};
    for (const [i, line] of cols.entries()) {
      if (!line || line === "month") continue;
      const v = sheetFigure(r[i] ?? "");
      if (Number.isNaN(v)) return { ok: false, error: `${month}, ${line.replace(/_/g, " ")}: "${r[i]}" is not a figure.` };
      figures[line] = v;
    }
    const blank = REQUIRED_LINES.filter((l) => figures[l] == null);
    if (blank.length) return { ok: false, error: `${month} has no figure for: ${blank.map((l) => l.replace(/_/g, " ")).join(", ")}.` };
    typed.set(month, figures);
  }
  if (!typed.size) return { ok: false, error: "The sheet has no months under its headings." };

  const months = [...new Set([...monthsOf(base), ...typed.keys()])].sort();
  const monthly: Record<string, unknown> = { ...base.monthly, month: months };
  const names = new Set([...Object.entries(base.monthly ?? {}).filter(([, v]) => Array.isArray(v)).map(([k]) => k), ...cols.filter(Boolean)]);
  names.delete("month");
  const old = new Map(months.map((m) => [m, linesOf(base, m)]));
  // a line the sheet does not have is left blank for its months: the earlier figure belonged to the earlier accounts
  for (const line of names) monthly[line] = months.map((m) => (typed.has(m) ? typed.get(m)![line] : old.get(m)![line]) ?? null);
  return { ok: true, doc: { ...base, monthly } };
}

/** Reads an upload (the whole JSON file, or a sheet as CSV text) and says what saving it would do. Changes nothing. */
export function planAudited(stored: unknown, text: string, kind: string): { ok: true; doc: unknown; plan: AuditedPlan } | { ok: false; error: string } {
  let doc: unknown;
  if (kind === "sheet") {
    const merged = mergeAuditedSheet(stored, parseDelimited(text));
    if (!merged.ok) return merged;
    doc = merged.doc;
  } else {
    const parsed = checkAuditedText(text);
    if (!parsed.ok) return parsed;
    doc = parsed.doc;
  }
  const res = checkAuditedDoc(doc);
  if (!res.ok) return res;
  const { ok: _ok, ...summary } = res;
  return { ok: true, doc, plan: { ...summary, ...auditedChange(stored, doc) } };
}
