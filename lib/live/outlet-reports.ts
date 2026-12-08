import { CMP_LABEL, PERIOD_LABEL, readReportQuery, type ReportCmp, type ReportPeriod, type ReportQuery } from "@/lib/live/retail-reports";
import { getOutletReportFeed } from "@/lib/live/outlet-report-feed";
import { listRosterMonths } from "@/lib/records/roster";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { SHOPS, shopByCode } from "@/lib/shops";
import { shopTarget } from "@/lib/records/outlet-targets";
import { addDays } from "@/lib/services/dates";
import { dayMetrics, dayTargetFor, hourlySlots, perStaffPerDay, reachedHour, slotCurve, type HourlySlot } from "@/lib/live/outlet-report-calc";

/** the numbers come from the live outlet feed; the saved roster placements come from Supabase */
const FRESH_MS = 60_000;
const EQUAL = [0, 1, 2, 3, 4, 5, 6].map(() => +(1 / 7).toFixed(4));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const OUTLET_VIEWS = ["score", "hourly", "day", "cat", "week", "month", "target"] as const;
export type OutletView = (typeof OUTLET_VIEWS)[number];
export const OUTLET_VIEW_LABEL: Record<OutletView, string> = {
  score: "Scorecard",
  hourly: "Hourly",
  day: "Day-wise",
  cat: "Category",
  week: "Week",
  month: "Month",
  target: "Month target",
};

type Day = { s: number; b: number; disc: number; pu: number; fu: number };
type Hour = { h: number; s: number; b: number; pu: number };
type Cat = { d: string; cat: string; group: string; qty: number; sales: number };

type Pack = {
  at: number;
  saved: string;
  asOf: string;
  days: Map<string, Map<string, Day>>;
  hours: Map<string, Map<string, Hour[]>>;
  cats: Map<string, Cat[]>;
  targets: Record<string, Record<string, { target: number; staff: number }>>;
  managers: Record<string, Record<string, string>>;
  billers: Map<string, number>;
};

const caches = new Map<string, Pack>();

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function dow(iso: string) {
  return new Date(iso + "T00:00:00Z").getUTCDay();
}

