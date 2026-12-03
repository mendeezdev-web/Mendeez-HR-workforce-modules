import { getPool } from "@/lib/api/gtech";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;

export const PERIODS = ["today", "yest", "7d", "30d", "90d", "mtd", "lm"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABEL: Record<Period, string> = {
  today: "Today",
  yest: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  mtd: "This month",
  lm: "Last month",
};

export type PeriodShop = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  discount: number;
  barcode: number;
  till: number;
  returns: number;
  net: number;
};

export type PeriodStaff = {
  code: string;
  name: string;
  loc: string;
  shop: string;
  bills: number;
  units: number;
  discount: number;
  returns: number;
  net: number;
};

export type RetailPeriod = {
  period: Period;
  label: string;
  from: string;
  to: string;
  shops: PeriodShop[];
  staff: PeriodStaff[];
  net: number;
  bills: number;
  units: number;
  discount: number;
  till: number;
  returns: number;
};

export type CompareShop = {
  loc: string;
  name: string;
  month: number;
  lastMonth: number;
  lastYear: number;
  week: number;
  priorWeek: number;
  inMonth: boolean;
  inWeek: boolean;
};

export type RetailCompare = {
  shops: CompareShop[];
  likeMonth: { now: number; last: number; year: number; shops: number };
  likeWeek: { now: number; last: number; shops: number };
  all: { month: number; lastMonth: number; lastYear: number; week: number; priorWeek: number };
};

export type ShopDay = { day: string; bills: number; units: number; net: number; discount: number; returns: number };

type ShopRaw = { loc: string; b: number; u: number; s: number; disc: number; bcd: number; ret: number };
type StaffRaw = { sp: string; loc: string; b: number; u: number; s: number; disc: number; ret: number };

const periodCache = new Map<Period, { at: number; data: RetailPeriod }>();
let compareCache: { at: number; data: RetailCompare } | null = null;

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthStart(iso: string, shift: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + shift, 1);
  return d.toISOString().slice(0, 10);
}

export function readPeriod(value?: string): Period {
  return (PERIODS as readonly string[]).includes(value || "") ? (value as Period) : "mtd";
}

export function periodRange(period: Period, today = pktToday()) {
  const tomorrow = addDays(today, 1);
  if (period === "today") return { from: today, to: tomorrow, label: PERIOD_LABEL.today };
  if (period === "yest") return { from: addDays(today, -1), to: today, label: PERIOD_LABEL.yest };
  if (period === "7d") return { from: addDays(today, -6), to: tomorrow, label: PERIOD_LABEL["7d"] };
  if (period === "30d") return { from: addDays(today, -29), to: tomorrow, label: PERIOD_LABEL["30d"] };
  if (period === "90d") return { from: addDays(today, -89), to: tomorrow, label: PERIOD_LABEL["90d"] };
  if (period === "lm") {
    const start = monthStart(today, -1);
    return { from: start, to: monthStart(today, 0), label: PERIOD_LABEL.lm };
  }
  return { from: monthStart(today, 0), to: tomorrow, label: PERIOD_LABEL.mtd };
}

function dateSql(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error("bad-range");
  return `s.BillDate>='${from}' AND s.BillDate<'${to}'`;
}

function locSql(loc: string) {
  if (!/^\d{11}$/.test(loc) || !shopByCode(loc)) throw new Error("bad-shop");
  return ` AND s.Location='${loc}'`;
}

