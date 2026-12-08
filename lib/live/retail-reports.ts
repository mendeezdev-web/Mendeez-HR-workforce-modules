import { dbSelect } from "@/lib/api/db";
import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { shopTarget } from "@/lib/records/outlet-targets";
import { SHOPS, shopByCode } from "@/lib/shops";
import { addDays, isDay, pktToday } from "@/lib/services/dates";
import { joinSets, pastDays } from "@/lib/services/history";

const FRESH_MS = 60_000;
export const DATA_FROM = "2025-05-15";
const SLOTS = [14, 16, 18, 20, 24] as const;
const EQUAL = [0, 1, 2, 3, 4, 5, 6].map(() => +(1 / 7).toFixed(4));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const REPORT_VIEWS = ["score", "hourly", "day", "cat", "week", "month", "target", "space"] as const;
export const REPORT_PERIODS = ["today", "yest", "week", "mtd", "lm", "l30", "ytd", "custom"] as const;
export const REPORT_CMPS = ["wday", "date", "lym", "prev"] as const;

export type ReportView = (typeof REPORT_VIEWS)[number];
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export type ReportCmp = (typeof REPORT_CMPS)[number];

export const VIEW_LABEL: Record<ReportView, string> = {
  score: "Store scorecard",
  hourly: "Hourly",
  day: "Day-wise",
  cat: "Category",
  week: "Week-wise",
  month: "Month-wise KPIs",
  target: "Month-wise target",
  space: "Store space",
};

export const PERIOD_LABEL: Record<ReportPeriod, string> = {
  today: "Today",
  yest: "Yesterday",
  week: "This week",
  mtd: "Month to date",
  lm: "Last month",
  l30: "Last 30 days",
  ytd: "Financial year",
  custom: "Custom dates",
};

export const CMP_LABEL: Record<ReportCmp, string> = {
  wday: "Same weekdays last year",
  date: "Same dates last year",
  lym: "Full month last year",
  prev: "Previous period",
};

type Cell = { s: number; b: number; pu: number; fu: number; d: number };
type ShopMonth = { target: number; staff: number };
type Space = { sqft: number; frontage: number | null; rent: number; cam: number };

export type ScoreRow = {
  name: string;
  manager: string;
  target: number;
  hasTarget: boolean;
  sales: number;
  ach: number | null;
  variance: number | null;
  share: number | null;
  bills: number;
  qty: number;
  atv: number | null;
  upt: number | null;
  asp: number | null;
  discountPct: number | null;
  compared: number;
  total: boolean;
};

export type HourlySlot = { slot: number; reached: boolean; target: number | null; actual: number; gain: number; diff: number | null };
export type HourlyRow = { name: string; dayTarget: number | null; curveDays: number; slots: HourlySlot[]; ach: number | null; remaining: number | null; total: boolean };

export type DayMetrics = { sales: number; bills: number; paid: number; atv: number | null; upt: number | null; uptFree: number | null };
export type DayShop = { name: string; now: DayMetrics; then: DayMetrics; total: boolean };

export type CatRow = { cat: string; group: string; nowQty: number; nowSales: number; thenQty: number; thenSales: number };

export type KpiRow = {
  label: string;
  detail: string;
  empty: string;
  paid: number;
  free: number;
  sales: number;
  bills: number;
  atv: number | null;
  upt: number | null;
  asp: number | null;
  staff: number | null;
  flagged: boolean;
  perDay: number | null;
  perStaff: number | null;
};

export type TargetRow = {
  label: string;
  detail: string;
  current: boolean;
  future: boolean;
  target: number | null;
  mtd: number | null;
  sales: number;
  ach: number | null;
  mtdAch: number | null;
  remaining: number | null;
  perDayRequired: number | null;
  perDayGoing: number | null;
};

export type SpaceRow = {
  name: string;
  sqft: number;
  frontage: number | null;
  staff: number | null;
  sales: number;
  perSqft: number | null;
  targetPerSqft: number | null;
  perStaff: number | null;
  rent: number;
  cam: number;
  occPerSqft: number | null;
  occPct: number | null;
  total: boolean;
};

export type ReportQuery = {
  view: ReportView;
  period: ReportPeriod;
  cmp: ReportCmp;
  shop: string;
  /** The shops this report covers when no single shop is picked. Null means every shop. */
  within: string[] | null;
  today: string;
  label: string;
  from: string;
  to: string;
  cfrom: string;
  cto: string;
  clabel: string;
  len: number;
  beforeData: boolean;
};

type Feed = {
  index: Map<string, Map<string, Cell>>;
  billing: Record<string, Record<string, number>>;
  names: Record<string, string>;
};