function dim(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

async function load(code: string): Promise<Pack> {
  const feed = await getOutletReportFeed(code);
  const targetsFile = (await readTargetsConfig()) || {};
  const days = new Map<string, Map<string, Day>>();
  // one shop per page, so every map holds a single entry - the shape the views already read
  const shopDays = new Map<string, Day>();
  for (const row of feed.days) {
    if (!row.d) continue;
    shopDays.set(row.d, { s: Math.round(row.s - row.ret), b: row.b, disc: row.disc, pu: row.pu, fu: row.fu });
  }
  days.set(code, shopDays);
  const hours = new Map<string, Map<string, Hour[]>>();
  const byDay = new Map<string, Hour[]>();
  for (const row of feed.hours) {
    const list = byDay.get(row.d) || [];
    list.push({ h: row.h, s: row.s, b: row.b, pu: row.pu });
    byDay.set(row.d, list);
  }
  hours.set(code, byDay);
  const cats = new Map<string, Cat[]>();
  const shopCats: Cat[] = [];
  for (const row of feed.cats) {
    const cat = feed.categories[row.cat] || "(no category)";
    shopCats.push({ d: row.d, cat, group: text(feed.groups[cat]), qty: row.qty, sales: row.sales });
  }
  cats.set(code, shopCats);
  const targets: Pack["targets"] = {};
  const months = targetsFile.months && typeof targetsFile.months === "object" ? (targetsFile.months as Record<string, unknown>) : {};
  for (const [month, value] of Object.entries(months)) {
    if (!value || typeof value !== "object") continue;
    const retail = (value as Record<string, unknown>).retail;
    const stores = retail && typeof retail === "object" ? (retail as Record<string, unknown>).stores : [];
    for (const store of Array.isArray(stores) ? stores : []) {
      if (!store || typeof store !== "object") continue;
      const row = store as Record<string, unknown>;
      const storeCode = text(row.code);
      if (!shopByCode(storeCode)) continue;
      // staff as the old app read it: the roster count, else the names listed
      const staff = n(row.staff_count) || (Array.isArray(row.staff) ? row.staff.length : 0);
      (targets[month] ||= {})[storeCode] = { target: n(row.target), staff };
    }
  }
  // a target typed on the shop targets page wins over the file, the same as the /retail reports
  for (const month of Object.keys(targets)) {
    if (!targets[month][code]) continue;
    try {
      const typed = (await shopTarget(month, code)).target;
      if (typed && typed > 0) targets[month][code].target = typed;
    } catch {
      /* the database is unreachable: keep the file's target */
    }
  }
  const managers: Pack["managers"] = {};
  try {
    const overrides: Record<string, unknown> = { months: await listRosterMonths() };
    const saved = overrides.months && typeof overrides.months === "object" ? (overrides.months as Record<string, unknown>) : {};
    const names = feed.staff_names;
    for (const [month, value] of Object.entries(saved)) {
      if (!value || typeof value !== "object") continue;
      const shops = (value as Record<string, unknown>).shops;
      if (!shops || typeof shops !== "object") continue;
      for (const [code, shop] of Object.entries(shops as Record<string, unknown>)) {
        if (!shop || typeof shop !== "object") continue;
        const manager = text((shop as Record<string, unknown>).manager);
        if (manager) (managers[month] ||= {})[code] = text(names[manager]) || manager;
      }
    }
  } catch {
    /* a missing roster leaves the manager blank */
  }
  const counted = new Map<string, number>();
  for (const [month, people] of Object.entries(feed.billers)) counted.set(`${month}|${code}`, people);
  return {
    at: Date.now(),
    saved: feed.generated,
    asOf: feed.as_of,
    days,
    hours,
    cats,
    targets,
    managers,
    billers: counted,
  };
}

async function held(code: string) {
  const hit = caches.get(code);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit;
  const pack = await load(code);
  caches.set(code, pack);
  return pack;
}

function weightsFor(days: Map<string, Day>, today: string) {
  const from = addDays(today, -56);
  const weights = [0, 0, 0, 0, 0, 0, 0];
  for (const [day, row] of days) if (day >= from && day < today) weights[dow(day)] += row.s;
  const total = weights.reduce((sum, value) => sum + value, 0);
  return total > 0 ? weights.map((value) => +(value / total).toFixed(4)) : [...EQUAL];
}

function monthWeight(weights: number[], month: string) {
  const year = +month.slice(0, 4);
  const m = +month.slice(5, 7);
  let total = 0;
  for (let day = 1; day <= dim(year, m); day++) total += weights[new Date(Date.UTC(year, m - 1, day)).getUTCDay()];
  return total || 1;
}

function sumRange(days: Map<string, Day>, from: string, to: string) {
  const total = { s: 0, b: 0, disc: 0, pu: 0, fu: 0, days: 0 };
  if (from > to) return total;
  for (const [day, row] of days) {
    if (day < from || day > to) continue;
    total.s += row.s;
    total.b += row.b;
    total.disc += row.disc;
    total.pu += row.pu;
    total.fu += row.fu;
    if (row.s > 0) total.days += 1;
  }
  return total;
}

function targetFor(days: Map<string, Day>, targets: Pack["targets"], weights: number[], code: string, from: string, to: string) {
  const monthSum: Record<string, number> = {};
  const out = { t: 0, covered: 0, days: 0, sales: 0 };
  for (let day = from; day <= to; day = addDays(day, 1)) {
    out.days += 1;
    const month = day.slice(0, 7);
    const target = targets[month]?.[code]?.target || 0;
    if (!target) continue;
    monthSum[month] ??= monthWeight(weights, month);
    out.t += (target * weights[dow(day)]) / monthSum[month];
    out.covered += 1;
    out.sales += days.get(day)?.s || 0;
  }
  return out;
}

function staffCount(pack: Pack, code: string, month: string) {
  const roster = pack.targets[month]?.[code]?.staff || 0;
  if (roster) return { n: roster, flagged: false };
  const billed = pack.billers.get(`${month}|${code}`) || 0;
  return billed ? { n: billed, flagged: true } : { n: null, flagged: false };
}

function kpi(label: string, detail: string, row: ReturnType<typeof sumRange>, staff: { n: number | null; flagged: boolean }, empty = "") {
  return {
    label,
    detail,
    empty,
    sales: row.s,
    bills: row.b,
    paid: row.pu,
    free: row.fu,
    atv: row.b ? row.s / row.b : null,
    upt: row.b ? row.pu / row.b : null,
    asp: row.pu ? row.s / row.pu : null,
    perDay: row.days ? row.s / row.days : null,
    perStaff: perStaffPerDay(row.s, staff.n, row.days),
    staff: staff.n,
    flagged: staff.flagged,
  };
}

export type OutletReport = {
  code: string;
  name: string;
  query: ReportQuery;
  saved: string;
  asOf: string;
  manager: string;
  error: string;
  score: {
    sales: number;
    compared: number;
    bills: number;
    paid: number;
    free: number;
    atv: number | null;
    upt: number | null;
    asp: number | null;
    discountPct: number | null;
    target: number;
    covered: number;
    days: number;
    ach: number | null;
    variance: number | null;
  } | null;
  hourly: {
    date: string;
    today: boolean;
    single: boolean;
    dayTarget: number | null;
    curveDays: number;
    slots: HourlySlot[];
    ach: number | null;
    remaining: number | null;
  } | null;
  day: { now: ReturnType<typeof dayMetrics>; then: ReturnType<typeof dayMetrics> } | null;
  categories: { cat: string; group: string; nowQty: number; nowSales: number; thenQty: number; thenSales: number }[];
  catTotal: { nowQty: number; nowSales: number; thenQty: number; thenSales: number } | null;
  weeks: { month: string; through: string; rows: ReturnType<typeof kpi>[]; flagged: boolean } | null;
  months: { year: number; rows: ReturnType<typeof kpi>[]; flagged: boolean } | null;
  targets: { year: number; rows: { label: string; detail: string; current: boolean; future: boolean; target: number | null; mtd: number | null; sales: number; ach: number | null; mtdAch: number | null; remaining: number | null; perDayRequired: number | null; perDayGoing: number | null }[] } | null;
};

export function outletReportHref(q: ReportQuery, next: { view?: OutletView; period?: ReportPeriod; cmp?: ReportCmp }) {
  const view = next.view || (OUTLET_VIEWS.includes(q.view as OutletView) ? (q.view as OutletView) : "score");
  const period = next.period || q.period;
  const cmp = next.cmp || q.cmp;
  const params = new URLSearchParams();
  params.set("shop", q.shop);
  if (view !== "score") params.set("view", view);
  if (period !== "mtd") params.set("period", period);
  if (cmp !== "wday") params.set("cmp", cmp);
  if (period === "custom") {
    params.set("from", q.from);
    params.set("to", q.to);
  }
  return `/outlets/reports?${params.toString()}`;
}

export async function getOutletReport(code: string, raw: { view?: string; period?: string; cmp?: string; from?: string; to?: string }): Promise<OutletReport> {
  const shop = shopByCode(code);
  const query = readReportQuery({ ...raw, shop: code, view: raw.view === "space" ? "score" : raw.view });
  const empty = (error: string): OutletReport => ({
    code,
    name: shop?.name || code,
    query,
    saved: "",
    asOf: "",
    manager: "",
    error,
    score: null,
    hourly: null,
    day: null,
    categories: [],
    catTotal: null,
    weeks: null,
    months: null,
    targets: null,
  });
  if (!shop) return empty("Pick a shop.");
  let pack: Pack;
  try {
    pack = await held(shop.code);
  } catch {
    return empty("This shop's reports are not on this server.");
  }
  const days = pack.days.get(shop.code) || new Map<string, Day>();
  const view = (OUTLET_VIEWS as readonly string[]).includes(query.view) ? (query.view as OutletView) : "score";
  const weights = weightsFor(days, query.today);
  const month = query.to.slice(0, 7);
  const base: OutletReport = {
    ...empty(""),
    saved: pack.saved,
    asOf: pack.asOf,
    manager: pack.managers[month]?.[shop.code] || "",
  };
  if (view === "hourly") {
    // one day: the day picked, else today so far (as the old app did)
    const single = query.from === query.to;
    const date = single ? query.from : query.today;
    const shopHours = pack.hours.get(shop.code);
    const { curve, curveDays } = slotCurve([1, 2, 3, 4, 5, 6, 7, 8].map((week) => shopHours?.get(addDays(date, -7 * week))));
    const dayTarget = dayTargetFor(pack.targets[date.slice(0, 7)]?.[shop.code]?.target || 0, weights, date);
    const pkt = new Date(Date.now() + 5 * 3600 * 1000);
    const asOfHour = reachedHour(date, query.today, pkt.getUTCHours() + pkt.getUTCMinutes() / 60);
    const result = hourlySlots(dayTarget, curve, shopHours?.get(date), asOfHour);
    base.hourly = { date, today: date === query.today, single, dayTarget, curveDays, ...result };
    return base;
  }
  if (view === "day") {
    base.day = { now: dayMetrics(sumRange(days, query.from, query.to)), then: dayMetrics(sumRange(days, query.cfrom, query.cto)) };
    return base;
  }
  if (view === "cat") {
    const grouped = new Map<string, OutletReport["categories"][number]>();
    for (const row of pack.cats.get(shop.code) || []) {
      const now = row.d >= query.from && row.d <= query.to;
      const then = row.d >= query.cfrom && row.d <= query.cto;
      if (!now && !then) continue;
      const item = grouped.get(row.cat) || { cat: row.cat, group: row.group, nowQty: 0, nowSales: 0, thenQty: 0, thenSales: 0 };
      if (now) {
        item.nowQty += row.qty;
        item.nowSales += row.sales;
      }
      if (then) {
        item.thenQty += row.qty;
        item.thenSales += row.sales;
      }
      grouped.set(row.cat, item);
    }
    base.categories = [...grouped.values()].sort((a, b) => b.nowSales - a.nowSales || a.cat.localeCompare(b.cat));
    base.catTotal = base.categories.reduce(
      (total, row) => ({ nowQty: total.nowQty + row.nowQty, nowSales: total.nowSales + row.nowSales, thenQty: total.thenQty + row.thenQty, thenSales: total.thenSales + row.thenSales }),
      { nowQty: 0, nowSales: 0, thenQty: 0, thenSales: 0 },
    );
    return base;
  }
  if (view === "week") {
    const year = +month.slice(0, 4);
    const m = +month.slice(5, 7);
    const last = dim(year, m);
    const done = month === query.today.slice(0, 7) ? addDays(query.today, -1) : `${month}-${String(last).padStart(2, "0")}`;
    const staff = staffCount(pack, shop.code, month);
    const bands = [[1, 7, "Week 1"], [8, 14, "Week 2"], [15, 21, "Week 3"], [22, 28, "Week 4"], [29, last, `Days 29–${last}`]] as const;
    const rows = [];
    for (const [start, end, label] of bands) {
      if (start > last) continue;
      const from = `${month}-${String(start).padStart(2, "0")}`;
      let to = `${month}-${String(Math.min(end, last)).padStart(2, "0")}`;
      if (from > done) {
        rows.push(kpi(label, `${start}–${Math.min(end, last)}`, sumRange(days, from, from), staff, "Not started"));
        continue;
      }
      if (to > done) to = done;
      rows.push(kpi(label, `${start}–${Math.min(end, last)}`, sumRange(days, from, to), staff));
    }
    rows.push(kpi("Month so far", "", sumRange(days, `${month}-01`, done), staff));
    base.weeks = { month: `${MONTHS[m - 1]} ${year}`, through: month === query.today.slice(0, 7) ? done : "", rows, flagged: staff.flagged };
    return base;
  }
  if (view === "month") {
    const year = +query.to.slice(0, 4);
    const rows = [];
    let flagged = false;
    for (let index = 1; index <= 12; index++) {
      const ym = `${year}-${String(index).padStart(2, "0")}`;
      const from = `${ym}-01`;
      let to = `${ym}-${String(dim(year, index)).padStart(2, "0")}`;
      if (from > query.today) {
        rows.push(kpi(MONTHS[index - 1], "", sumRange(days, from, from), { n: null, flagged: false }, "—"));
        continue;
      }
      if (to >= query.today) to = addDays(query.today, -1);
      if (to < "2025-05-15") {
        rows.push(kpi(MONTHS[index - 1], "", sumRange(days, from, from), { n: null, flagged: false }, "No sales before 15 May 2025"));
        continue;
      }
      const staff = staffCount(pack, shop.code, ym);
      if (staff.flagged) flagged = true;
      rows.push(kpi(MONTHS[index - 1], ym === query.today.slice(0, 7) ? "so far" : "", to >= from ? sumRange(days, from, to) : sumRange(days, from, from), staff));
    }
    base.months = { year, rows, flagged };
    return base;
  }
  if (view === "target") {
    const year = +query.to.slice(0, 4);
    const done = addDays(query.today, -1);
    const rows = [];
    for (let index = 1; index <= 12; index++) {
      const ym = `${year}-${String(index).padStart(2, "0")}`;
      const from = `${ym}-01`;
      const last = dim(year, index);
      const end = `${ym}-${String(last).padStart(2, "0")}`;
      const target = pack.targets[ym]?.[shop.code]?.target || null;
      if (from > query.today) {
        rows.push({ label: MONTHS[index - 1], detail: "", current: false, future: true, target, mtd: null, sales: 0, ach: null, mtdAch: null, remaining: null, perDayRequired: null, perDayGoing: null });
        continue;
      }
      const current = ym === query.today.slice(0, 7);
      const to = current ? done : end;
      const sales = to >= from ? sumRange(days, from, to) : sumRange(days, from, from);
      let mtd: number | null = null;
      if (target) {
        let all = 0;
        let past = 0;
        for (let day = 1; day <= last; day++) {
          const date = `${ym}-${String(day).padStart(2, "0")}`;
          const weight = weights[dow(date)];
          all += weight;
          if (date <= to) past += weight;
        }
        mtd = target * (all ? past / all : 0);
      }
      const daysLeft = current ? last - +query.today.slice(8) + 1 : 0;
      rows.push({
        label: MONTHS[index - 1],
        detail: current ? done : "",
        current,
        future: false,
        target,
        mtd,
        sales: sales.s,
        ach: target ? (sales.s / target) * 100 : null,
        mtdAch: mtd ? (sales.s / mtd) * 100 : null,
        remaining: target == null ? null : target - sales.s,
        perDayRequired: current && target != null ? Math.max(0, target - sales.s) / Math.max(1, daysLeft) : null,
        perDayGoing: sales.days ? sales.s / sales.days : null,
      });
    }
    base.targets = { year, rows };
    return base;
  }
  const now = sumRange(days, query.from, query.to);
  const then = sumRange(days, query.cfrom, query.cto);
  const goal = targetFor(days, pack.targets, weights, shop.code, query.from, query.to);
  base.score = {
    sales: now.s,
    compared: then.s,
    bills: now.b,
    paid: now.pu,
    free: now.fu,
    atv: now.b ? now.s / now.b : null,
    upt: now.b ? now.pu / now.b : null,
    asp: now.pu ? now.s / now.pu : null,
    discountPct: now.s + now.disc > 0 ? (now.disc / (now.s + now.disc)) * 100 : null,
    target: goal.t,
    covered: goal.covered,
    days: goal.days,
    ach: goal.t ? (goal.sales / goal.t) * 100 : null,
    variance: goal.t ? goal.sales - goal.t : null,
  };
  return base;
}

export { CMP_LABEL, PERIOD_LABEL, SHOPS };
