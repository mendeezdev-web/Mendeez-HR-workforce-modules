import { getRetailDaily } from "@/lib/live/retail-daily";
import { getTargetProgress } from "@/lib/live/target-progress";
import type { TargetProgress } from "@/lib/live/target-progress";
import { shopByCode } from "@/lib/shops";
import { cached, TTL } from "@/lib/cache";

const FRESH_MS = 60_000;

export type ShopWindow = {
  from: string;
  to: string;
  net: number;
  bills: number;
  units: number;
  returns: number;
  days: number;
};

export type ShopPerson = {
  code: string;
  name: string;
  target: number | null;
  sold: number;
  achievement: number | null;
  projected: number | null;
  bills: number;
  units: number;
  capture: number | null;
  extra: boolean;
};

export type OutletShop = {
  code: string;
  name: string;
  month: string;
  label: string;
  saved: string;
  through: string;
  historyThrough: string;
  elapsed: number;
  days: number;
  pacePct: number;
  target: number;
  sold: number;
  projected: number;
  achieved: number;
  projectedPct: number;
  gap: number;
  left: number;
  perDayNeeded: number;
  perDaySoFar: number;
  bills: number;
  units: number;
  capture: number | null;
  latestDay: string;
  latestNet: number | null;
  compare: { label: string; when: string; now: ShopWindow; then: ShopWindow }[];
  team: ShopPerson[];
  error: string;
};

type Day = { d: string; loc: string; b: number; u: number; s: number; ret: number; nc: number; rc: number };
type PersonDay = { d: string; sp: string; loc: string; b: number; u: number; s: number; ret: number; cap: number };

type Pack = { at: number; progress: TargetProgress; days: Map<string, Day[]>; people: Map<string, PersonDay[]>; names: Record<string, string>; historyThrough: string };