function dim(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dow(iso: string) {
  return new Date(iso + "T00:00:00Z").getUTCDay();
}

function shiftYear(iso: string) {
  const year = +iso.slice(0, 4) - 1;
  const month = +iso.slice(5, 7);
  const day = Math.min(+iso.slice(8), dim(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function fyStart(today: string) {
  const year = today.slice(5, 7) >= "07" ? today.slice(0, 4) : String(+today.slice(0, 4) - 1);
  return `${year}-07-01`;
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function ratio(part: number, whole: number) {
  return whole ? part / whole : null;
}

async function loadTargets() {
  const raw = (await readTargetsConfig()) as { months?: Record<string, { retail?: { stores?: { code?: string; target?: number; staff_count?: number }[] } }> } | null;
  const out: Record<string, Record<string, ShopMonth>> = {};
  for (const [month, block] of Object.entries(raw?.months || {})) {
    out[month] = {};
    for (const store of block.retail?.stores || []) {
      const code = String(store.code || "");
      if (!shopByCode(code)) continue;
      const typed = (await shopTarget(month, code)).target;
      const target = typed && typed > 0 ? typed : Number(store.target) || 0;
      out[month][code] = { target, staff: Number(store.staff_count) || 0 };
    }
  }
  return out;
}

async function loadManagers() {
  const feed = await getCommissionV2();
  const names: Record<string, string> = {};
  for (const row of feed.managers || []) {
    const code = String(row.store_code || "");
    const name = String(row.name || "").trim();
    if (shopByCode(code) && name) names[code] = name;
  }
  return { month: String(feed.month || ""), names };
}

// Store space and rent, one row per shop in app_store_space (doc = the shop's figures). Throws when the table cannot be read.
async function loadSpace(): Promise<Record<string, Space>> {
  const rows = await dbSelect<{ shop_code: string; doc: { sqft?: number; frontage_ft?: number | null; rent?: number; cam?: number } }>(
    "app_store_space",
    "select=shop_code,doc",
  );
  const docs = new Map(rows.map((r) => [r.shop_code, r.doc]));
  const out: Record<string, Space> = {};
  for (const shop of SHOPS) {
    const row = docs.get(shop.code);
    if (!row) continue;
    out[shop.code] = {
      sqft: Number(row.sqft) || 0,
      frontage: row.frontage_ft ? Number(row.frontage_ft) : null,
      rent: Number(row.rent) || 0,
      cam: Number(row.cam) || 0,
    };
  }
  return out;
}

export function readReportQuery(q: { view?: string; period?: string; cmp?: string; shop?: string; from?: string; to?: string }, within: string[] | null = null): ReportQuery {
  const view = (REPORT_VIEWS as readonly string[]).includes(q.view || "") ? (q.view as ReportView) : "score";
  const period = (REPORT_PERIODS as readonly string[]).includes(q.period || "") ? (q.period as ReportPeriod) : "mtd";
  const cmp = (REPORT_CMPS as readonly string[]).includes(q.cmp || "") ? (q.cmp as ReportCmp) : "wday";
  const shop = shopByCode(q.shop || "") && (!within || within.includes(String(q.shop))) ? String(q.shop) : "";
  const today = pktToday();
  const window = periodWindow(period, today, q.from, q.to);
  const compared = compareWindow(cmp, window.from, window.to, window.len);
  return {
    view,
    period,
    cmp,
    shop,
    within,
    today,
    label: window.label,
    from: window.from,
    to: window.to,
    len: window.len,
    cfrom: compared.from,
    cto: compared.to,
    clabel: compared.label,
    beforeData: compared.from < DATA_FROM,
  };
}

function periodWindow(period: ReportPeriod, today: string, from?: string, to?: string) {
  const yesterday = addDays(today, -1);
  const month = today.slice(0, 7);
  const first = `${month}-01`;
  const lastMonthEnd = addDays(first, -1);
  const monday = addDays(today, -((dow(today) + 6) % 7));
  const preset: Record<Exclude<ReportPeriod, "custom">, { from: string; to: string; label: string }> = {
    today: { from: today, to: today, label: "Today" },
    yest: { from: yesterday, to: yesterday, label: "Yesterday" },
    week: { from: monday, to: today, label: "This week" },
    mtd: { from: first, to: today, label: "Month to date" },
    lm: { from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd, label: "Last month" },
    l30: { from: addDays(today, -29), to: today, label: "Last 30 days" },
    ytd: { from: fyStart(today), to: today, label: "Financial year to date" },
  };
  if (period === "custom" && isDay(from) && isDay(to) && from! <= to!) {
    return { from: from!, to: to!, label: "Custom", len: dayCount(from!, to!) };
  }
  const picked = period === "custom" ? preset.mtd : preset[period];
  return { ...picked, len: dayCount(picked.from, picked.to) };
}

function dayCount(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
}

function compareWindow(cmp: ReportCmp, from: string, to: string, len: number) {
  if (cmp === "date") return { from: shiftYear(from), to: shiftYear(to), label: "same dates last year" };
  if (cmp === "prev") return { from: addDays(from, -len), to: addDays(from, -1), label: `the previous ${len} day${len === 1 ? "" : "s"}` };
  if (cmp === "lym") {
    const start = `${+from.slice(0, 4) - 1}${from.slice(4, 7)}-01`;
    const year = +to.slice(0, 4) - 1;
    const month = +to.slice(5, 7);
    const end = `${year}${to.slice(4, 7)}-${String(dim(year, month)).padStart(2, "0")}`;
    return { from: start, to: end, label: "the full month last year" };
  }
  return { from: addDays(from, -364), to: addDays(to, -364), label: "same weekdays last year" };
}

export const PACK = `NOT (
  ISNULL(m.CategoryName,'') IN ('Hanger','Papper Bags')
  OR ISNULL(m.CoBrandName,'') = 'Shopping Bags'
  OR ISNULL(m.CategoryName,'') LIKE '%packag%'
  OR ISNULL(m.ItemName,'') LIKE '%hanger%'
  OR ISNULL(m.ItemName,'') LIKE '%paper bag%'
  OR ISNULL(m.ItemName,'') LIKE '%papper bag%'
  OR ISNULL(m.ItemName,'') LIKE '%poly bag%'
)`;

const LOC_IN = SHOPS.map((shop) => `'${shop.code}'`).join(",");

// One query per minute per process; concurrent requests share the running query (single flight in lib/cache.ts).
async function loadFeed(): Promise<Feed> {
  return cached("retail-reports:feed", FRESH_MS / 1000, buildFeed, SERVE_STALE);
}

async function buildFeed(): Promise<Feed> {
  const today = pktToday();
  const end = addDays(today, 1);
  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const monthStart = `${today.slice(0, 8)}01`;
  // the retail shops' bills from `from` up to (not including) `to`
  const span = (from: string, to: string) => `s.BillDate>='${from}' AND s.BillDate<'${to}' AND s.Location IN (${LOC_IN}) ${ex}`;
  const batchFor = (days: string, months: string) => `
    SELECT CONVERT(varchar(10), CAST(s.BillDate AS date), 23) d, s.Location loc,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty<0 THEN -s.NetSale ELSE 0 END) AS bigint) ret,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
    FROM SalesBI s
    WHERE ${days}
    GROUP BY CONVERT(varchar(10), CAST(s.BillDate AS date), 23), s.Location;
    SELECT CONVERT(varchar(10), CAST(s.BillDate AS date), 23) d, s.Location loc,
      CAST(SUM(CASE WHEN s.NetSale>1 THEN s.Qty ELSE 0 END) AS bigint) pu,
      CAST(SUM(CASE WHEN s.NetSale>=0 AND s.NetSale<=1 AND s.Qty>0 THEN s.Qty ELSE 0 END) AS bigint) fu
    FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode = s.Barcode
    WHERE ${days}
      AND ${PACK}
    GROUP BY CONVERT(varchar(10), CAST(s.BillDate AS date), 23), s.Location;
    SELECT LEFT(CONVERT(varchar(10), CAST(s.BillDate AS date), 23), 7) m, s.Location loc, COUNT(DISTINCT s.SalesPerson) n
    FROM SalesBI s
    WHERE ${months} AND s.NetSale>0
      AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>''
    GROUP BY LEFT(CONVERT(varchar(10), CAST(s.BillDate AS date), 23), 7), s.Location;
  `;
  // Finished days are read once a day and saved (lib/services/history.ts); each rebuild reads only today. The staff count
  // is distinct per month, so the current month is always read whole on the live side.
  const read = async (sql: string) => {
    const request = db.request();
    request.timeout = 120000;
    return ((await request.query(sql)).recordsets || []) as Record<string, unknown>[][];
  };
  const past = await pastDays("retail-reports:feed", today, () => read(batchFor(span(DATA_FROM, today), span(DATA_FROM, monthStart))));
  const live = await read(batchFor(span(today, end), span(monthStart, end)));
  const sets = joinSets(past, live, 3);
  const index = new Map<string, Map<string, Cell>>();
  for (const row of sets[0] || []) {
    const loc = String(row.loc || "");
    const day = String(row.d || "").slice(0, 10);
    if (!shopByCode(loc) || !isDay(day)) continue;
    if (!index.has(loc)) index.set(loc, new Map());
    index.get(loc)!.set(day, {
      s: Math.round(num(row.snet) - num(row.ret)),
      b: num(row.b),
      pu: 0,
      fu: 0,
      d: Math.round(num(row.disc)),
    });
  }
  for (const row of sets[1] || []) {
    const loc = String(row.loc || "");
    const day = String(row.d || "").slice(0, 10);
    if (!shopByCode(loc) || !isDay(day)) continue;
    if (!index.has(loc)) index.set(loc, new Map());
    const cell = index.get(loc)!.get(day) || { s: 0, b: 0, pu: 0, fu: 0, d: 0 };
    cell.pu = Math.round(num(row.pu));
    cell.fu = Math.round(num(row.fu));
    index.get(loc)!.set(day, cell);
  }
  const billing: Record<string, Record<string, number>> = {};
  for (const row of sets[2] || []) {
    const month = String(row.m || "");
    const loc = String(row.loc || "");
    if (!shopByCode(loc) || !/^\d{4}-\d{2}$/.test(month)) continue;
    (billing[month] ||= {})[loc] = num(row.n);
  }
  const feed = { index, billing, names };
  return feed;
}

function codesOf(shop: string, within: string[] | null) {
  return shop ? [shop] : within ?? SHOPS.map((row) => row.code);
}

/** The SQL list of shop locations a report reads. */
function locIn(q: ReportQuery) {
  return q.within ? q.within.map((code) => `'${code}'`).join(",") : LOC_IN;
}

function shopName(code: string, names: Record<string, string>) {
  return names[code] || shopByCode(code)?.name || code;
}

function sum(index: Map<string, Map<string, Cell>>, codes: string[], from: string, to: string) {
  const seen = new Set<string>();
  const total = { s: 0, b: 0, pu: 0, fu: 0, d: 0, days: 0 };
  if (from > to) return total;
  for (const code of codes) {
    const days = index.get(code);
    if (!days) continue;
    for (const [day, row] of days) {
      if (day < from || day > to) continue;
      total.s += row.s;
      total.b += row.b;
      total.pu += row.pu;
      total.fu += row.fu;
      total.d += row.d;
      if (row.s > 0) seen.add(day);
    }
  }
  total.days = seen.size;
  return total;
}

function weekdayWeights(index: Map<string, Map<string, Cell>>, code: string, today: string) {
  const from = addDays(today, -56);
  const weights = [0, 0, 0, 0, 0, 0, 0];
  const days = index.get(code);
  if (days) {
    for (const [day, row] of days) if (day >= from && day < today) weights[dow(day)] += row.s;
  }
  const total = weights.reduce((a, b) => a + b, 0);
  return total > 0 ? weights.map((value) => +(value / total).toFixed(4)) : [...EQUAL];
}

function monthWeight(weights: number[], month: string) {
  const year = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  let total = 0;
  for (let day = 1; day <= dim(year, m); day++) total += weights[new Date(Date.UTC(year, m - 1, day)).getUTCDay()];
  return total || 1;
}

function targetFor(index: Map<string, Map<string, Cell>>, targets: Record<string, Record<string, ShopMonth>>, weights: Map<string, number[]>, code: string, from: string, to: string) {
  const w = weights.get(code) || EQUAL;
  const days = index.get(code);
  const monthSum: Record<string, number> = {};
  const out = { t: 0, covered: 0, days: 0, sales: 0 };
  for (let day = from; day <= to; day = addDays(day, 1)) {
    out.days++;
    const month = day.slice(0, 7);
    const target = targets[month]?.[code]?.target || 0;
    if (!target) continue;
    monthSum[month] ??= monthWeight(w, month);
    out.t += (target * w[dow(day)]) / monthSum[month];
    out.covered++;
    const row = days?.get(day);
    if (row) out.sales += row.s;
  }
  return out;
}

function staffFor(codes: string[], month: string, targets: Record<string, Record<string, ShopMonth>>, billing: Record<string, Record<string, number>>) {
  let n = 0;
  let flagged = false;
  let any = false;
  for (const code of codes) {
    const roster = targets[month]?.[code]?.staff || 0;
    if (roster) {
      n += roster;
      any = true;
    } else if (billing[month]?.[code]) {
      n += billing[month][code];
      flagged = true;
      any = true;
    }
  }
  return { n: any ? n : null, flagged };
}

function metrics(row: { s: number; b: number; pu: number; fu: number }): DayMetrics {
  return {
    sales: row.s,
    bills: row.b,
    paid: row.pu,
    atv: ratio(row.s, row.b),
    upt: ratio(row.pu, row.b),
    uptFree: row.b && row.pu ? (row.pu + row.fu) / row.b : null,
  };
}

function kpiFrom(label: string, detail: string, row: ReturnType<typeof sum>, staff: { n: number | null; flagged: boolean }, empty = ""): KpiRow {
  return {
    label,
    detail,
    empty,
    paid: row.pu,
    free: row.fu,
    sales: row.s,
    bills: row.b,
    atv: ratio(row.s, row.b),
    upt: ratio(row.pu, row.b),
    asp: ratio(row.s, row.pu),
    staff: staff.n,
    flagged: staff.flagged,
    perDay: ratio(row.s, row.days),
    perStaff: staff.n && row.days ? row.s / staff.n / row.days : null,
  };
}

function scoreRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>, managers: Record<string, string>) {
  const codes = codesOf(q.shop, q.within);
  const weights = new Map(codes.map((code) => [code, weekdayWeights(feed.index, code, q.today)]));
  const rows = codes.map((code) => {
    const now = sum(feed.index, [code], q.from, q.to);
    const then = sum(feed.index, [code], q.cfrom, q.cto);
    const goal = targetFor(feed.index, targets, weights, code, q.from, q.to);
    return { code, name: shopName(code, feed.names), now, then, goal, ach: goal.t ? (goal.sales / goal.t) * 100 : null };
  });
  const anyTarget = rows.some((row) => row.ach != null);
  rows.sort((a, b) => (anyTarget ? (b.ach ?? -1) - (a.ach ?? -1) : b.now.s - a.now.s));
  const sales = rows.reduce((total, row) => total + row.now.s, 0);
  const line = (row: (typeof rows)[number], total: boolean): ScoreRow => {
    const variance = row.goal.t ? row.goal.sales - row.goal.t : null;
    return {
      name: row.name,
      manager: total ? "" : managers[row.code] || "",
      target: row.goal.t,
      hasTarget: row.goal.t > 0,
      sales: row.now.s,
      ach: row.ach,
      variance,
      share: total ? 1 : ratio(row.now.s, sales),
      bills: row.now.b,
      qty: row.now.pu,
      atv: ratio(row.now.s, row.now.b),
      upt: ratio(row.now.pu, row.now.b),
      asp: ratio(row.now.s, row.now.pu),
      discountPct: row.now.s + row.now.d > 0 ? (row.now.d / (row.now.s + row.now.d)) * 100 : null,
      compared: row.then.s,
      total,
    };
  };
  const shaped = rows.map((row) => line(row, false));
  const goal = rows.reduce((total, row) => ({ t: total.t + row.goal.t, sales: total.sales + row.goal.sales, covered: 0, days: 0 }), { t: 0, sales: 0, covered: 0, days: 0 });
  const networkNow = sum(feed.index, codes, q.from, q.to);
  const networkThen = sum(feed.index, codes, q.cfrom, q.cto);
  const total = codes.length > 1 ? line({ code: "", name: "Total", now: networkNow, then: networkThen, goal, ach: goal.t ? (goal.sales / goal.t) * 100 : null }, true) : null;
  const monthTarget = codes.reduce((total, code) => total + (targets[q.to.slice(0, 7)]?.[code]?.target || 0), 0);
  const partial = rows.some((row) => row.goal.covered < row.goal.days);
  let fySet = 0;
  const fyMonths: string[] = [];
  if (q.period === "ytd") {
    const start = fyStart(q.today);
    for (const month of Object.keys(targets).sort()) {
      if (`${month}-01` < start) continue;
      const amount = codes.reduce((total, code) => total + (targets[month]?.[code]?.target || 0), 0);
      if (!amount) continue;
      fySet += amount;
      fyMonths.push(MONTHS[+month.slice(5) - 1].slice(0, 3));
    }
  }
  return {
    rows: shaped,
    total,
    many: codes.length > 1,
    partial,
    includesToday: q.to === q.today,
    monthTarget,
    pace: q.period === "mtd" && monthTarget && goal.t ? (goal.sales / goal.t) * monthTarget : null,
    dayTarget: goal.t,
    ach: goal.t ? (goal.sales / goal.t) * 100 : null,
    sales: networkNow.s,
    unnamed: codes.filter((code) => !managers[code]).length,
    fySet,
    fyMonths,
  };
}

async function hourlyRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>) {
  const date = q.from === q.to ? q.from : q.today;
  const dates = [date];
  for (let week = 1; week <= 8; week++) dates.push(addDays(date, -7 * week));
  const list = dates.filter(isDay).map((day) => `'${day}'`).join(",");
  const db = await getPool();
  const names = await loadShopNames(db);
  const request = db.request();
  request.timeout = 90000;
  const batch = await request.query(`
    SELECT CONVERT(varchar(10), CAST(s.BillDate AS date), 23) d, s.Location loc, DATEPART(hour, p.EntryDatetime) h,
      CAST(SUM(s.NetSale) AS bigint) sales
    FROM SalesBI s JOIN tblPosMst p ON p.BillNo = s.BillNo
    WHERE CAST(s.BillDate AS date) IN (${list}) AND p.EntryDatetime IS NOT NULL
      AND s.Location IN (${locIn(q)}) ${retailExclusion(names)}
    GROUP BY CONVERT(varchar(10), CAST(s.BillDate AS date), 23), s.Location, DATEPART(hour, p.EntryDatetime)
  `);
  const byKey = new Map<string, [number, number][]>();
  for (const row of (batch.recordset || []) as Record<string, unknown>[]) {
    const key = `${String(row.d || "").slice(0, 10)}|${String(row.loc || "")}`;
    const listForDay = byKey.get(key) || [];
    listForDay.push([num(row.h), num(row.sales)]);
    byKey.set(key, listForDay);
  }
  const cum = (rows: [number, number][] | undefined, slot: number) => (rows || []).reduce((total, [hour, sales]) => (hour < slot ? total + sales : total), 0);
  const pkt = new Date(Date.now() + 5 * 3600 * 1000);
  const asOf = date < q.today ? 99 : date > q.today ? 0 : pkt.getUTCHours() + pkt.getUTCMinutes() / 60;
  const codes = codesOf(q.shop, q.within);
  const rows = codes.map((code) => {
    const shares = SLOTS.map(() => 0);
    let curveDays = 0;
    for (let week = 1; week <= 8; week++) {
      const past = byKey.get(`${addDays(date, -7 * week)}|${code}`);
      const total = cum(past, 24);
      if (total <= 0) continue;
      curveDays++;
      SLOTS.forEach((slot, index) => {
        shares[index] += cum(past, slot) / total;
      });
    }
    const curve = SLOTS.map((slot, index) => (curveDays ? +(shares[index] / curveDays).toFixed(3) : null));
    const weights = weekdayWeights(feed.index, code, q.today);
    const month = targets[date.slice(0, 7)]?.[code]?.target || 0;
    const dayTarget = month ? Math.round((month * weights[dow(date)]) / monthWeight(weights, date.slice(0, 7))) : null;
    const actuals = byKey.get(`${date}|${code}`);
    let last = 0;
    const slots = SLOTS.map((slot, index) => {
      const reached = asOf >= (slot === 24 ? 23.99 : slot);
      const actual = cum(actuals, slot);
      const share = slot === 24 ? 1 : curve[index];
      const target = dayTarget != null && share != null ? dayTarget * share : null;
      const gain = actual - (index ? cum(actuals, SLOTS[index - 1]) : 0);
      if (reached) last = actual;
      return { slot, reached, target, actual, gain, diff: reached && target != null ? actual - target : null };
    });
    const reachedLast = [...slots].reverse().find((slot) => slot.reached);
    const closing = reachedLast ? reachedLast.actual : 0;
    return {
      name: shopName(code, feed.names),
      dayTarget,
      curveDays,
      slots,
      ach: dayTarget ? (closing / dayTarget) * 100 : null,
      remaining: dayTarget == null ? null : Math.max(0, dayTarget - closing),
      total: false,
      closing,
    };
  });
  let total: HourlyRow | null = null;
  if (rows.length > 1) {
    const dayTarget = rows.reduce((sum, row) => sum + (row.dayTarget || 0), 0);
    let closing = 0;
    const slots = SLOTS.map((slot, index) => {
      const reached = rows.some((row) => row.slots[index].reached);
      const actual = rows.reduce((sum, row) => sum + (row.slots[index].reached ? row.slots[index].actual : 0), 0);
      const target = rows.reduce((sum, row) => sum + (row.slots[index].target || 0), 0);
      const previous = index ? rows.reduce((sum, row) => sum + (row.slots[index - 1].reached ? row.slots[index - 1].actual : 0), 0) : 0;
      if (reached) closing = actual;
      return { slot, reached, target, actual, gain: actual - previous, diff: reached ? actual - target : null };
    });
    total = { name: "Total", dayTarget, curveDays: 0, slots, ach: dayTarget ? (closing / dayTarget) * 100 : null, remaining: Math.max(0, dayTarget - closing), total: true };
  }
  return { date, single: q.from === q.to, rows: rows.map(({ closing: _closing, ...row }) => row), total };
}

async function categoryRows(q: ReportQuery) {
  const db = await getPool();
  const names = await loadShopNames(db);
  const shop = q.shop ? ` AND s.Location='${q.shop}'` : "";
  const to = addDays(q.to, 1);
  const cto = addDays(q.cto, 1);
  const request = db.request();
  request.timeout = 90000;
  const batch = await request.query(`
    SELECT ISNULL(NULLIF(LTRIM(RTRIM(m.CategoryName)),''),'(no category)') cat,
      MIN(ISNULL(m.CoBrandName,'')) grp,
      CAST(SUM(CASE WHEN s.BillDate>='${q.from}' AND s.BillDate<'${to}' AND s.NetSale>1 THEN s.Qty ELSE 0 END) AS bigint) nq,
      CAST(SUM(CASE WHEN s.BillDate>='${q.from}' AND s.BillDate<'${to}' THEN s.NetSale ELSE 0 END) AS bigint) ns,
      CAST(SUM(CASE WHEN s.BillDate>='${q.cfrom}' AND s.BillDate<'${cto}' AND s.NetSale>1 THEN s.Qty ELSE 0 END) AS bigint) tq,
      CAST(SUM(CASE WHEN s.BillDate>='${q.cfrom}' AND s.BillDate<'${cto}' THEN s.NetSale ELSE 0 END) AS bigint) ts
    FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode = s.Barcode
    WHERE ((s.BillDate>='${q.from}' AND s.BillDate<'${to}') OR (s.BillDate>='${q.cfrom}' AND s.BillDate<'${cto}'))
      AND s.Location IN (${locIn(q)}) ${shop} ${retailExclusion(names)}
    GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(m.CategoryName)),''),'(no category)')
  `);
  const rows: CatRow[] = [];
  for (const row of (batch.recordset || []) as Record<string, unknown>[]) {
    const item = { cat: String(row.cat || ""), group: String(row.grp || "").trim(), nowQty: Math.round(num(row.nq)), nowSales: Math.round(num(row.ns)), thenQty: Math.round(num(row.tq)), thenSales: Math.round(num(row.ts)) };
    if (!item.nowQty && !item.nowSales && !item.thenQty && !item.thenSales) continue;
    rows.push(item);
  }
  rows.sort((a, b) => b.nowSales - a.nowSales);
  const total = rows.reduce(
    (sum, row) => ({ nowQty: sum.nowQty + row.nowQty, nowSales: sum.nowSales + row.nowSales, thenQty: sum.thenQty + row.thenQty, thenSales: sum.thenSales + row.thenSales }),
    { nowQty: 0, nowSales: 0, thenQty: 0, thenSales: 0 },
  );
  return { rows, total };
}

function weekRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>) {
  const codes = codesOf(q.shop, q.within);
  const month = q.to.slice(0, 7);
  const year = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  const last = dim(year, m);
  const done = month === q.today.slice(0, 7) ? addDays(q.today, -1) : `${month}-${String(last).padStart(2, "0")}`;
  const staff = staffFor(codes, month, targets, feed.billing);
  const weeks = [
    [1, 7, "Week 1"],
    [8, 14, "Week 2"],
    [15, 21, "Week 3"],
    [22, 28, "Week 4"],
    [29, last, `Days 29–${last}`],
  ] as const;
  const rows: KpiRow[] = [];
  for (const [start, end, label] of weeks) {
    if (start > last) continue;
    const from = `${month}-${String(start).padStart(2, "0")}`;
    let to = `${month}-${String(Math.min(end, last)).padStart(2, "0")}`;
    if (from > done) {
      rows.push(kpiFrom(label, `${start}–${Math.min(end, last)}`, sum(feed.index, [], from, from), staff, "Not started"));
      continue;
    }
    if (to > done) to = done;
    rows.push(kpiFrom(label, `${start}–${Math.min(end, last)}`, sum(feed.index, codes, from, to), staff));
  }
  rows.push(kpiFrom("Month so far", "", sum(feed.index, codes, `${month}-01`, done), staff));
  return { month: `${MONTHS[m - 1]} ${year}`, through: month === q.today.slice(0, 7) ? done : "", rows, flagged: staff.flagged };
}

function monthRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>) {
  const codes = codesOf(q.shop, q.within);
  const year = +q.to.slice(0, 4);
  const rows: KpiRow[] = [];
  let flagged = false;
  for (let month = 1; month <= 12; month++) {
    const ym = `${year}-${String(month).padStart(2, "0")}`;
    const from = `${ym}-01`;
    let to = `${ym}-${String(dim(year, month)).padStart(2, "0")}`;
    const label = MONTHS[month - 1];
    if (from > q.today) {
      rows.push(kpiFrom(label, "", sum(feed.index, [], from, from), { n: null, flagged: false }, "—"));
      continue;
    }
    if (to >= q.today) to = addDays(q.today, -1);
    if (to < DATA_FROM) {
      rows.push(kpiFrom(label, "", sum(feed.index, [], from, from), { n: null, flagged: false }, "No sales before 15 May 2025"));
      continue;
    }
    const staff = staffFor(codes, ym, targets, feed.billing);
    if (staff.flagged) flagged = true;
    const detail = ym === q.today.slice(0, 7) ? "so far" : "";
    rows.push(kpiFrom(label, detail, to >= from ? sum(feed.index, codes, from, to) : sum(feed.index, [], from, from), staff));
  }
  return { year, rows, flagged };
}

function targetRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>) {
  const codes = codesOf(q.shop, q.within);
  const year = +q.to.slice(0, 4);
  const done = addDays(q.today, -1);
  const weights = new Map(codes.map((code) => [code, weekdayWeights(feed.index, code, q.today)]));
  const rows: TargetRow[] = [];
  for (let month = 1; month <= 12; month++) {
    const ym = `${year}-${String(month).padStart(2, "0")}`;
    const from = `${ym}-01`;
    const last = dim(year, month);
    const end = `${ym}-${String(last).padStart(2, "0")}`;
    const target = codes.reduce((total, code) => total + (targets[ym]?.[code]?.target || 0), 0) || null;
    if (from > q.today) {
      rows.push({ label: MONTHS[month - 1], detail: "", current: false, future: true, target, mtd: null, sales: 0, ach: null, mtdAch: null, remaining: null, perDayRequired: null, perDayGoing: null });
      continue;
    }
    const current = ym === q.today.slice(0, 7);
    const to = current ? done : end;
    const sales = to >= from ? sum(feed.index, codes, from, to) : { s: 0, b: 0, pu: 0, fu: 0, d: 0, days: 0 };
    let mtd: number | null = null;
    if (target) {
      mtd = 0;
      for (const code of codes) {
        const w = weights.get(code) || EQUAL;
        let all = 0;
        let past = 0;
        for (let day = 1; day <= last; day++) {
          const date = `${ym}-${String(day).padStart(2, "0")}`;
          const weight = w[dow(date)];
          all += weight;
          if (date <= to) past += weight;
        }
        mtd += (targets[ym]?.[code]?.target || 0) * (all ? past / all : 0);
      }
    }
    const daysLeft = current ? last - +q.today.slice(8) + 1 : 0;
    rows.push({
      label: MONTHS[month - 1],
      detail: current ? done : "",
      current,
      future: false,
      target,
      mtd,
      sales: sales.s,
      ach: target ? (sales.s / target) * 100 : null,
      mtdAch: mtd ? (sales.s / mtd) * 100 : null,
      remaining: target == null ? null : Math.max(0, target - sales.s),
      perDayRequired: current && target != null ? Math.max(0, target - sales.s) / Math.max(1, daysLeft) : null,
      perDayGoing: ratio(sales.s, sales.days),
    });
  }
  return { year, rows };
}

