// The all-channel Overview's sums: date ranges, the compare period, and totals per channel. A port of chRange, chCompare,
// chAgg and renderChannels in the old report (finance-dashboard/ecom-report/index.html); lib/marketing/channel-math.test.ts
// holds it to the old report's own answers. No server imports.
//
// A day nobody supplied is UNKNOWN. It is never counted as zero and never estimated: a channel with unknown days says how
// many it has, and is left out of every comparison.

export const AD_PLATFORMS = [
  { key: "meta", label: "Meta" },
  { key: "google", label: "Google" },
  { key: "tiktok", label: "TikTok" },
  { key: "snapchat", label: "Snapchat" },
] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number]["key"];

export const LAST_CLICK_GROUPS = ["meta", "google", "tiktok", "snapchat", "crm", "direct", "other"] as const;
export type LastClickGroup = (typeof LAST_CLICK_GROUPS)[number];

export type AdDay = { spend: number; orders: number; revenue: number };
/** `products` = gross sales less discounts; `revenue` adds delivery charges. */
export type ShopDay = { orders: number; revenue: number; products: number };
/** Keyed by day (YYYY-MM-DD). A missing key is an unknown day. */
export type DailyBook = {
  platforms: Record<AdPlatform, Record<string, AdDay>>;
  shop: Record<string, ShopDay>;
  lastClick: Record<string, Partial<Record<LastClickGroup, number>>>;
};

export type DayRange = { from: string; to: string };

export const RANGE_PRESETS = [
  { id: "today", label: "Today" },
  { id: "yest", label: "Yesterday" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "mtd", label: "This month" },
  { id: "custom", label: "Custom" },
] as const;
export const COMPARE_MODES = [
  { id: "prev", label: "Previous period" },
  { id: "ly", label: "Same period last year" },
  { id: "none", label: "No comparison" },
] as const;
export type CompareMode = (typeof COMPARE_MODES)[number]["id"];

/** The longest custom range the page reads at once. */
export const MAX_RANGE_DAYS = 184;

const realDay = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
};
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const rangeDays = (r: DayRange) => Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000) + 1;
export function daysOf(r: DayRange): string[] {
  return Array.from({ length: Math.max(0, rangeDays(r)) }, (_, i) => addDays(r.from, i));
}

/** The dates a preset means. "Last 7 days" is the 7 full days before today. A bad custom range falls back to that. */
export function readRange(preset: string | undefined, today: string, from?: string, to?: string): DayRange & { preset: string } {
  const yesterday = addDays(today, -1);
  const week = { from: addDays(today, -7), to: yesterday };
  if (preset === "today") return { preset, from: today, to: today };
  if (preset === "yest") return { preset, from: yesterday, to: yesterday };
  if (preset === "30d") return { preset, from: addDays(today, -30), to: yesterday };
  if (preset === "mtd") return { preset, from: `${today.slice(0, 8)}01`, to: today.slice(8) === "01" ? today : yesterday };
  if (preset === "custom" && realDay(from) && realDay(to)) {
    const end = to > today ? today : to;
    let start = from > end ? end : from;
    if (rangeDays({ from: start, to: end }) > MAX_RANGE_DAYS) start = addDays(end, 1 - MAX_RANGE_DAYS);
    return { preset, from: start, to: end };
  }
  return { preset: preset === "custom" ? "custom" : "7d", ...week };
}

const lastYear = (day: string) => {
  const md = day.slice(4) === "-02-29" ? "-02-28" : day.slice(4);
  return `${Number(day.slice(0, 4)) - 1}${md}`;
};

export function compareRange(r: DayRange, mode: CompareMode): DayRange | null {
  if (mode === "none") return null;
  if (mode === "ly") return { from: lastYear(r.from), to: lastYear(r.to) };
  return { from: addDays(r.from, -rangeDays(r)), to: addDays(r.from, -1) };
}

export type ChannelTotal = {
  spend: number;
  orders: number;
  revenue: number;
  known: number;
  days: number;
  /** every day known */
  full: boolean;
  /** no day known */
  none: boolean;
  cpa: number | null;
  roas: number | null;
};

export function channelTotal(rows: Record<string, AdDay>, r: DayRange): ChannelTotal {
  let spend = 0;
  let orders = 0;
  let revenue = 0;
  let known = 0;
  const days = daysOf(r);
  for (const d of days) {
    const row = rows[d];
    if (!row) continue;
    known++;
    spend += row.spend;
    orders += row.orders;
    revenue += row.revenue;
  }
  return { spend, orders, revenue, known, days: days.length, full: days.length > 0 && known === days.length, none: known === 0, cpa: orders > 0 ? spend / orders : null, roas: spend > 0 ? revenue / spend : null };
}

export type ShopTotal = { revenue: number; products: number; orders: number; aov: number | null; known: number; days: number; full: boolean; lastClick: Record<LastClickGroup, number> | null; lastClickTotal: number };