let cache: Pack | null = null;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthEnd(year: number, monthIndex: number, day: number) {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const used = Math.min(day, last);
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(used).padStart(2, "0")}`;
}

async function load() {
  const progress = await getTargetProgress();
  const daily = await getRetailDaily();
  const days = new Map<string, Day[]>();
  for (const item of Array.isArray(daily.shop_day) ? daily.shop_day : []) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const loc = text(row.loc);
    if (!shopByCode(loc)) continue;
    const list = days.get(loc) || [];
    list.push({ d: text(row.d).slice(0, 10), loc, b: n(row.b), u: n(row.u), s: n(row.s), ret: n(row.ret), nc: n(row.nc), rc: n(row.rc) });
    days.set(loc, list);
  }
  const people = new Map<string, PersonDay[]>();
  for (const item of Array.isArray(daily.staff_day) ? daily.staff_day : []) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const loc = text(row.loc);
    if (!shopByCode(loc)) continue;
    const list = people.get(loc) || [];
    list.push({ d: text(row.d).slice(0, 10), sp: text(row.sp), loc, b: n(row.b), u: n(row.u), s: n(row.s), ret: n(row.ret), cap: n(row.cap) });
    people.set(loc, list);
  }
  const names = daily.staff_names && typeof daily.staff_names === "object" ? (daily.staff_names as Record<string, string>) : {};
  return { progress, days, people, names, historyThrough: text(daily.max_date).slice(0, 10) };
}

async function held() {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), ...(await load()) };
  return cache;
}

function windowOf(rows: Day[], from: string, to: string): ShopWindow {
  const hit = rows.filter((row) => row.d >= from && row.d <= to);
  return {
    from,
    to,
    net: hit.reduce((sum, row) => sum + row.s - row.ret, 0),
    bills: hit.reduce((sum, row) => sum + row.b, 0),
    units: hit.reduce((sum, row) => sum + row.u, 0),
    returns: hit.reduce((sum, row) => sum + row.ret, 0),
    days: hit.length,
  };
}

function dayLabel(iso: string) {
  if (!iso) return "";
  return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** One shop's board. Cached for `TTL.stock` (5 min) under `outlet:shop:<code>`; cleared by invalidatePrefix("outlet:"). */
export async function getOutletShop(code: string): Promise<OutletShop> {
  return cached(`outlet:shop:${code}`, TTL.stock, () => loadOutletShop(code));
}

async function loadOutletShop(code: string): Promise<OutletShop> {
  const shop = shopByCode(code);
  const blank = (error: string): OutletShop => ({
    code,
    name: shop?.name || code,
    month: "",
    label: "",
    saved: "",
    through: "",
    historyThrough: "",
    elapsed: 0,
    days: 0,
    pacePct: 0,
    target: 0,
    sold: 0,
    projected: 0,
    achieved: 0,
    projectedPct: 0,
    gap: 0,
    left: 0,
    perDayNeeded: 0,
    perDaySoFar: 0,
    bills: 0,
    units: 0,
    capture: null,
    latestDay: "",
    latestNet: null,
    compare: [],
    team: [],
    error,
  });
  if (!shop) return blank("Pick a shop.");
  let pack: Awaited<ReturnType<typeof held>>;
  try {
    pack = await held();
  } catch {
    return blank("This shop's sales are not on this server.");
  }
  const stores = Array.isArray(pack.progress?.stores) ? (pack.progress?.stores as Record<string, unknown>[]) : [];
  const store = stores.find((row) => text(row.code) === shop.code);
  if (!store) return blank("This shop has no saved month.");
  const basis = pack.progress?.basis && typeof pack.progress.basis === "object" ? (pack.progress.basis as Record<string, unknown>) : {};
  const through = text(basis.to).slice(0, 10);
  const from = text(basis.from).slice(0, 10);
  const elapsed = n(pack.progress?.days_elapsed);
  const days = n(pack.progress?.days_in_month);
  const target = n(store.target);
  const sold = n(store.mtd);
  const projected = n(store.proj);
  const achieved = target > 0 ? Math.floor((sold / target) * 100) : 0;
  const projectedPct = target > 0 ? Math.floor((projected / target) * 100) : 0;
  const gap = Math.max(0, target - sold);
  const left = Math.max(0, days - elapsed);
  const rows = pack.days.get(shop.code) || [];
  const period = rows.filter((row) => row.d >= from && row.d <= through);
  const captured = period.reduce((sum, row) => sum + row.nc + row.rc, 0);
  const periodBills = period.reduce((sum, row) => sum + row.b, 0);
  const latest = rows.reduce((max, row) => (row.d > max ? row.d : max), "");
  const latestRows = rows.filter((row) => row.d === latest);
  const activity = new Map<string, { bills: number; units: number; cap: number }>();
  for (const row of pack.people.get(shop.code) || []) {
    if (row.d < from || row.d > through || !row.sp) continue;
    const current = activity.get(row.sp) || { bills: 0, units: 0, cap: 0 };
    current.bills += row.b;
    current.units += row.u;
    current.cap += row.cap;
    activity.set(row.sp, current);
  }
  const project = (amount: number, personTarget: number) => {
    if (personTarget <= 0 || elapsed < 5) return { projected: null as number | null, achievement: personTarget > 0 ? Math.floor((amount / personTarget) * 100) : null };
    return { projected: Math.round((amount * days) / elapsed), achievement: Math.floor((amount / personTarget) * 100) };
  };
  const team: ShopPerson[] = [];
  for (const item of Array.isArray(store.staff) ? (store.staff as Record<string, unknown>[]) : []) {
    const person = text(item.code);
    if (!person) continue;
    const personTarget = n(item.target);
    const personSold = n(item.mtd_here);
    const stats = activity.get(person) || { bills: 0, units: 0, cap: 0 };
    const pace = project(personSold, personTarget);
    team.push({
      code: person,
      name: text(item.name) || pack.names[person] || person,
      target: personTarget || null,
      sold: personSold,
      achievement: pace.achievement,
      projected: pace.projected,
      bills: stats.bills,
      units: stats.units,
      capture: stats.bills ? Math.round((stats.cap / stats.bills) * 100) : null,
      extra: false,
    });
  }
  for (const item of Array.isArray(store.extras) ? (store.extras as Record<string, unknown>[]) : []) {
    const person = text(item.code);
    if (!person || team.some((row) => row.code === person)) continue;
    const stats = activity.get(person) || { bills: 0, units: 0, cap: 0 };
    team.push({
      code: person,
      name: pack.names[person] || person,
      target: null,
      sold: n(item.mtd_here),
      achievement: null,
      projected: null,
      bills: stats.bills,
      units: stats.units,
      capture: stats.bills ? Math.round((stats.cap / stats.bills) * 100) : null,
      extra: true,
    });
  }
  team.sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name));

  const today = pktToday();
  const clock = new Date(today + "T00:00:00Z");
  const dom = clock.getUTCDate();
  const year = clock.getUTCFullYear();
  const month = clock.getUTCMonth();
  const lastYear = month === 0 ? year - 1 : year;
  const lastMonth = month === 0 ? 11 : month - 1;
  const thisMonth = windowOf(rows, `${year}-${String(month + 1).padStart(2, "0")}-01`, today);
  const priorMonth = windowOf(rows, `${lastYear}-${String(lastMonth + 1).padStart(2, "0")}-01`, monthEnd(lastYear, lastMonth, dom));
  const priorYear = windowOf(rows, `${year - 1}-${String(month + 1).padStart(2, "0")}-01`, monthEnd(year - 1, month, dom));
  const thisWeek = windowOf(rows, addDays(today, -6), today);
  const lastWeek = windowOf(rows, addDays(today, -13), addDays(today, -7));

  return {
    code: shop.code,
    name: shop.name,
    month: text(pack.progress?.month),
    label: text(pack.progress?.month_label),
    saved: text(pack.progress?.generated),
    through,
    historyThrough: pack.historyThrough,
    elapsed,
    days,
    pacePct: n(pack.progress?.pct_month_elapsed),
    target,
    sold,
    projected,
    achieved,
    projectedPct,
    gap,
    left,
    perDayNeeded: left > 0 ? gap / left : 0,
    perDaySoFar: elapsed > 0 ? sold / elapsed : 0,
    bills: n(store.bills),
    units: n(store.units),
    capture: periodBills ? Math.round((captured / periodBills) * 100) : null,
    latestDay: latest,
    latestNet: latest ? latestRows.reduce((sum, row) => sum + row.s - row.ret, 0) : null,
    compare: [
      { label: "Month to date vs last month", when: `${dayLabel(priorMonth.from)} – ${dayLabel(priorMonth.to)}`, now: thisMonth, then: priorMonth },
      { label: "Month to date vs last year", when: `${dayLabel(priorYear.from)} – ${dayLabel(priorYear.to)}`, now: thisMonth, then: priorYear },
      { label: "Last 7 days vs the 7 before", when: `${dayLabel(lastWeek.from)} – ${dayLabel(lastWeek.to)}`, now: thisWeek, then: lastWeek },
    ],
    team,
    error: "",
  };
}
