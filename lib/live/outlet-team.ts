import { FRESH_MS_1_MIN, RANGES, RD_DAYS } from "@/lib/constants";
import type { OutletTeamDay, OutletTeamPack, Target, TeamRow } from "@/lib/types";
import { getTargetProgress } from "@/lib/live/target-progress";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";
import { dbSelect, eq } from "@/lib/api/db";

let cache: OutletTeamPack | null = null;

function text(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function shift(day: string, delta: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + delta * 86400000).toISOString().slice(0, 10);
}

async function load(): Promise<OutletTeamPack | null> {
  try {
    const progress = await getTargetProgress();
    const daily = await getRetailDaily();
    const daysByShop = new Map<string, OutletTeamDay[]>();
    for (const item of Array.isArray(daily.staff_day) ? daily.staff_day : []) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const loc = text(row.loc);
      if (!shopByCode(loc)) continue;
      const list = daysByShop.get(loc) || [];
      list.push({ d: text(row.d).slice(0, 10), sp: text(row.sp), b: num(row.b), u: num(row.u), s: num(row.s), ret: num(row.ret), cap: num(row.cap) });
      daysByShop.set(loc, list);
    }
    const targets = new Map<string, Map<string, Target>>();
    for (const item of Array.isArray(progress.stores) ? progress.stores : []) {
      if (!item || typeof item !== "object") continue;
      const store = item as Record<string, unknown>;
      const code = text(store.code);
      const people = new Map<string, Target>();
      for (const member of Array.isArray(store.staff) ? store.staff : []) {
        if (!member || typeof member !== "object") continue;
        const person = member as Record<string, unknown>;
        const id = text(person.code);
        if (!id) continue;
        people.set(id, {
          name: text(person.name),
          target: num(person.target),
          achievement: person.achievement == null ? null : Math.round(num(person.achievement)),
          projected: person.proj_achievement == null ? null : Math.round(num(person.proj_achievement)),
        });
      }
      targets.set(code, people);
    }
    const basis = progress.basis && typeof progress.basis === "object" ? (progress.basis as Record<string, unknown>) : {};
    const names = daily.staff_names && typeof daily.staff_names === "object" ? (daily.staff_names as Record<string, string>) : {};
    return {
      at: Date.now(),
      month: text(progress.month),
      saved: text(progress.generated),
      through: text(daily.max_date).slice(0, 10),
      elapsed: num(progress.days_elapsed),
      days: num(progress.days_in_month),
      basisTo: text(basis.to).slice(0, 10),
      names,
      daysByShop,
      targets,
    };
  } catch {
    return null;
  }
}

async function held() {
  if (!cache || Date.now() - cache.at >= FRESH_MS_1_MIN) cache = await load();
  return cache;
}

// A finished month's own targets, from its closed pay statement (app_commission_history): "Last month" must not show
// this month's targets beside last month's sales (bug doc tab 79). Kept 10 minutes; a month not closed has none.
const closedTargets = new Map<string, { at: number; byShop: Map<string, Map<string, Target>> | null }>();

async function targetsOfClosedMonth(month: string): Promise<Map<string, Map<string, Target>> | null> {
  const held = closedTargets.get(month);
  if (held && Date.now() - held.at < 600_000) return held.byShop;
  let byShop: Map<string, Map<string, Target>> | null = null;
  try {
    const rows = await dbSelect<{ staff: unknown }>("app_commission_history", `select=staff:feed->staff&month=${eq(month)}&limit=1`);
    if (rows.length && Array.isArray(rows[0].staff)) {
      byShop = new Map();
      for (const item of rows[0].staff) {
        if (!item || typeof item !== "object") continue;
        const person = item as Record<string, unknown>;
        const shop = text(person.store_code);
        const id = text(person.code);
        if (!shop || !id) continue;
        const people = byShop.get(shop) || new Map<string, Target>();
        people.set(id, {
          name: text(person.name),
          target: num(person.target),
          achievement: person.achievement == null ? null : Math.round(num(person.achievement)),
          projected: person.proj_achievement == null ? null : Math.round(num(person.proj_achievement)),
        });
        byShop.set(shop, people);
      }
    }
  } catch (e) {
    console.warn("[outlet-team] closed month not read:", e instanceof Error ? e.message : e);
    return null;
  }
  closedTargets.set(month, { at: Date.now(), byShop });
  return byShop;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The dates of a range. "custom" takes from/to as typed, kept inside the sales history (the last RD_DAYS days, up to
 * today); dates that cannot be read fall back to this month, and a swapped pair is put the right way round.
 */
function span(range: (typeof RANGES)[number], today: string, raw: { from?: string; to?: string } = {}) {
  if (range === "custom") {
    const first = shift(today, -(RD_DAYS - 1));
    let from = DAY.test(raw.from || "") ? raw.from! : today.slice(0, 7) + "-01";
    let to = DAY.test(raw.to || "") ? raw.to! : today;
    if (from > to) [from, to] = [to, from];
    return { from: from < first ? first : from > today ? today : from, to: to > today ? today : to < first ? first : to };
  }
  if (range === "last") {
    const [year, month] = today.split("-").map(Number);
    return { from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10), to: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10) };
  }
  if (range === "d7") return { from: shift(today, -6), to: today };
  if (range === "d30") return { from: shift(today, -29), to: today };
  return { from: today.slice(0, 7) + "-01", to: today };
}