export async function getRetailPeriod(period: Period): Promise<RetailPeriod> {
  const hit = periodCache.get(period);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data;

  const range = periodRange(period);
  const where = dateSql(range.from, range.to);
  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);

  const batch = await db.request().query(`
    SELECT s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.BarcodeDiscount,0) ELSE 0 END) AS bigint) bcd
    FROM SalesBI s WHERE ${where}${ex}
    GROUP BY s.Location;
    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s WHERE s.Qty<0 AND ${where}${ex}
    GROUP BY s.Location;
    SELECT s.SalesPerson sp, s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
    FROM SalesBI s
    WHERE s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${where}${ex}
    GROUP BY s.SalesPerson, s.Location;
    SELECT s.SalesPerson sp, s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Qty<0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${where}${ex}
    GROUP BY s.SalesPerson, s.Location;
    SELECT Code, Name FROM tblSalesman WHERE ISNULL(Code, '')<>'';
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const byLoc = new Map<string, ShopRaw>();
  const shop = (loc: string) => {
    if (!byLoc.has(loc)) byLoc.set(loc, { loc, b: 0, u: 0, s: 0, disc: 0, bcd: 0, ret: 0 });
    return byLoc.get(loc)!;
  };
  for (const r of sets[0] || []) {
    const row = shop(String(r.loc));
    row.b = n(r.b);
    row.u = n(r.u);
    row.s = n(r.snet);
    row.disc = n(r.disc);
    row.bcd = n(r.bcd);
  }
  for (const r of sets[1] || []) shop(String(r.loc)).ret = n(r.ret);

  const staffNames: Record<string, string> = {};
  for (const r of sets[4] || []) {
    const code = String(r.Code || "").trim();
    if (code) staffNames[code] = String(r.Name || "").trim();
  }
  const byStaff = new Map<string, StaffRaw>();
  const person = (sp: string, loc: string) => {
    const key = sp + "|" + loc;
    if (!byStaff.has(key)) byStaff.set(key, { sp, loc, b: 0, u: 0, s: 0, disc: 0, ret: 0 });
    return byStaff.get(key)!;
  };
  for (const r of sets[2] || []) {
    const row = person(String(r.sp).trim(), String(r.loc));
    row.b = n(r.b);
    row.u = n(r.u);
    row.s = n(r.snet);
    row.disc = n(r.disc);
  }
  for (const r of sets[3] || []) person(String(r.sp).trim(), String(r.loc)).ret = n(r.ret);

  const shops = [...byLoc.values()]
    .map((r) => ({
      loc: r.loc,
      name: names[r.loc] || r.loc,
      bills: r.b,
      units: r.u,
      gross: r.s,
      discount: r.disc,
      barcode: r.bcd,
      till: Math.max(0, r.disc - r.bcd),
      returns: r.ret,
      net: r.s - r.ret,
    }))
    .sort((a, b) => b.net - a.net);

  const staff = [...byStaff.values()]
    .map((r) => ({
      code: r.sp,
      name: staffNames[r.sp] || r.sp,
      loc: r.loc,
      shop: names[r.loc] || r.loc,
      bills: r.b,
      units: r.u,
      discount: r.disc,
      returns: r.ret,
      net: r.s - r.ret,
    }))
    .sort((a, b) => b.net - a.net);

  const data: RetailPeriod = {
    period,
    label: range.label,
    from: range.from,
    to: addDays(range.to, -1),
    shops,
    staff,
    net: shops.reduce((s, r) => s + r.net, 0),
    bills: shops.reduce((s, r) => s + r.bills, 0),
    units: shops.reduce((s, r) => s + r.units, 0),
    discount: shops.reduce((s, r) => s + r.discount, 0),
    till: shops.reduce((s, r) => s + r.till, 0),
    returns: shops.reduce((s, r) => s + r.returns, 0),
  };
  periodCache.set(period, { at: Date.now(), data });
  return data;
}

async function nets(from: string, to: string, ex: string) {
  const db = await getPool();
  const where = dateSql(from, to);
  const batch = await db.request().query(`
    SELECT s.Location loc,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet
    FROM SalesBI s WHERE ${where}${ex}
    GROUP BY s.Location;
    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s WHERE s.Qty<0 AND ${where}${ex}
    GROUP BY s.Location;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const map = new Map<string, number>();
  for (const r of sets[0] || []) map.set(String(r.loc), n(r.snet));
  for (const r of sets[1] || []) map.set(String(r.loc), (map.get(String(r.loc)) || 0) - n(r.ret));
  return map;
}

