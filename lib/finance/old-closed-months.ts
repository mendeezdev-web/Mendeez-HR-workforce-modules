// Shoaib's closed months, as the old dashboard keeps them (data/pnl_book.json), turned into the sheet the import page reads.
// Pure: no I/O. A line the old file does not have is left out, so it stays blank here.
//
// Sale including GST, returns and discounts are never taken over: the stored accounts do not mean the same by them. The other
// lines were compared on 31 December 2026 for the 11 months both files have: the net is the same to within Rs 61.

type Lines = Record<string, unknown>;
type PnlBook = {
  fy2526?: { company?: Record<string, { by_month?: Lines } | undefined> };
  fy2627_months_shoaib?: Record<string, (Lines & { _closed?: boolean }) | undefined>;
};

/** Line of the stored accounts -> its name in the old file. */
const LINES = { net_sales: "net_sales", material: "variable_cost", contribution: "margin", cogs_overhead: "foh", gross_profit: "gross_profit", admin: "admin", selling: "selling", marketing: "marketing", operating_profit: "ebit", financial_cost: "finance_cost", tax: "tax", net: "net_profit" } as const;
type Line = keyof typeof LINES;
export type ClosedMonth = { month: string } & Partial<Record<Line, number>>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function closedMonth(month: string, of: (name: string) => unknown): ClosedMonth | null {
  const row: ClosedMonth = { month };
  for (const [line, name] of Object.entries(LINES) as [Line, string][]) {
    const v = num(of(name));
    if (v !== undefined) row[line] = v;
  }
  // the year to June 2026 gives the running costs in one figure and no operating profit
  const costs = num(of("operating_expenses"));
  if (row.operating_profit === undefined && row.gross_profit !== undefined && costs !== undefined) row.operating_profit = row.gross_profit - costs;
  return [row.net_sales, row.gross_profit, row.operating_profit, row.net].every((v) => v !== undefined) ? row : null;
}

/** Every closed month of the old file that has its main figures, oldest first. */
export function oldClosedMonths(doc: unknown): ClosedMonth[] {
  const book = (doc && typeof doc === "object" ? doc : {}) as PnlBook;
  const company = book.fy2526?.company ?? {};
  const rows = [
    ...Object.keys(company.net_profit?.by_month ?? {}).map((m) => closedMonth(m, (name) => company[name]?.by_month?.[m])),
    ...Object.entries(book.fy2627_months_shoaib ?? {}).map(([m, v]) => (v?._closed === true ? closedMonth(m, (name) => v[name]) : null)),
  ];
  return rows.filter((r): r is ClosedMonth => !!r && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)).sort((a, b) => a.month.localeCompare(b.month));
}

/** The months as a sheet, one row each. A line that none of them has gets no column. */
export function closedMonthsSheet(rows: ClosedMonth[]): string {
  const cols = (Object.keys(LINES) as Line[]).filter((l) => rows.some((r) => r[l] !== undefined));
  return [["month", ...cols].join(","), ...rows.map((r) => [r.month, ...cols.map((c) => r[c] ?? "")].join(","))].join("\n");
}
