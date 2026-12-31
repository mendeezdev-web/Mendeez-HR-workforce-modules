// Planning > Month to month: the same month in two years, in total and by category, and next year at a growth the reader
// types. Pure: the page reads the feed (lib/live/month-to-month.ts) and the Shopify history and passes them in.
//
// Three rules:
//  - A figure that is not known is null and shows as "n/a". It is never zero and never an estimate.
//  - GTech holds almost no online orders for October 2025 to March 2026. Those months use Shopify's total, and have no
//    online pieces and no online categories.
//  - The month in progress is shown to date and is never compared with a full month.
import { MONTH_CHANNELS, MONTH_GROWTH_DEFAULT, MONTH_MEASURES, ONLINE_MONTH_MIN_SHARE } from "@/lib/constants";
import type { MonthChannel, MonthCompareLine, MonthMeasure, MonthPair, MonthQuery, MonthSalesFeed, MonthSalesRow, MonthToMonth, OnlineHistory } from "@/lib/types";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const key = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

/** The years that can be compared with the one before, newest first. */
export function monthYears(feed: MonthSalesFeed): number[] {
  const held = new Set(feed.shopMonths.map((ym) => Number(ym.slice(0, 4))));
  return [...held].filter((year) => held.has(year - 1)).sort((a, b) => b - a);
}

/** The last finished month of `year`, 0 when none is finished. */
export function lastDone(year: number, today: string): number {
  const now = Number(today.slice(0, 4));
  if (year < now) return 12;
  return year > now ? 0 : Number(today.slice(5, 7)) - 1;
}

export function readMonthQuery(raw: { year?: string; ch?: string; m?: string; cat?: string; month?: string; growth?: string }, feed: MonthSalesFeed): MonthQuery {
  const years = monthYears(feed);
  // In January the new year has nothing to compare yet, so the page opens on the year that just ended.
  const first = years.find((year) => lastDone(year, feed.today) > 0) ?? years[0] ?? Number(feed.today.slice(0, 4));
  const growth = raw.growth?.trim() ? Number(raw.growth) : NaN;
  const month = Number(raw.month);
  return {
    year: years.includes(Number(raw.year)) ? Number(raw.year) : first,
    channel: MONTH_CHANNELS.some(([id]) => id === raw.ch) ? (raw.ch as MonthChannel) : "shops",
    measure: MONTH_MEASURES.some(([id]) => id === raw.m) ? (raw.m as MonthMeasure) : "net",
    cat: feed.rows.some((row) => row.cat === raw.cat) ? String(raw.cat) : "",
    month: MONTHS.includes(month) ? month : 0,
    growth: Number.isFinite(growth) && growth >= -90 && growth <= 500 ? growth : MONTH_GROWTH_DEFAULT,
  };
}

/**
 * The months whose online sales GTech does not hold properly, with Shopify's total, or null when that is not known
 * either. Without the history no month can be checked, so every month is unknown.
 */
export function onlineGaps(feed: MonthSalesFeed, history: OnlineHistory | null): Map<string, number | null> {
  const gaps = new Map<string, number | null>();
  const months = history?.months;
  for (const ym of new Set([...feed.shopMonths, ...Object.keys(feed.onlineOrders)])) {
    const orders = feed.onlineOrders[ym] || 0;
    const booked = months?.find((row) => row.month === ym);
    if (!months?.length) gaps.set(ym, null);
    else if (booked?.orders && orders < ONLINE_MONTH_MIN_SHARE * booked.orders) gaps.set(ym, booked.partial ? null : booked.booked ?? null);
    else if (!orders) gaps.set(ym, null);
  }
  return gaps;
}

function growthOf(before: number | null, now: number | null): number | null {
  return before == null || now == null || before <= 0 ? null : Math.round((1000 * (now - before)) / before) / 10;
}

