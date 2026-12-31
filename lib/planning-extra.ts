// Planning reports: which categories are bought together, and how much the stock was corrected at each place. Pure.
import { PAIRS_SHOWN, PAIR_MIN_BILLS, PLANNING_REPORTS_LABEL, SHOPS } from "@/lib/constants";
import type { SoldTogether, StockCorrection } from "@/lib/types";

const num = (value: unknown) => Number(value) || 0;
const text = (value: unknown) => String(value ?? "").trim();
const share = (part: number, whole: number) => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : 0);

/** `rows`: bills that hold both categories. A row of a category with itself is the number of bills that hold it at all. */
export function shapePairs(rows: Record<string, unknown>[]): SoldTogether[] {
  const bills = new Map<string, number>();
  for (const row of rows) if (text(row.a).toLowerCase() === text(row.b).toLowerCase()) bills.set(text(row.a).toLowerCase(), num(row.n));
  return rows
    .filter((row) => text(row.a).toLowerCase() !== text(row.b).toLowerCase() && num(row.n) >= PAIR_MIN_BILLS)
    .flatMap((row) => {
      const billsA = bills.get(text(row.a).toLowerCase());
      const billsB = bills.get(text(row.b).toLowerCase());
      // without the bills of both sides there is no share to show
      if (!billsA || !billsB) return [];
      const together = num(row.n);
      return [{ a: text(row.a), b: text(row.b), together, billsA, billsB, shareA: share(together, billsA), shareB: share(together, billsB) }];
    })
    .sort((x, y) => y.together - x.together || x.a.localeCompare(y.a))
    .slice(0, PAIRS_SHOWN);
}

/** Short and over are shown as plain amounts; GTech stores short with a minus sign. The most pieces short first. */
export function shapeCorrections(rows: Record<string, unknown>[]): StockCorrection[] {
  return rows
    .map((row) => {
      const code = text(row.loc);
      const short = Math.abs(num(row.short_qty));
      const over = Math.abs(num(row.over_qty));
      return {
        code,
        name: SHOPS.find((shop) => shop.code === code)?.name || PLANNING_REPORTS_LABEL[code] || text(row.name) || code,
        short,
        shortValue: Math.abs(num(row.short_value)),
        over,
        overValue: Math.abs(num(row.over_value)),
        net: over - short,
        last: text(row.last_date).slice(0, 10),
      };
    })
    .filter((row) => row.code && (row.short || row.over))
    .sort((x, y) => y.short - x.short);
}
