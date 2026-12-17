// Audited P&L by month, from Shoaib's management accounts (finance_pl_bs.json, stored whole in app_config).
// The file stores each line as a list that runs parallel to `monthly.month`. This file turns those lists into one row per month.
// Pure: no I/O. A line that the file leaves blank stays null here, and the screen shows it blank. Nothing is estimated.

import { MONTH_RE, REQUIRED_LINES } from "@/lib/constants";
import type { AuditedCheck, AuditedMonth } from "@/lib/types";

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
    if (!/^\d{4}-\d{2}$/.test(s)) return { ok: false, error: `A month is not YYYY-MM: "${s}".` };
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
