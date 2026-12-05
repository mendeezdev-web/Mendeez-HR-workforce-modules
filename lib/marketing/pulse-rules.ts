// The Pulse numbers: yesterday against the 7 days before it. Pure. The daily rows come from the e-com snapshot, which is
// Shopify's placed orders by Pakistan date.

export type DayRow = { d: string; orders: number; revenue: number };
export type Span = { days: number; orders: number; revenue: number; aov: number };
export type Pulse = {
  today: string;
  yesterday: Span;
  weekAvgRevenue: number;
  weekAvgOrders: number;
  deltaPct: number | null;
};

/** The date `n` days from `iso` (YYYY-MM-DD). */
export function addDay(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return date.toISOString().slice(0, 10);
}

/** Sums the rows whose date falls between `from` and `to`, both included. AOV is revenue over orders. */
export function spanOf(rows: DayRow[], from: string, to: string): Span {
  let orders = 0;
  let revenue = 0;
  let days = 0;
  for (const row of rows) {
    if (row.d < from || row.d > to) continue;
    orders += row.orders;
    revenue += row.revenue;
    days += 1;
  }
  return { days, orders, revenue, aov: orders ? Math.round(revenue / orders) : 0 };
}

/** Yesterday, and the 7 days before it, from the rows. The week average divides by 7 even if a day is missing. */
export function pulseFor(rows: DayRow[], today: string): Pulse {
  const yesterday = addDay(today, -1);
  const yesterdaySpan = spanOf(rows, yesterday, yesterday);
  const week = spanOf(rows, addDay(yesterday, -7), addDay(yesterday, -1));
  const weekAvgRevenue = Math.round(week.revenue / 7);
  const weekAvgOrders = Math.round((week.orders / 7) * 10) / 10;
  const deltaPct = weekAvgRevenue ? Math.round(((yesterdaySpan.revenue - weekAvgRevenue) / weekAvgRevenue) * 1000) / 10 : null;
  return { today, yesterday: yesterdaySpan, weekAvgRevenue, weekAvgOrders, deltaPct };
}
