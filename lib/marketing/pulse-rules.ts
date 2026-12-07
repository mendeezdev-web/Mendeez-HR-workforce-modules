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

// ---- Channel mix: where the orders were placed (Shopify sourceName) ----

export type SourceRow = { d: string; source: string; orders: number; revenue: number };
export type ChannelShare = { source: string; label: string; orders: number; revenue: number; aov: number; sharePct: number; ordersPct: number };
export type ChannelMix = { from: string; to: string; orders: number; revenue: number; channels: ChannelShare[] };

// Shopify's documented source names. Anything else (a number is a sales-channel app's id) is shown as Shopify gives it.
const SOURCE_LABEL: Record<string, string> = {
  web: "Online store",
  pos: "Point of sale",
  shopify_draft_order: "Draft orders",
  iphone: "Shopify iPhone app",
  android: "Shopify Android app",
  "(none)": "No source given",
};

export function sourceLabel(source: string): string {
  if (SOURCE_LABEL[source]) return SOURCE_LABEL[source];
  if (/^\d+$/.test(source)) return `Sales channel app ${source}`;
  return source;
}

/** Orders and revenue by source between `from` and `to` (both included), largest revenue first, with shares. */
export function channelMix(rows: SourceRow[], from: string, to: string): ChannelMix {
  const by = new Map<string, { orders: number; revenue: number }>();
  let orders = 0;
  let revenue = 0;
  for (const r of rows) {
    if (r.d < from || r.d > to) continue;
    const v = by.get(r.source) ?? { orders: 0, revenue: 0 };
    v.orders += r.orders;
    v.revenue += r.revenue;
    by.set(r.source, v);
    orders += r.orders;
    revenue += r.revenue;
  }
  const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
  const channels = [...by.entries()]
    .map(([source, v]) => ({
      source,
      label: sourceLabel(source),
      orders: v.orders,
      revenue: Math.round(v.revenue),
      aov: v.orders ? Math.round(v.revenue / v.orders) : 0,
      sharePct: pct(v.revenue, revenue),
      ordersPct: pct(v.orders, orders),
    }))
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || a.source.localeCompare(b.source));
  return { from, to, orders, revenue: Math.round(revenue), channels };
}

/** The channel mix the Pulse shows: the 7 complete days ending yesterday. */
export function pulseChannelMix(rows: SourceRow[], today: string): ChannelMix {
  const yesterday = addDay(today, -1);
  return channelMix(rows, addDay(yesterday, -6), yesterday);
}
