// The old dashboard against this one, for one closed day at a time, and the pass mark for switching the old one off.
// Pure functions; lib/live/tie-out.ts reads both sides and lib/cron/tie-out.ts stores what this finds.
//
// A comparison is one of three things: the same, different, or not compared. Not compared is never a clean day.
import { SHOPS, TIEOUT_APART_MS, TIEOUT_RUN } from "@/lib/constants";
import type { FinanceToday, OldNewItem, OldNewSide, RetailDaily, TieoutDay, TieoutDayState, TieoutLine, TieoutLineNew, TieoutRun } from "@/lib/types";
import { addDays } from "@/lib/finance/periods";
import { overLimit, stampMs } from "@/lib/finance/tie-out";
import { isSunday } from "@/lib/finance/today";

/** The parts of the old dashboard's files that are read (data/*.json in its repository). */
export type OldRetailDaily = { generated?: string; loc_names?: Record<string, string>; shop_day?: { d: string; loc: string; s: number; ret: number }[] };
export type OldEcomSummary = { refreshed_at?: string; daily?: { d: string; revenue: number }[] };
export type OldFinanceDaily = { refreshed_at?: string; by_store_day?: { d: string; loc: string; s: number }[] };

export const GROUPS = ["shops", "online", "all"] as const;
export type Group = (typeof GROUPS)[number];
export const ITEMS = GROUPS.flatMap((g) => [`${g}_day`, `${g}_month`] as OldNewItem[]);

const n = (v: unknown) => Number(v) || 0;

export const oldShops = (j: OldRetailDaily): OldNewSide => ({ at: j.generated ?? "", rows: (j.shop_day ?? []).map((r) => ({ d: r.d, shop: r.loc, v: n(r.s) - n(r.ret) })) });
export const oldOnline = (j: OldEcomSummary): OldNewSide => ({ at: j.refreshed_at ?? "", rows: (j.daily ?? []).map((r) => ({ d: r.d, shop: "", v: n(r.revenue) })) });
export const oldAll = (j: OldFinanceDaily): OldNewSide => ({ at: j.refreshed_at ?? "", rows: (j.by_store_day ?? []).map((r) => ({ d: r.d, shop: "", v: n(r.s) })) });
export const newShops = (j: RetailDaily): OldNewSide => ({ at: j.generated, rows: j.shop_day.map((r) => ({ d: r.d, shop: r.loc, v: r.s - r.ret })) });
export const newOnline = (j: FinanceToday): OldNewSide => ({ at: j.generated, rows: j.daily.filter((r) => r.ch === "ecom").map((r) => ({ d: r.d, shop: "", v: r.sales })) });
export const newAll = (j: FinanceToday): OldNewSide => ({ at: j.generated, rows: j.daily.map((r) => ({ d: r.d, shop: "", v: r.sales })) });

/** Why this side cannot be used for `day`, or "" when it can. The day must have been over when the figures were read. */
function unusable(name: string, s: OldNewSide, day: string): string {
  if ("why" in s) return `${name}: ${s.why}`;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s.at)) return `${name}: does not say when it was refreshed.`;
  if (s.at.slice(0, 10) <= day) return `${name}: last refreshed ${s.at.slice(0, 16)}, before the day was over.`;
  if (!s.rows.length) return `${name}: holds no sales.`;
  return "";
}

const total = (s: OldNewSide, shop: string, from: string, to: string) =>
  "why" in s ? 0 : Math.round(s.rows.reduce((a, r) => (r.shop === shop && r.d >= from && r.d <= to ? a + r.v : a), 0));

