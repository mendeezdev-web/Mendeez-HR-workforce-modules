import { getTargetProgress } from "@/lib/live/target-progress";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;
const RANGES = ["mtd", "last", "d7", "d30"] as const;

export const TEAM_RANGES = RANGES;
export const TEAM_RANGE_LABEL: Record<(typeof RANGES)[number], string> = {
  mtd: "This month",
  last: "Last month",
  d7: "Last 7 days",
  d30: "Last 30 days",
};

export type TeamRow = {
  id: string;
  name: string;
  bills: number;
  units: number;
  sales: number;
  average: number;
  capture: number | null;
  target: number | null;
  achievement: number | null;
  projected: number | null;
};

type Day = { d: string; sp: string; b: number; u: number; s: number; ret: number; cap: number };
type Target = { name: string; target: number; achievement: number | null; projected: number | null };
type Pack = { at: number; month: string; saved: string; through: string; elapsed: number; days: number; basisTo: string; names: Record<string, string>; daysByShop: Map<string, Day[]>; targets: Map<string, Map<string, Target>> };
let cache: Pack | null = null;

function text(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function shift(day: string, delta: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + delta * 86400000).toISOString().slice(0, 10);
}

async function load(): Promise<Pack | null> {
  try {
    const progress = await getTargetProgress();
    const daily = await getRetailDaily();
    const daysByShop = new Map<string, Day[]>();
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
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = await load();
  return cache;
}

function span(range: (typeof RANGES)[number], today: string) {
  if (range === "last") {
    const [year, month] = today.split("-").map(Number);
    return { from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10), to: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10) };
  }
  if (range === "d7") return { from: shift(today, -6), to: today };
  if (range === "d30") return { from: shift(today, -29), to: today };
  return { from: today.slice(0, 7) + "-01", to: today };
}

export function teamHref(code: string, range: string) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (range && range !== "mtd") params.set("range", range);
  return `/outlets/team?${params.toString()}`;
}

export async function getOutletTeam(code: string, raw: { range?: string }) {
  const range = (RANGES as readonly string[]).includes(raw.range || "") ? raw.range as (typeof RANGES)[number] : "mtd";
  const today = pktToday();
  const window = span(range, today);
  const empty = { range, ...window, month: "", saved: "", through: "", basisTo: "", elapsed: 0, days: 0, pace: 0, error: "", rows: [] as TeamRow[] };
  const pack = await held();
  if (!pack) return { ...empty, error: "The team list is not on this server." };
  const goals = pack.targets.get(code) || new Map<string, Target>();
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
  const pace = pack.days > 0 ? Math.round((pack.elapsed / pack.days) * 100) : 0;
  return { ...empty, month: pack.month, saved: pack.saved, through: pack.through, basisTo: pack.basisTo, elapsed: pack.elapsed, days: pack.days, pace, rows };
}