/** The sum, or null when there is nothing to add or one part is not known. */
function total(values: (number | null)[]): number | null {
  if (!values.length) return null;
  let sum = 0;
  for (const value of values) {
    if (value == null) return null;
    sum += value;
  }
  return sum;
}

export function monthToMonth(feed: MonthSalesFeed, history: OnlineHistory | null, query: MonthQuery): MonthToMonth {
  const { year, channel, measure } = query;
  const gaps = onlineGaps(feed, history);
  const shopMonths = new Set(feed.shopMonths);
  const cells = new Map<string, MonthSalesRow>();
  const totals = new Map<string, MonthSalesRow>();
  for (const row of feed.rows) {
    cells.set(`${row.ym}|${row.cat}`, row);
    const sum = totals.get(row.ym) ?? { ym: row.ym, cat: "", shopNet: 0, shopUnits: 0, onlineNet: 0, onlineUnits: 0 };
    sum.shopNet += row.shopNet;
    sum.shopUnits += row.shopUnits;
    sum.onlineNet += row.onlineNet;
    sum.onlineUnits += row.onlineUnits;
    totals.set(row.ym, sum);
  }

  /** One month's figure for a category, or for all of them when `cat` is empty. */
  const value = (ym: string, cat: string): number | null => {
    const row = cat ? cells.get(`${ym}|${cat}`) : totals.get(ym);
    const shops = shopMonths.has(ym) ? (measure === "net" ? row?.shopNet : row?.shopUnits) ?? 0 : null;
    if (channel === "shops") return shops;
    const online = gaps.has(ym)
      ? (!cat && measure === "net" ? gaps.get(ym) ?? null : null)
      : feed.onlineOrders[ym] ? (measure === "net" ? row?.onlineNet : row?.onlineUnits) ?? 0 : null;
    if (channel === "online") return online;
    return shops == null || online == null ? null : shops + online;
  };

  const thisMonth = feed.today.slice(0, 7);
  const stateOf = (month: number) => {
    const ym = key(year, month);
    return ym < thisMonth ? "done" as const : ym === thisMonth ? "running" as const : "ahead" as const;
  };
  const pair = (months: number[], cat: string, compare = true): MonthPair => {
    const before = total(months.map((month) => value(key(year - 1, month), cat)));
    const now = total(months.map((month) => value(key(year, month), cat)));
    return { before, now, growth: compare ? growthOf(before, now) : null };
  };

  const lines: MonthCompareLine[] = MONTHS.map((month) => {
    const state = stateOf(month);
    const found = pair([month], query.cat, state === "done");
    // A finished month is planned on itself. One that is not finished is planned on last year's, and marked.
    const base = state === "done" ? found.now : found.before;
    return { ...found, month, state, plan: base == null ? null : base * (1 + query.growth / 100), planOnLastYear: state !== "done" };
  });

  const done = lastDone(year, feed.today);
  const finished = MONTHS.filter((month) => month <= done);
  const period = query.month ? stateOf(query.month) : done ? "done" : "ahead";
  const picked = query.month ? [query.month] : finished;
  const categories = [...new Set(feed.rows.map((row) => row.cat))]
    .map((cat) => ({ cat, ...pair(picked, cat, period === "done") }))
    .filter((row) => row.before !== 0 || row.now !== 0)
    .filter((row) => row.before != null || row.now != null)
    .sort((a, b) => (b.now ?? b.before ?? 0) - (a.now ?? a.before ?? 0) || a.cat.localeCompare(b.cat));

  const compared = MONTHS.flatMap((month) => [key(year - 1, month), key(year, month)]).filter((ym) => gaps.has(ym)).sort();
  return {
    query,
    years: monthYears(feed),
    done,
    lines,
    toDate: pair(finished, query.cat),
    planYear: total(lines.map((line) => line.plan)),
    categories,
    period,
    shopifyMonths: compared.filter((ym) => gaps.get(ym) != null),
    unknownMonths: compared.filter((ym) => gaps.get(ym) == null),
  };
}
