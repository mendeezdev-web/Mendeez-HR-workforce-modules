// The audited balance sheet inside the finance_pl_audited document (Shoaib's workbook, imported from the old
// data/finance_pl_bs.json): `balance_sheet` holds a `date` list and one list of values per line. Pure functions.

import { BALANCE_SHEET_LINES } from "@/lib/constants";
import type { AuditedBalanceSheet } from "@/lib/types";

/** The last `keep` snapshots, oldest first. Null when the document has no balance sheet. A missing value stays null. */
export function auditedBalanceSheet(doc: unknown, keep = 2): AuditedBalanceSheet | null {
  const bs = (doc as { balance_sheet?: Record<string, unknown> } | null)?.balance_sheet;
  const dates = bs?.date;
  if (!bs || !Array.isArray(dates) || dates.length === 0) return null;
  const from = Math.max(0, dates.length - keep);
  const lines = BALANCE_SHEET_LINES.filter(([key]) => Array.isArray(bs[key])).map(([key, label]) => {
    const list = bs[key] as unknown[];
    return {
      key,
      label,
      values: dates.slice(from).map((_, i) => {
        const v = list[from + i];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      }),
    };
  });
  return { dates: dates.slice(from).map(String), lines };
}
