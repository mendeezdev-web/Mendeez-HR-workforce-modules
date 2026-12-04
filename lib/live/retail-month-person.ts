import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";
import { addDays } from "@/lib/services/dates";

const FRESH_MS = 60_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type MonthPerson = {
  code: string;
  name: string;
  shopCode: string;
  shop: string;
  offRoster: boolean;
  target: number;
  net: number;
  bills: number;
  units: number;
  achievement: number | null;
  upt: number | null;
  atv: number | null;
  asp: number | null;
  bigBills: number;
  bigNet: number;
  remaining: number | null;
  projNet: number | null;
  projAchievement: number | null;
  share: number | null;
};

export type SalesMonth = {
  month: string;
  label: string;
  generated: string;
  from: string;
  to: string;
  elapsed: number;
  days: number;
  staleHours: number | null;
  rungs: number[];
  bigBill: number | null;
  people: MonthPerson[];
  error: string;
};

let cache: { at: number; data: SalesMonth } | null = null;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function optional(value: unknown) {
  if (value == null || value === "") return null;
  const x = Number(value);
  return Number.isFinite(x) ? x : null;
}

function monthLabel(month: string) {
  const index = Number(month.slice(5, 7)) - 1;
  return `${MONTHS[index] || month} ${month.slice(0, 4)}`;
}

function staleHours(stamp: string) {
  const at = Date.parse(stamp.replace(" ", "T") + ":00+05:00");
  if (!Number.isFinite(at)) return null;
  return (Date.now() - at) / 3600000;
}

async function load(): Promise<SalesMonth> {
  const raw = (await getCommissionV2()) as unknown as Record<string, unknown>;
  const month = text(raw.month);
  const elapsed = n(raw.elapsed_days);
  const rewards = raw.rewards && typeof raw.rewards === "object" ? (raw.rewards as Record<string, unknown>) : {};
  const tiers = Array.isArray(rewards.base_tiers) ? rewards.base_tiers : [];
  const slabs = Array.isArray(rewards.cash_slabs) ? rewards.cash_slabs : [];
  const rungs = tiers
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const pct = n((item as Record<string, unknown>).min_achievement_pct);
      return pct > 0 ? [pct] : [];
    })
    .sort((a, b) => a - b);
  const thresholds = slabs.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const min = n((item as Record<string, unknown>).min_bill);
    return min > 0 ? [min] : [];
  });
  const rows = Array.isArray(raw.staff) ? raw.staff : [];
  const people: MonthPerson[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const code = text(row.code);
    if (!code) continue;
    const shopCode = text(row.store_code);
    const known = shopByCode(shopCode);
    people.push({
      code,
      name: text(row.name) || code,
      shopCode,
      shop: known?.name || "",
      offRoster: row.off_roster === true || !shopCode,
      target: n(row.target),
      net: n(row.net),
      bills: n(row.bills),
      units: n(row.units),
      achievement: optional(row.achievement),
      upt: optional(row.upt),
      atv: optional(row.atv),
      asp: optional(row.asp),
      bigBills: n(row.big_bills),
      bigNet: n(row.big_bills_net),
      remaining: optional(row.remaining),
      projNet: optional(row.proj_net),
      projAchievement: optional(row.proj_achievement),
      share: null,
    });
  }
  const shopNet = new Map<string, number>();
  for (const person of people) {
    if (!person.shopCode) continue;
    shopNet.set(person.shopCode, (shopNet.get(person.shopCode) || 0) + person.net);
  }
  for (const person of people) {
    const total = person.shopCode ? shopNet.get(person.shopCode) || 0 : 0;
    person.share = total > 0 ? Math.round((person.net / total) * 1000) / 10 : null;
  }
  people.sort((a, b) => Number(b.target > 0) - Number(a.target > 0) || (b.achievement || 0) - (a.achievement || 0) || a.name.localeCompare(b.name));
  const generated = text(raw.generated);
  return {
    month,
    label: monthLabel(month),
    generated,
    from: month ? month + "-01" : "",
    to: month && elapsed > 0 ? addDays(month + "-01", elapsed - 1) : "",
    elapsed,
    days: n(raw.days_in_month),
    staleHours: staleHours(generated),
    rungs,
    bigBill: thresholds.length ? Math.min(...thresholds) : null,
    people,
    error: "",
  };
}

export async function getSalesMonth(): Promise<SalesMonth> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  try {
    const data = await load();
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return {
      month: "",
      label: "",
      generated: "",
      from: "",
      to: "",
      elapsed: 0,
      days: 0,
      staleHours: null,
      rungs: [],
      bigBill: null,
      people: [],
      error: "This month's salesperson figures are not on this server.",
    };
  }
}

/** The month's salesperson figures narrowed to people at some shops. People not at a shop are dropped. */
export function scopedSalesMonth(data: SalesMonth, codes: string[]): SalesMonth {
  return { ...data, people: data.people.filter((person) => codes.includes(person.shopCode)) };
}