export function shopTotal(book: DailyBook, r: DayRange): ShopTotal {
  const days = daysOf(r);
  let revenue = 0;
  let products = 0;
  let orders = 0;
  let known = 0;
  let lcKnown = 0;
  const lc = Object.fromEntries(LAST_CLICK_GROUPS.map((k) => [k, 0])) as Record<LastClickGroup, number>;
  for (const d of days) {
    const s = book.shop[d];
    if (s) {
      known++;
      revenue += s.revenue;
      products += s.products;
      orders += s.orders;
    }
    const c = book.lastClick[d];
    if (c) {
      lcKnown++;
      for (const k of LAST_CLICK_GROUPS) lc[k] += c[k] ?? 0;
    }
  }
  const full = days.length > 0 && known === days.length;
  const lcFull = days.length > 0 && lcKnown === days.length;
  return { revenue, products, orders, aov: orders > 0 ? revenue / orders : null, known, days: days.length, full, lastClick: lcFull ? lc : null, lastClickTotal: lcFull ? LAST_CLICK_GROUPS.reduce((a, k) => a + lc[k], 0) : 0 };
}

export type OverviewRow = ChannelTotal & { key: AdPlatform; label: string; lastClick: number | null; lastClickBefore: number | null; before: ChannelTotal | null; like: boolean };
type Sum = { spend: number; orders: number; revenue: number };
export type Overview = {
  range: DayRange;
  compare: DayRange | null;
  rows: OverviewRow[];
  shop: ShopTotal;
  shopBefore: ShopTotal | null;
  /** channels with at least one known day */
  total: Sum;
  /** channels known on every day of BOTH periods: the only ones a change is worked out on */
  like: { now: Sum; before: Sum; labels: string[]; all: boolean };
  /** every channel known on every day */
  complete: boolean;
  blendedRoas: number | null;
  blendedChange: { now: number; before: number } | null;
  notFromAdsPct: number | null;
  notFromAdsPctBefore: number | null;
  /** what the platforms claim, as a share of Shopify revenue */
  claimPct: number | null;
};

const add = (rows: Sum[]): Sum => rows.reduce((a, b) => ({ spend: a.spend + b.spend, orders: a.orders + b.orders, revenue: a.revenue + b.revenue }), { spend: 0, orders: 0, revenue: 0 });
const notFromAds = (s: ShopTotal | null) =>
  s?.lastClick && s.lastClickTotal > 0 ? (100 * (s.lastClickTotal - AD_PLATFORMS.reduce((a, p) => a + s.lastClick![p.key], 0))) / s.lastClickTotal : null;

export function overview(book: DailyBook, range: DayRange, mode: CompareMode): Overview {
  const compare = compareRange(range, mode);
  const shop = shopTotal(book, range);
  const shopBefore = compare ? shopTotal(book, compare) : null;
  const rows = AD_PLATFORMS.map((p): OverviewRow => {
    const now = channelTotal(book.platforms[p.key], range);
    const before = compare ? channelTotal(book.platforms[p.key], compare) : null;
    return { key: p.key, label: p.label, ...now, before, like: !!before && now.full && before.full, lastClick: shop.lastClick ? shop.lastClick[p.key] : null, lastClickBefore: shopBefore?.lastClick ? shopBefore.lastClick[p.key] : null };
  });
  const have = rows.filter((r) => !r.none);
  const likeRows = rows.filter((r) => r.like);
  const total = add(have);
  const now = add(likeRows);
  const before = add(likeRows.map((r) => r.before!));
  return {
    range,
    compare,
    rows,
    shop,
    shopBefore,
    total,
    like: { now, before, labels: likeRows.map((r) => r.label), all: likeRows.length > 0 && likeRows.length === have.length },
    complete: rows.every((r) => r.full),
    blendedRoas: total.spend > 0 && shop.full ? shop.revenue / total.spend : null,
    blendedChange: now.spend > 0 && before.spend > 0 && shop.full && shopBefore?.full ? { now: shop.revenue / now.spend, before: shopBefore.revenue / before.spend } : null,
    notFromAdsPct: notFromAds(shop),
    notFromAdsPctBefore: notFromAds(shopBefore),
    claimPct: shop.full && shop.revenue > 0 && total.revenue > 0 ? (100 * total.revenue) / shop.revenue : null,
  };
}

/** The change from `before` to `now` in percent; null when there is nothing fair to compare. */
export function changePct(now: number | null | undefined, before: number | null | undefined): number | null {
  if (now == null || before == null || !Number.isFinite(now) || !Number.isFinite(before) || before === 0) return null;
  return (100 * (now - before)) / Math.abs(before);
}

/** Which kind of visit brought the order (Shopify's referring_channel). Same groups as the old report. */
export function lastClickGroup(channel: unknown): LastClickGroup {
  const s = String(channel ?? "").toLowerCase().trim();
  if (!s || s === "direct" || s === "unattributed" || s === "unknown" || s === "(none)" || s === "_none_") return "direct";
  // a bare campaign number as the source is a Meta ad link
  if (/^(facebook|instagram|fb|ig|meta|an|messenger|threads)$/.test(s) || /^\d{12,}$/.test(s)) return "meta";
  if (/^(google|youtube|googlesyndication|doubleclick)$/.test(s)) return "google";
  if (s === "tiktok") return "tiktok";
  if (s === "snapchat") return "snapchat";
  if (/mergn|klaviyo|shopify_email|^sms$|^its$|push|email|gmail|whatsapp|mumara/.test(s)) return "crm";
  return "other";
}
