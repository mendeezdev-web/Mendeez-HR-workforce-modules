import { canOpen, person, shopLock } from "@/lib/access";
import { getShopCash } from "@/lib/live/shop-cash-feed";
import { listCashStores } from "@/lib/records/shop-cash";
import { depositFigure, openDeposits, rewardTotals } from "@/lib/shop-cash-rules";
import { shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

/** the authored cash records (Supabase); the POS/DSR side comes live from GTech */
const FRESH_MS = 60_000;
const GOLIVE_FROM = "2026-09-15";

/** One live (not void) entry of the cash book, with what the pages show of it. */
export type SlimEntry = {
  id: string;
  type: string;
  date: string;
  at: string;
  amount: number;
  target: string;
  drawer: number;
  petty: number;
  category: string;
  categoryName: string;
  what: string;
  purchaseDate: string;
  ref: string;
  bank: string;
  source: string;
  batch: string;
  by: string;
  note: string;
  /** a slip picture stored in this app (app_cash_slips) */
  slipId: string;
  /** pictures the old app stored in its own file store; they are not served from here */
  oldPhotos: number;
  /** a staff till reward: the bills of the purchase it pays */
  bills: string[];
  /** a reward review: the reward entry it is about, and the verdict */
  ofId: string;
  ok: boolean | null;
};
type FeedDay = { d: string; bills: number; net: number; cash: number; card: number; loyalty: number; refund: number; filed: boolean; dsrDep: number | null; dsrExp: number | null; settledGtech: number; rewards: { n: number; amt: number } };
type ShopPack = { days: FeedDay[]; entries: SlimEntry[]; today: { d: string; asOf: string; bills: number; net: number; cash: number; card: number } | null; legacy: { lastFiled: string; net: number } | null };
type Pack = { at: number; saved: string; from: string; to: string; shops: Record<string, ShopPack> };

export type CashDay = {
  date: string;
  bills: number;
  net: number;
  loyalty: number;
  cash: number;
  refund: number;
  topups: number;
  /** petty-box expenses dated this day, staff till rewards included (paid from the box, so not deducted from the deposit) */
  expenses: number;
  expected: number;
  deposited: number;
  still: number;
  card: number;
  settled: number;
  settledHere: boolean;
  filed: boolean;
  dsrDeposit: number | null;
  /** expenses on the shop's Daily Sales Report for the day (null when it was not punched) */
  dsrExpenses: number | null;
  /** staff till rewards earned on the day (commission ledger) */
  rewards: { n: number; amt: number };
  depositMissing: boolean;
  drawer: number | null;
  petty: number | null;
};

let cache: Pack | null = null;

function money(value: unknown) {
  return Math.round(Number(value) || 0);
}

/**
 * Who may mark a staff till reward "looks right" or "not right": finance and the area or regional managers (the old
 * app's rule: finance or the ASM), and the owner and tech admin. Never a shop-locked login.
 */
export function canReviewRewards(email: string) {
  if (shopLock(email)) return false;
  const role = person(email)?.role || "";
  return canOpen(email, "finance") || ["area_manager", "regional_manager", "owner", "techmaster"].includes(role);
}

/** Drops the cached book so the next read shows a save made just now. */
export function forgetOutletCash() {
  cache = null;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const records = await listCashStores().catch((e) => {
    console.warn("[outlet-cash] records:", e instanceof Error ? e.message : "read failed");
    return null;
  });
  const feed = await getShopCash().catch(() => null);
  if (!feed || !records) {
    cache = null;
    return null;
  }
  const stores = (records.stores || {}) as Record<string, { entries?: Record<string, unknown>[] }>;
  const shops: Record<string, ShopPack> = {};
  for (const raw of feed.shops) {
    const code = raw.code;
    if (!code) continue;
    const entries: SlimEntry[] = [];
    for (const row of stores[code]?.entries || []) {
      if (row.void || row.type === "void") continue;
      const details = (row.details || {}) as Record<string, unknown>;
      const slip = (row.slip || {}) as Record<string, unknown>;
      const photos = Array.isArray(row.photos) ? row.photos.length : row.photo ? 1 : 0;
      entries.push({
        id: String(row.id || ""),
        type: String(row.type || ""),
        date: String(row.date || ""),
        at: String(row.at || ""),
        amount: money(row.amount),
        target: String(details.target || ""),
        drawer: money(details.drawer),
        petty: money(details.petty),
        category: String(details.category || ""),
        categoryName: String(details.category_name || ""),
        what: String(details.what || ""),
        purchaseDate: String(details.purchase_date || ""),
        ref: String(details.bank_ref || details.slip_no || ""),
        bank: String(details.bank || ""),
        source: String(details.source || details.from || ""),
        batch: String(details.batch || ""),
        by: String(row.by_name || row.by || ""),
        note: String(row.note || details.note || ""),
        slipId: typeof slip.id === "string" ? slip.id : "",
        oldPhotos: photos,
        bills: Array.isArray(details.bills) ? details.bills.map(String) : details.bill ? [String(details.bill)] : [],
        ofId: String(details.of_id || ""),
        ok: typeof details.ok === "boolean" ? details.ok : null,
      });
    }
    const days: FeedDay[] = raw.days.map((row) => ({
      d: row.d,
      bills: row.pos.bills,
      net: row.pos.net,
      cash: row.pos.cash,
      card: row.pos.card,
      loyalty: row.pos.loyalty,
      refund: row.pos.refund_cash,
      filed: row.dsr.filed,
      dsrDep: row.dsr.filed ? row.dsr.dep ?? 0 : null,
      dsrExp: row.dsr.filed ? row.dsr.exp ?? 0 : null,
      settledGtech: (row.dsr.terminals || []).reduce((sum, terminal) => sum + terminal.settle, 0),
      rewards: { n: row.rewards?.n ?? 0, amt: row.rewards?.amt ?? 0 },
    }));
    const today = raw.today;
    const legacy = raw.legacy;
    shops[code] = {
      days,
      entries,
      today: today && today.d ? { d: today.d, asOf: today.as_of, bills: today.bills, net: today.net, cash: today.cash, card: today.card } : null,
      legacy: legacy && legacy.net_avail != null ? { lastFiled: String(legacy.last_filed || ""), net: money(legacy.net_avail) } : null,
    };
  }
  cache = { at: Date.now(), saved: feed.generated, from: feed.from, to: feed.to, shops };
  return cache;
}

function sumType(list: SlimEntry[], type: string) {
  return list.filter((row) => row.type === type).reduce((sum, row) => sum + row.amount, 0);
}

function corrections(list: SlimEntry[], target: string) {
  return list.filter((row) => row.type === "correction" && row.target === target).reduce((sum, row) => sum + row.amount, 0);
}

export async function getOutletCash(code: string) {
  const shop = shopByCode(code);
  const today = pktToday();
  const month = today.slice(0, 7);
  const from = `${month}-01`;
  const base = {
    code,
    name: shop?.name || code,
    month,
    today,
    saved: "",
    feedFrom: "",
    feedTo: "",
    error: "",
    needsGolive: false,
    goliveDate: "",
    latest: null as null | { date: string; cash: number; refund: number; topups: number; deposited: number; toDeposit: number; card: number; settled: number; settledHere: boolean; filed: boolean; dsrDeposit: number | null; depositMissing: boolean; bills: number; net: number; loyalty: number },
    partial: null as ShopPack["today"],
    petty: null as null | { balance: number; opening: number; topups: number; received: number; expenses: number; banked: number; corrections: number; countedNow: boolean },
    rewards: null as null | ReturnType<typeof rewardTotals>,
    entries: [] as SlimEntry[],
    drawer: null as number | null,
    lastCount: null as null | { date: string; drawer: number; petty: number; variance: number | null },
    earlier: [] as { date: string; still: number; cardOpen: boolean }[],
    /** sales days that still have cash to deposit, newest first: the choices for a deposit's day */
    openDays: [] as { date: string; still: number }[],
    /** this month's cash still to deposit, after netting deposits recorded on another day */
    monthStill: 0,
    /** deposits and petty top-ups dated a day the till has no full figures for yet (usually today): they count once it has */
    waiting: [] as { id: string; type: string; date: string; amount: number }[],
    days: [] as CashDay[],
    /** every full day the feed holds, oldest first, for the period views */
    allDays: [] as CashDay[],
    /** every live entry of the shop, for the period views */
    allEntries: [] as SlimEntry[],
    notFiled: 0,
    legacy: null as null | { lastFiled: string; net: number },
  };
  const pack = await load();
  if (!pack) return { ...base, error: "The cash book could not be read just now. Refresh in a minute." };
  const held = pack.shops[code];
  if (!held) return { ...base, saved: pack.saved, feedTo: pack.to, error: "No cash record for this shop yet." };

  const byDate = new Map<string, SlimEntry[]>();
  for (const entry of held.entries) {
    const list = byDate.get(entry.date) || [];
    list.push(entry);
    byDate.set(entry.date, list);
  }
  const golive = held.entries.filter((row) => row.type === "count").sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at))[0] || null;
  const afterCount = (entry: SlimEntry, day: string) => !!golive && (day > golive.date || entry.at > golive.at);
  const feedBy = new Map(held.days.map((day) => [day.d, day]));
  const dayKeys = [...new Set([...held.days.map((day) => day.d), ...byDate.keys()])].sort();
  const drawerAt = new Map<string, number>();
  const pettyAt = new Map<string, number>();
  if (golive) {
    let drawer = golive.drawer;
    let petty = golive.petty;
    for (const day of dayKeys) {
      const list = (byDate.get(day) || []).filter((entry) => afterCount(entry, day));
      const feed = feedBy.get(day);
      if (day > golive.date && feed) drawer += feed.cash - feed.refund;
      drawer += corrections(list, "drawer") - sumType(list, "petty_topup") - sumType(list, "deposit");
      petty += sumType(list, "petty_topup") + sumType(list, "petty_in") - sumType(list, "expense") - sumType(list, "petty_deposit") + corrections(list, "petty");
      drawerAt.set(day, drawer);
      pettyAt.set(day, petty);
    }
  }

  let drawerNow: number | null = null;
  let pettyNow: number | null = null;
  if (golive) {
    for (const day of dayKeys) {
      if (day > today) break;
      if (day >= golive.date) {
        drawerNow = drawerAt.get(day) ?? drawerNow;
        pettyNow = pettyAt.get(day) ?? pettyNow;
      }
    }
  }

  const figure = (day: FeedDay): CashDay => {
    const list = byDate.get(day.d) || [];
    const topups = sumType(list, "petty_topup");
    const deposited = sumType(list, "deposit");
    const settledHere = sumType(list, "card_settlement") + corrections(list, "card");
    const { expected, still } = depositFigure({ cash: day.cash, refund: day.refund, topups, deposited });
    const live = !!golive && day.d > golive.date;
    const countDay = !!golive && day.d === golive.date;
    return {
      date: day.d,
      bills: day.bills,
      net: day.net,
      loyalty: day.loyalty,
      cash: day.cash,
      refund: day.refund,
      topups,
      expenses: sumType(list, "expense"),
      expected,
      deposited,
      still,
      card: day.card,
      settled: settledHere > 0 ? settledHere : day.settledGtech,
      settledHere: settledHere > 0,
      filed: day.filed,
      dsrDeposit: day.dsrDep,
      dsrExpenses: day.dsrExp,
      rewards: day.rewards,
      depositMissing: deposited > 0 && !(day.dsrDep != null && Math.abs(day.dsrDep - deposited) <= 1),
      drawer: live || countDay ? drawerAt.get(day.d) ?? null : null,
      petty: live || countDay ? pettyAt.get(day.d) ?? null : null,
    };
  };

  const figured = [...held.days].sort((a, b) => a.d.localeCompare(b.d)).map(figure);
  const latest = figured.length ? figured[figured.length - 1] : null;
  const monthDays = figured.filter((day) => day.date >= from && day.date <= today).reverse();
  const earlier = figured
    .filter((day) => day.date < from && !!golive && day.date > golive.date && (day.still >= 10 || (day.card > 0 && day.settled === 0)))
    .map((day) => ({ date: day.date, still: day.still, cardOpen: day.card > 0 && day.settled === 0 }));

  // Deposits are dated by the sales day the cash came from (the old app's rule), so the form offers the days still open.
  // A deposit recorded on a later day than its sales day (or one slip for several days) is netted against the days before it.
  const netted = openDeposits(figured.filter((day) => day.date >= from || (!!golive && day.date > golive.date)).map((day) => ({ date: day.date, still: day.still })));
  const openDays = netted.slice(0, 14);
  const monthStill = netted.filter((day) => day.date >= from).reduce((sum, day) => sum + day.still, 0);
  const feedDays = new Set(held.days.map((day) => day.d));
  const waiting = held.entries
    .filter((entry) => (entry.type === "deposit" || entry.type === "petty_topup") && entry.date <= today && !feedDays.has(entry.date) && entry.date > (latest?.date || ""))
    .map((entry) => ({ id: entry.id, type: entry.type, date: entry.date, amount: entry.amount }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const period = { topups: 0, received: 0, expenses: 0, banked: 0, corrections: 0 };
  if (golive) {
    for (const day of dayKeys) {
      if (day < from || day > today) continue;
      const list = (byDate.get(day) || []).filter((entry) => afterCount(entry, day));
      period.topups += sumType(list, "petty_topup");
      period.received += sumType(list, "petty_in");
      period.expenses += sumType(list, "expense");
      period.banked += sumType(list, "petty_deposit");
      period.corrections += corrections(list, "petty");
    }
  }

  const lastCountEntry = held.entries.filter((row) => row.type === "count" && row.date <= today).sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at))[0] || null;
  const lastCountDay = lastCountEntry ? figured.find((day) => day.date === lastCountEntry.date) : null;
  const variance = lastCountEntry && lastCountDay && lastCountDay.drawer != null && lastCountEntry.date !== golive?.date ? lastCountEntry.drawer - lastCountDay.drawer : null;

  return {
    ...base,
    saved: pack.saved,
    feedFrom: pack.from,
    feedTo: pack.to,
    needsGolive: !golive && today >= GOLIVE_FROM,
    goliveDate: golive?.date || "",
    latest: latest
      ? {
          date: latest.date,
          cash: latest.cash,
          refund: latest.refund,
          topups: latest.topups,
          deposited: latest.deposited,
          toDeposit: Math.max(0, latest.still),
          card: latest.card,
          settled: latest.settled,
          settledHere: latest.settledHere,
          filed: latest.filed,
          dsrDeposit: latest.dsrDeposit,
          depositMissing: latest.depositMissing,
          bills: latest.bills,
          net: latest.net,
          loyalty: latest.loyalty,
        }
      : null,
    partial: held.today && held.today.d ? held.today : null,
    petty: pettyNow == null ? null : { balance: pettyNow, opening: pettyNow - period.topups - period.received + period.expenses + period.banked - period.corrections, ...period, countedNow: !!golive && golive.date >= from && golive.date <= today },
    drawer: drawerNow,
    rewards: rewardTotals(held.days, held.entries, from, today),
    entries: held.entries.filter((entry) => (entry.date >= from || entry.at.slice(0, 10) >= from) && entry.date <= today).sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at)),
    lastCount: lastCountEntry ? { date: lastCountEntry.date, drawer: lastCountEntry.drawer, petty: lastCountEntry.petty, variance } : null,
    earlier,
    openDays,
    monthStill,
    waiting,
    days: monthDays,
    allDays: figured,
    allEntries: held.entries,
    notFiled: monthDays.filter((day) => !day.filed && day.net > 0).length,
    legacy: held.legacy,
  };
}