function spaceRows(q: ReportQuery, feed: Feed, targets: Record<string, Record<string, ShopMonth>>, space: Record<string, Space>) {
  const codes = codesOf(q.shop, q.within);
  const weights = new Map(codes.map((code) => [code, weekdayWeights(feed.index, code, q.today)]));
  const month = q.to.slice(0, 7);
  let frac = 0;
  for (let day = q.from; day <= q.to; day = addDays(day, 1)) frac += 1 / dim(+day.slice(0, 4), +day.slice(5, 7));
  const rows: SpaceRow[] = codes.map((code) => {
    const area = space[code] || { sqft: 0, frontage: null, rent: 0, cam: 0 };
    const sales = sum(feed.index, [code], q.from, q.to);
    const goal = targetFor(feed.index, targets, weights, code, q.from, q.to);
    const staff = staffFor([code], month, targets, feed.billing);
    const occ = area.rent + area.cam;
    return {
      name: shopName(code, feed.names),
      sqft: area.sqft,
      frontage: area.frontage,
      staff: staff.n,
      sales: sales.s,
      perSqft: ratio(sales.s, area.sqft),
      targetPerSqft: area.sqft && goal.t ? goal.t / area.sqft : null,
      perStaff: ratio(sales.s, staff.n || 0),
      rent: area.rent,
      cam: area.cam,
      occPerSqft: ratio(occ, area.sqft),
      occPct: q.len >= 7 && sales.s ? (occ * frac * 100) / sales.s : null,
      total: false,
    };
  });
  let flagged = false;
  for (const code of codes) if (staffFor([code], month, targets, feed.billing).flagged) flagged = true;
  let total: SpaceRow | null = null;
  if (rows.length > 1) {
    const sqft = rows.reduce((sum, row) => sum + row.sqft, 0);
    const staff = rows.reduce((sum, row) => sum + (row.staff || 0), 0);
    const sales = rows.reduce((sum, row) => sum + row.sales, 0);
    const target = codes.reduce((sum, code) => sum + targetFor(feed.index, targets, weights, code, q.from, q.to).t, 0);
    const rent = rows.reduce((sum, row) => sum + row.rent, 0);
    const cam = rows.reduce((sum, row) => sum + row.cam, 0);
    total = {
      name: "Total",
      sqft,
      frontage: null,
      staff,
      sales,
      perSqft: ratio(sales, sqft),
      targetPerSqft: sqft && target ? target / sqft : null,
      perStaff: ratio(sales, staff),
      rent,
      cam,
      occPerSqft: ratio(rent + cam, sqft),
      occPct: q.len >= 7 && sales ? ((rent + cam) * frac * 100) / sales : null,
      total: true,
    };
  }
  return { rows, total, flagged, longEnough: q.len >= 7 };
}