export function teamHref(code: string, range: string, dates?: { from: string; to: string }) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (range && range !== "mtd") params.set("range", range);
  if (range === "custom" && dates) {
    params.set("from", dates.from);
    params.set("to", dates.to);
  }
  return `/outlets/team?${params.toString()}`;
}

/** The first day the custom dates may start: the start of the sales history. */
export function teamFirstDay() {
  return shift(pktToday(), -(RD_DAYS - 1));
}

export async function getOutletTeam(code: string, raw: { range?: string; from?: string; to?: string }) {
  const range = (RANGES as readonly string[]).includes(raw.range || "") ? raw.range as (typeof RANGES)[number] : "mtd";
  const today = pktToday();
  const window = span(range, today, raw);
  const empty = { range, ...window, month: "", saved: "", through: "", basisTo: "", elapsed: 0, days: 0, pace: 0, error: "", rows: [] as TeamRow[] };
  const pack = await held();
  if (!pack) return { ...empty, error: "The team list is not on this server." };
  // "Last month": that month's own targets from its closed statement, not this month's board
  const lastMonth = range === "last" ? window.from.slice(0, 7) : "";
  const closed = lastMonth ? await targetsOfClosedMonth(lastMonth) : null;
  const goals = (lastMonth ? closed?.get(code) : pack.targets.get(code)) || new Map<string, Target>();
  const by = new Map<string, { name: string; bills: number; units: number; sales: number; cap: number }>();
  for (const row of pack.daysByShop.get(code) || []) {
    if (row.d < window.from || row.d > window.to || !row.sp) continue;
    const current = by.get(row.sp) || { name: pack.names[row.sp] || goals.get(row.sp)?.name || row.sp, bills: 0, units: 0, sales: 0, cap: 0 };
    current.bills += row.b;
    current.units += row.u;
    current.sales += row.s - row.ret;
    current.cap += row.cap;
    by.set(row.sp, current);
  }
  const rows = [...by.entries()]
    .map(([id, row]) => {
      const goal = goals.get(id);
      const target = goal && goal.target > 0 ? goal.target : null;
      return {
        id,
        name: row.name,
        bills: row.bills,
        units: row.units,
        sales: Math.round(row.sales),
        average: row.bills ? Math.round(row.sales / row.bills) : 0,
        capture: row.bills ? Math.round((row.cap / row.bills) * 1000) / 10 : null,
        target,
        achievement: target ? goal?.achievement ?? null : null,
        projected: target ? goal?.projected ?? null : null,
      };
    })
    .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
  if (lastMonth) {
    const days = Number(window.to.slice(8, 10));
    const month = closed ? `${lastMonth} closed` : `${lastMonth} (not closed yet, so no targets)`;
    return { ...empty, month, saved: pack.saved, through: pack.through, basisTo: window.to, elapsed: days, days, pace: 100, rows };
  }
  const pace = pack.days > 0 ? Math.round((pack.elapsed / pack.days) * 100) : 0;
  return { ...empty, month: pack.month, saved: pack.saved, through: pack.through, basisTo: pack.basisTo, elapsed: pack.elapsed, days: pack.days, pace, rows };
}
