import { FRESH_MS_1_MIN, MONTH_NAMES } from "@/lib/constants";
import type { MonthPerson, SalesMonth } from "@/lib/types";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";
import { addDays } from "@/lib/services/dates";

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
  return `${MONTH_NAMES[index] || month} ${month.slice(0, 4)}`;
}

function staleHours(stamp: string) {
  const at = Date.parse(stamp.replace(" ", "T") + ":00+05:00");
  if (!Number.isFinite(at)) return null;
  return (Date.now() - at) / 3600000;
}

/** A saved feed from before shop_nets existed has none: the branch view then shows the people's total only. */
function readShopNets(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, number> = {};
  for (const [code, net] of Object.entries(value as Record<string, unknown>)) out[code] = n(net);
  return out;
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
    shopNets: readShopNets(raw.shop_nets),
    error: "",
  };
}

export async function getSalesMonth(): Promise<SalesMonth> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache.data;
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
      shopNets: {},
      error: "This month's salesperson figures are not on this server.",
    };
  }
}

/** The month's salesperson figures narrowed to people at some shops. People not at a shop are dropped. */
export function scopedSalesMonth(data: SalesMonth, codes: string[]): SalesMonth {
  return { ...data, people: data.people.filter((person) => codes.includes(person.shopCode)) };
}

/** One branch's month, added up from the salespeople listed at it. */
export type MonthBranch = {
  code: string;
  name: string;
  people: number;
  net: number;
  target: number;
  achievement: number | null;
  bills: number;
  units: number;
  atv: number | null;
  upt: number | null;
  asp: number | null;
  bigBills: number;
  bigNet: number;
  remaining: number | null;
  projAchievement: number | null;
  share: number | null;
  /** the shop's own net sales for the same days (every bill), or null when the feed has none */
  shopNet: number | null;
  /** shopNet less the listed people's net: the manager's bills, bills with no salesperson, and bills by people listed elsewhere */
  others: number | null;
};

/**
 * The month's figures per branch, from the people at each branch. Ratios are worked from the totals (sales over bills,
 * units over bills, and so on), not averaged, so a branch with more bills counts for more. Achievement is net sales of
 * the people with a target over their targets. `share` is the branch's part of `totalNet`, the sales of every branch shown.
 */
export function branchMonth(
  people: MonthPerson[],
  branches: { code: string; name: string }[],
  totalNet: number,
  shopNets: Record<string, number> = {},
): MonthBranch[] {
  return branches.map((branch) => {
    const shopNet = branch.code in shopNets ? shopNets[branch.code] : null;
    const mine = people.filter((person) => person.shopCode === branch.code);
    const sum = (pick: (person: MonthPerson) => number) => mine.reduce((total, person) => total + pick(person), 0);
    const net = sum((p) => p.net);
    const bills = sum((p) => p.bills);
    const units = sum((p) => p.units);
    const target = sum((p) => p.target);
    const withTarget = mine.filter((p) => p.target > 0);
    const netWithTarget = withTarget.reduce((total, p) => total + p.net, 0);
    const remainingKnown = mine.filter((p) => p.remaining != null);
    const projKnown = mine.filter((p) => p.projNet != null);
    const projNet = projKnown.reduce((total, p) => total + (p.projNet || 0), 0);
    return {
      code: branch.code,
      name: branch.name,
      people: mine.length,
      net,
      target,
      achievement: target > 0 ? (netWithTarget / target) * 100 : null,
      bills,
      units,
      atv: bills > 0 ? net / bills : null,
      upt: bills > 0 ? units / bills : null,
      asp: units > 0 ? net / units : null,
      bigBills: sum((p) => p.bigBills),
      bigNet: sum((p) => p.bigNet),
      remaining: remainingKnown.length ? remainingKnown.reduce((total, p) => total + (p.remaining || 0), 0) : null,
      projAchievement: target > 0 && projKnown.length ? (projNet / target) * 100 : null,
      share: totalNet > 0 ? (net / totalNet) * 100 : null,
      shopNet,
      others: shopNet == null ? null : shopNet - net,
    };
  });
}