export async function getRetailCompare(): Promise<RetailCompare> {
  if (compareCache && Date.now() - compareCache.at < FRESH_MS) return compareCache.data;
  const today = pktToday();
  const dom = Number(today.slice(8, 10));
  const thisStart = monthStart(today, 0);
  const lastStart = monthStart(today, -1);
  const yearStart = monthStart(today, -12);
  const tomorrow = addDays(today, 1);
  const through = (start: string) => {
    const d = new Date(start + "T00:00:00Z");
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return addDays(start, Math.min(dom, last));
  };
  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const [month, lastMonth, lastYear, week, priorWeek] = await Promise.all([
    nets(thisStart, tomorrow, ex),
    nets(lastStart, through(lastStart), ex),
    nets(yearStart, through(yearStart), ex),
    nets(addDays(today, -6), tomorrow, ex),
    nets(addDays(today, -13), addDays(today, -6), ex),
  ]);
  const codes = new Set<string>([...month.keys(), ...lastMonth.keys(), ...lastYear.keys(), ...week.keys(), ...priorWeek.keys()]);
  const shops = [...codes]
    .map((loc) => {
      const row = {
        loc,
        name: names[loc] || loc,
        month: month.get(loc) || 0,
        lastMonth: lastMonth.get(loc) || 0,
        lastYear: lastYear.get(loc) || 0,
        week: week.get(loc) || 0,
        priorWeek: priorWeek.get(loc) || 0,
        inMonth: false,
        inWeek: false,
      };
      row.inMonth = row.month > 0 && row.lastMonth > 0 && row.lastYear > 0;
      row.inWeek = row.week > 0 && row.priorWeek > 0;
      return row;
    })
    .sort((a, b) => b.month - a.month);
  const sum = (pick: (r: CompareShop) => number, rows: CompareShop[]) => rows.reduce((s, r) => s + pick(r), 0);
  const monthSet = shops.filter((r) => r.inMonth);
  const weekSet = shops.filter((r) => r.inWeek);
  const data: RetailCompare = {
    shops,
    likeMonth: {
      now: sum((r) => r.month, monthSet),
      last: sum((r) => r.lastMonth, monthSet),
      year: sum((r) => r.lastYear, monthSet),
      shops: monthSet.length,
    },
    likeWeek: {
      now: sum((r) => r.week, weekSet),
      last: sum((r) => r.priorWeek, weekSet),
      shops: weekSet.length,
    },
    all: {
      month: sum((r) => r.month, shops),
      lastMonth: sum((r) => r.lastMonth, shops),
      lastYear: sum((r) => r.lastYear, shops),
      week: sum((r) => r.week, shops),
      priorWeek: sum((r) => r.priorWeek, shops),
    },
  };
  compareCache = { at: Date.now(), data };
  return data;
}

export async function getRetailDays(period: Period, loc: string): Promise<ShopDay[]> {
  const range = periodRange(period);
  const where = dateSql(range.from, range.to) + locSql(loc);
  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const batch = await db.request().query(`
    SELECT CONVERT(char(10), s.BillDate, 126) d,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
    FROM SalesBI s WHERE ${where}${ex}
    GROUP BY CONVERT(char(10), s.BillDate, 126);
    SELECT CONVERT(char(10), s.BillDate, 126) d, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s WHERE s.Qty<0 AND ${where}${ex}
    GROUP BY CONVERT(char(10), s.BillDate, 126);
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const by = new Map<string, ShopDay>();
  for (const r of sets[0] || []) {
    const day = String(r.d).slice(0, 10);
    by.set(day, { day, bills: n(r.b), units: n(r.u), net: n(r.snet), discount: n(r.disc), returns: 0 });
  }
  for (const r of sets[1] || []) {
    const day = String(r.d).slice(0, 10);
    const row = by.get(day) || { day, bills: 0, units: 0, net: 0, discount: 0, returns: 0 };
    row.returns = n(r.ret);
    row.net -= row.returns;
    by.set(day, row);
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}
