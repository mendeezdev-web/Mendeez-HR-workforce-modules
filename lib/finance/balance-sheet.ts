// The audited balance sheet inside the finance_pl_audited document (Shoaib's workbook, imported from the old
// data/finance_pl_bs.json): `balance_sheet` holds a `date` list and one list of values per line. Pure functions.

const LINES: [string, string][] = [
  ["trade_debtors", "Trade debtors (receivables)"],
  ["advances", "Advances"],
  ["stock_in_trade", "Stock in trade"],
  ["cash", "Cash and bank"],
  ["total_assets", "Total assets"],
  ["trade_creditors_other", "Trade creditors and other liabilities"],
  ["salaries_payable", "Salaries payable"],
  ["tax_provision", "Tax provision"],
  ["sponsor_loan", "Sponsor loan"],
  ["equity", "Equity"],
];

export type AuditedBalanceSheet = { dates: string[]; lines: { key: string; label: string; values: (number | null)[] }[] };

/** The last `keep` snapshots, oldest first. Null when the document has no balance sheet. A missing value stays null. */
export function auditedBalanceSheet(doc: unknown, keep = 2): AuditedBalanceSheet | null {
  const bs = (doc as { balance_sheet?: Record<string, unknown> } | null)?.balance_sheet;
  const dates = bs?.date;
  if (!bs || !Array.isArray(dates) || dates.length === 0) return null;
  const from = Math.max(0, dates.length - keep);
  const lines = LINES.filter(([key]) => Array.isArray(bs[key])).map(([key, label]) => {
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