export async function getRetailReport(q: ReportQuery) {
  const targets = await loadTargets();
  const managers = await loadManagers();
  if (q.view === "cat") {
    const category = await categoryRows(q);
    return { ...q, category, managerMonth: managers.month };
  }
  const feed = await loadFeed();
  if (q.view === "hourly") return { ...q, hourly: await hourlyRows(q, feed, targets), managerMonth: managers.month };
  if (q.view === "day") {
    const codes = codesOf(q.shop, q.within);
    const rows: DayShop[] = codes.map((code) => ({
      name: shopName(code, feed.names),
      now: metrics(sum(feed.index, [code], q.from, q.to)),
      then: metrics(sum(feed.index, [code], q.cfrom, q.cto)),
      total: false,
    }));
    const total = codes.length > 1 ? { name: "Total", now: metrics(sum(feed.index, codes, q.from, q.to)), then: metrics(sum(feed.index, codes, q.cfrom, q.cto)), total: true } : null;
    return { ...q, days: rows, dayTotal: total, includesToday: q.to === q.today, managerMonth: managers.month };
  }
  if (q.view === "week") return { ...q, week: weekRows(q, feed, targets), managerMonth: managers.month };
  if (q.view === "month") return { ...q, months: monthRows(q, feed, targets), managerMonth: managers.month };
  if (q.view === "target") return { ...q, targets: targetRows(q, feed, targets), managerMonth: managers.month };
  if (q.view === "space") return { ...q, space: spaceRows(q, feed, targets, await loadSpace()), managerMonth: managers.month };
  return { ...q, score: scoreRows(q, feed, targets, managers.names), managerMonth: managers.month };
}
