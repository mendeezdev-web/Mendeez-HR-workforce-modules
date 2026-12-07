// The finance Today screen: yesterday's sales, month to date against last month and against target, and yesterday by
// shop. Port of finance-dashboard/lib/finance_v2.js (sales, renderToday). Pure functions.
//
// "Yesterday" is the last finished day in Karachi. Month to date runs from the 1st of yesterday's month to yesterday,
// so on the 1st it is the whole of last month. "Last month, same days" is the same number of days from the 1st of the
// month before, cut at that month's end.

import { addDays } from "./periods";

export type TodayDates = { today: string; yesterday: string; first: string; dayN: number; lmFrom: string; lmTo: string };

export function todayDates(today: string): TodayDates {
  const yesterday = addDays(today, -1);
  const first = `${yesterday.slice(0, 7)}-01`;
  const dayN = Math.round((Date.parse(`${yesterday}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 864e5) + 1;
  const lmEnd = addDays(first, -1);
  const lmFrom = `${lmEnd.slice(0, 7)}-01`;
  const lmTo = [addDays(lmFrom, dayN - 1), lmEnd].sort()[0];
  return { today, yesterday, first, dayN, lmFrom, lmTo };
}

export type DailyRow = { d: string; ch: "retail" | "ecom"; bills: number; sales: number };
export type SalesSum = { total: number; retail: number; ecom: number; bills: number };

function sum(rows: DailyRow[], from: string, to: string): SalesSum {
  const out = { total: 0, retail: 0, ecom: 0, bills: 0 };
  for (const r of rows) {
    if (r.d < from || r.d > to) continue;
    out.total += r.sales;
    out.bills += r.bills;
    if (r.ch === "ecom") out.ecom += r.sales;
    else out.retail += r.sales;
  }
  return { total: Math.round(out.total), retail: Math.round(out.retail), ecom: Math.round(out.ecom), bills: out.bills };
}

export function salesSummary(rows: DailyRow[], d: TodayDates) {
  const yesterday = sum(rows, d.yesterday, d.yesterday);
  const mtd = sum(rows, d.first, d.yesterday);
  const lastMonth = sum(rows, d.lmFrom, d.lmTo);
  return { yesterday, mtd, lastMonth, vsLastMonthPct: lastMonth.total > 0 ? Math.round((100 * mtd.total) / lastMonth.total) : null };
}

/** Month to date as a percentage of the target pro-rated to the days gone. Null when there is no target or no days. */
export function paceAgainstTarget(mtd: number, target: number, daysElapsed: number, daysInMonth: number): { pct: number | null; proRata: number } {
  if (!(daysInMonth > 0) || !(target > 0) || !(daysElapsed > 0)) return { pct: null, proRata: 0 };
  const proRata = (target * daysElapsed) / daysInMonth;
  return { pct: Math.round((100 * mtd) / proRata), proRata: Math.round(proRata) };
}

export type ShopDayFlag = "not filed" | "nothing banked" | "no card settlement";

export type ShopDayRow = { code: string; name: string; net: number; cash: number; card: number; banked: number; settled: number; flags: ShopDayFlag[] };

type ShopIn = {
  code: string;
  name: string;
  days: {
    d: string;
    pos: { net: number; cash: number; card: number };
    dsr: { filed: boolean; dep?: number; to_ho?: number; agency?: number; terminals?: { settle: number }[] };
  }[];
};

/** True on a Sunday, when the banks are closed and cash is banked the next working day. */
export function isSunday(day: string) {
  return new Date(`${day}T00:00:00Z`).getUTCDay() === 0;
}

/**
 * Yesterday per shop from the till and the daily sales report, shops with flags first, then by sales.
 * A shop with no sales and no report is taken as closed, not flagged. Nothing banked is not flagged on a Sunday.
 */
export function shopsYesterday(shops: ShopIn[], day: string): ShopDayRow[] {
  const rows: ShopDayRow[] = [];
  for (const s of shops) {
    const d = s.days.find((x) => x.d === day);
    if (!d) continue;
    const banked = (d.dsr.dep ?? 0) + (d.dsr.to_ho ?? 0) + (d.dsr.agency ?? 0);
    const settled = (d.dsr.terminals ?? []).reduce((t, x) => t + (Number(x.settle) || 0), 0);
    const flags: ShopDayFlag[] = [];
    if (!d.dsr.filed) {
      if (d.pos.net > 0) flags.push("not filed");
    } else {
      if (d.pos.cash > 0 && banked <= 0 && !isSunday(day)) flags.push("nothing banked");
      if (d.pos.card > 0 && settled <= 0) flags.push("no card settlement");
    }
    rows.push({ code: s.code, name: s.name, net: Math.round(d.pos.net), cash: Math.round(d.pos.cash), card: Math.round(d.pos.card), banked: Math.round(banked), settled: Math.round(settled), flags });
  }
  return rows.sort((a, b) => b.flags.length - a.flags.length || b.net - a.net);
}