/** Compares one closed day, and the month up to it. `names` gives the old name of a shop this app does not know. */
export function compareOldNew(day: string, sides: Record<Group, { old: OldNewSide; now: OldNewSide }>, names: Record<string, string> = {}): TieoutLineNew[] {
  const first = `${day.slice(0, 7)}-01`;
  const out: TieoutLineNew[] = [];
  for (const g of GROUPS) {
    const { old, now } = sides[g];
    const sells = (s: OldNewSide) => !("why" in s) && s.rows.some((r) => r.d === day);
    let why = unusable("Old dashboard", old, day) || unusable("New dashboard", now, day);
    if (!why && !("why" in old) && !("why" in now) && Math.abs(stampMs(old.at) - stampMs(now.at)) > TIEOUT_APART_MS) {
      why = `Read too far apart: old ${old.at.slice(0, 16)}, new ${now.at.slice(0, 16)}. Past days can still change in between.`;
    }
    // Both sides empty is a day with no sales (a holiday). One side empty means that side has not got the day yet.
    if (!why && sells(old) !== sells(now)) why = `${sells(old) ? "New" : "Old"} dashboard: has no sales for this day.`;
    const at = { old_as_of: "why" in old ? "" : old.at, new_as_of: "why" in now ? "" : now.at };
    for (const item of [`${g}_day`, `${g}_month`] as OldNewItem[]) {
      const from = item.endsWith("_day") ? day : first;
      const line = (shop: string, v: Pick<TieoutLineNew, "status" | "old_value" | "new_value" | "difference" | "counts" | "why">): TieoutLineNew => ({
        // The same finding twice is one row, and a different finding for the same day is a new row beside the old one.
        line_key: [day, item, shop, v.status, v.old_value ?? "", v.new_value ?? ""].join("|"),
        day,
        item,
        shop_code: shop,
        shop_name: shop ? (SHOPS.find((s) => s.code === shop)?.name ?? names[shop] ?? shop) : "",
        ...v,
        ...at,
      });
      if (why) {
        out.push(line("", { status: "not_compared", old_value: null, new_value: null, difference: null, counts: false, why }));
        continue;
      }
      // A shop only one side knows is a real difference, so the shops of both sides are listed.
      const shops = [...new Set([old, now].flatMap((s) => ("why" in s ? [] : s.rows.filter((r) => r.d >= from && r.d <= day).map((r) => r.shop))))].sort();
      for (const shop of shops.length ? shops : [""]) {
        const a = total(old, shop, from, day);
        const b = total(now, shop, from, day);
        out.push(line(shop, { status: a === b ? "same" : "different", old_value: a, new_value: b, difference: b - a, counts: overLimit(a, b), why: "" }));
      }
    }
  }
  return out;
}

export const unexplained = (l: TieoutLine) => l.status === "different" && l.counts && !l.reasons.length;

/** What a stored day amounts to. `lines` are that day's rows from every run of the job. */
export function dayState(lines: TieoutLine[]): TieoutDayState {
  if (!lines.length) return "missing";
  if (lines.some(unexplained)) return "open";
  const compared = new Set(lines.filter((l) => l.status !== "not_compared").map((l) => l.item));
  if (ITEMS.some((i) => !compared.has(i))) return "not_compared";
  return lines.some((l) => l.counts) ? "explained" : "clean";
}

/**
 * The pass mark: 10 working days without an unexplained difference inside the last 14 days, ending yesterday. The daily
 * comparison must have been running for all 14, so ten good days in a row are not a pass on their own.
 * An unexplained difference starts the count again on the day after it, on a Sunday too, because the shops are open.
 * A day that was not compared, or has no run, is not counted and does not start the count again.
 */
export function passMark(all: TieoutLine[], today: string, span: number = TIEOUT_RUN.days): TieoutRun {
  const byDay = new Map<string, TieoutLine[]>();
  for (const l of all) byDay.set(l.day, [...(byDay.get(l.day) ?? []), l]);
  const days: TieoutDay[] = Array.from({ length: span }, (_, i) => {
    const day = addDays(today, i - span);
    const lines = byDay.get(day) ?? [];
    return { day, working: !isSunday(day), state: dayState(lines), lines };
  });
  const last14 = days.slice(-TIEOUT_RUN.days);
  const run = last14.slice(last14.findLastIndex((d) => d.state === "open") + 1);
  const clean = run.filter((d) => d.working && (d.state === "clean" || d.state === "explained")).length;
  const from = last14[0].day;
  const full = all.some((l) => l.day <= from);
  return { from, to: last14[last14.length - 1].day, since: run[0]?.day ?? today, clean, full, passed: full && clean >= TIEOUT_RUN.needed, days };
}
