// Morning watch: the 08:00 CEO brief, ported from finance-dashboard/api/cron/morning-watch.js.
//
// The code computes every number (computeSignals). The model only picks the points that matter and words them, and
// it is given no figures beyond the computed facts. If the model call fails, the brief goes out as numbers only.
//
// Inputs now come from the live feeds: retail shop-day sales (lib/live/retail-daily.ts, GTech) and e-com daily orders
// (lib/live/ecom-report-snapshot.ts, Shopify). Not ported yet: the cash-on-delivery float by week (the new e-com
// snapshot only has a 30-day payment split), and the discount percentage (the retail feed's discount column has no
// agreed definition here yet). Both are left out rather than guessed.
import { notify } from "@/lib/cron/notify";
import { anthropicText } from "@/lib/api/anthropic";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { getRetailDaily, type DailyShopRow } from "@/lib/live/retail-daily";
import { shopByCode } from "@/lib/shops";

export const MORNING_KEY = "morning_watch";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type EcomDay = { d: string; orders: number; revenue: number };

// --- date helpers (PKT = UTC+5, no DST) ---
const pktDate = (ms: number) => new Date(ms + 5 * 3600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
function labelDate(day: string) {
  const [y, m, d] = day.split("-");
  return `${WD[weekday(day)]} ${parseInt(d, 10)} ${MO[+m - 1]} ${y}`;
}
const r0 = (n: number) => Math.round(n || 0);
const pctChg = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null);

export type Signals = Record<string, unknown> & { report_day: string | null; report_day_label: string | null };

/** Turns the feeds into facts. Pure: no reads, no clock except `asOf`. */
export function computeSignals({ shopDay, ecomDaily, asOf }: { shopDay: DailyShopRow[]; ecomDaily: EcomDay[]; asOf: number }): Signals {
  const today = pktDate(asOf);
  const net = (r: { s: number; ret: number }) => (r.s || 0) - (r.ret || 0);

  // Retail, summed per day
  const retailByDay = new Map<string, { net: number; units: number; bills: number; returns: number }>();
  for (const r of shopDay) {
    const cur = retailByDay.get(r.d) ?? { net: 0, units: 0, bills: 0, returns: 0 };
    cur.net += net(r);
    cur.units += r.u || 0;
    cur.bills += r.b || 0;
    cur.returns += r.ret || 0;
    retailByDay.set(r.d, cur);
  }
  const ecomByDay = new Map(ecomDaily.map((e) => [e.d, e]));

  // The report day is yesterday. If there is no retail row for it, use the latest earlier day that has one.
  let day = addDays(today, -1);
  if (!retailByDay.has(day)) {
    const past = [...retailByDay.keys()].filter((d) => d < today).sort();
    day = past.length ? past[past.length - 1] : "";
  }
  const signals: Signals = { as_of_pkt: today, report_day: day || null, report_day_label: day ? labelDate(day) : null };
  if (!day || !retailByDay.has(day)) {
    signals.note = "no completed retail day found";
    return signals;
  }

  const sameWeekday = [addDays(day, -7), addDays(day, -14), addDays(day, -21), addDays(day, -28)];
  const avgOf = (keys: string[], pick: (k: string) => number | undefined) => {
    const vals = keys.map(pick).filter((v): v is number => v !== undefined);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  };

  const y = retailByDay.get(day)!;
  const swNet = avgOf(sameWeekday, (k) => retailByDay.get(k)?.net);
  const last28 = avgOf(Array.from({ length: 28 }, (_, i) => addDays(day, -1 - i)), (k) => retailByDay.get(k)?.net);
  signals.retail = {
    net: r0(y.net),
    units: r0(y.units),
    bills: r0(y.bills),
    same_weekday_avg_net: swNet != null ? r0(swNet) : null,
    vs_same_weekday_pct: swNet != null ? pctChg(y.net, swNet) : null,
    last28d_avg_net: last28 != null ? r0(last28) : null,
    vs_28d_pct: last28 != null ? pctChg(y.net, last28) : null,
    same_weekday_basis_days: sameWeekday.filter((k) => retailByDay.has(k)).length,
  };

  // Returns against the last 14 days
  const retHist = avgOf(Array.from({ length: 14 }, (_, i) => addDays(day, -1 - i)), (k) => retailByDay.get(k)?.returns);
  signals.returns = {
    yesterday_pkr: r0(y.returns),
    last14d_avg_pkr: retHist != null ? r0(retHist) : null,
    vs_avg_pct: retHist != null ? pctChg(y.returns, retHist) : null,
  };

  // Each shop against its own 14-day average
  const shopTotals = new Map<string, { name: string; rows: DailyShopRow[] }>();
  for (const r of shopDay) {
    const cur = shopTotals.get(r.loc) ?? { name: shopByCode(r.loc)?.name ?? r.loc, rows: [] };
    cur.rows.push(r);
    shopTotals.set(r.loc, cur);
  }
  const stores: { store: string; sales: number; units: number; bills: number; avg14d: number | null; vs_avg_pct: number | null; had_data: boolean }[] = [];
  for (const { name, rows } of shopTotals.values()) {
    const yRow = rows.find((r) => r.d === day);
    const hist = rows.filter((r) => r.d < day && r.d >= addDays(day, -14));
    const avg = hist.length ? hist.reduce((s, r) => s + net(r), 0) / hist.length : null;
    const s = yRow ? net(yRow) : 0;
    stores.push({
      store: name,
      sales: r0(s),
      units: yRow?.u ?? 0,
      bills: yRow?.b ?? 0,
      avg14d: avg != null ? r0(avg) : null,
      vs_avg_pct: avg != null ? pctChg(s, avg) : null,
      had_data: Boolean(yRow),
    });
  }
  const ranked = stores.filter((s) => s.vs_avg_pct != null).sort((a, b) => (b.vs_avg_pct ?? 0) - (a.vs_avg_pct ?? 0));
  signals.stores = {
    best: ranked[0] ?? null,
    worst: ranked.length ? ranked[ranked.length - 1] : null,
    zero_sales_yesterday: stores.filter((s) => s.had_data && s.sales === 0).map((s) => s.store),
    count: stores.length,
  };

  // E-com: Shopify orders placed on the day. Not the same basis as the retail figures, so it is reported on its own.
  const eDay = ecomByDay.get(day);
  if (eDay) {
    const swE = avgOf(sameWeekday, (k) => ecomByDay.get(k)?.revenue);
    signals.ecom = {
      note: "Shopify orders placed on the day (gross). Not comparable with the retail net figure.",
      orders: eDay.orders,
      revenue: r0(eDay.revenue),
      same_weekday_avg_revenue: swE != null ? r0(swE) : null,
      vs_same_weekday_pct: swE != null ? pctChg(eDay.revenue, swE) : null,
    };
  }
  return signals;
}

export const WATCHER_SYSTEM = `You are the early-morning analyst for the CEO of Mendeez, a Pakistan menswear retailer (9 physical stores + one online store). Each morning you receive a JSON of FACTS already computed from yesterday's real sales versus what is normal. Tell the CEO only the things that actually matter, readable in under 90 seconds.

HARD RULES:
- Use ONLY numbers present in the FACTS. Never invent, infer, or add a figure that isn't there. If something isn't in the data, don't mention it.
- The fair comparison is the SAME WEEKDAY (a Friday vs recent Fridays), provided as vs_same_weekday_pct. Prefer it over the 28-day average.
- Keep retail and e-com figures apart. E-com is orders placed, not the retail net figure.
- Lead with the single most important item. Maximum 3 bullets. Each bullet = the plain point + its key number + (only when genuinely useful) " -> <one short action>".
- Calm, direct, plain English. No greeting, no sign-off, no hype, no emojis, no hedging about data quality, no USD.
- If yesterday was an ordinary, in-line day, SAY SO in one line and stop. Do not manufacture concern.
- Money format: "PKR 1.2M", "PKR 740k".

OUTPUT exactly this shape:
Line 1: "Yesterday (<report_day_label>): <verdict in 8 words or fewer>"
Then up to 3 lines, each starting with "- ".`;

export function buildUserPrompt(signals: Signals): string {
  return `Write the CEO morning brief from these computed FACTS, following your rules exactly.\n\nFACTS:\n${JSON.stringify(signals, null, 1)}`;
}

export type MorningWatchResult = {
  report_day: string | null;
  degraded: string | null;
  brief: string;
  pushed: boolean;
  saved: boolean;
  dryRun: boolean;
  signals: Signals;
};

/**
 * Gathers, computes, writes the brief, pushes it to the phone (unless `push` is false), and saves it for the board.
 * `dryRun` neither pushes nor saves. The CEO page calls it with push false and the caller as `by`.
 */
export async function runMorningWatch({ dryRun = false, now = new Date(), push = true, by = "cron:morning-watch" }: { dryRun?: boolean; now?: Date; push?: boolean; by?: string } = {}): Promise<MorningWatchResult> {
  const [retail, ecom] = await Promise.all([getRetailDaily(), getEcomSnapshot()]);
  const signals = computeSignals({
    shopDay: retail.shop_day,
    ecomDaily: (ecom?.daily ?? []).map((e) => ({ d: e.d, orders: e.orders, revenue: e.revenue })),
    asOf: now.getTime(),
  });

  let brief: string;
  let degraded: string | null = null;
  try {
    brief = await anthropicText(WATCHER_SYSTEM, buildUserPrompt(signals));
  } catch (e) {
    // The numbers still reach the phone when the model is down.
    degraded = e instanceof Error ? e.message.slice(0, 160) : "model call failed";
    const facts = JSON.stringify(signals, null, 1);
    brief = `(numbers only, the AI summary is unavailable: ${degraded})\n\n` + (facts.length > 2500 ? facts.slice(0, 2500) + "\n… (truncated)" : facts);
  }

  if (dryRun) return { report_day: signals.report_day as string | null, degraded, brief, pushed: false, saved: false, dryRun, signals };

  const title = `Mendeez - morning brief (${signals.report_day_label ?? "no day"})${degraded ? " - numbers only" : ""}`;
  const pushed = push ? await notify(title, brief, { tags: "sunrise" }) : false;

  // Saving is not critical: the brief is already on the phone if it was pushed.
  let saved = false;
  try {
    const prev = (await readAppConfig<{ latest: unknown; history: unknown[] }>(MORNING_KEY, { fresh: true })) ?? { latest: null, history: [] };
    const entry = { generated: now.toISOString(), report_day: signals.report_day, degraded, brief, signals };
    await writeAppConfig(MORNING_KEY, { latest: entry, history: [entry, ...(prev.history ?? [])].slice(0, 30) }, by);
    saved = true;
  } catch (e) {
    console.warn("[morning-watch] saved failed:", e instanceof Error ? e.message : "unknown error");
  }

  return { report_day: signals.report_day as string | null, degraded, brief, pushed, saved, dryRun, signals };
}
