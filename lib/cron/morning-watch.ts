// Morning watch: the 08:00 CEO brief, ported from finance-dashboard/api/cron/morning-watch.js.
//
// The code computes every number (computeSignals). The model only picks the points that matter and words them, and
// it is given no figures beyond the computed facts. If the model call fails, the brief goes out as numbers only.
//
// Inputs now come from the live feeds: retail shop-day sales (lib/live/retail-daily.ts, GTech) and e-com daily orders
// (lib/live/ecom-report-snapshot.ts, Shopify). Not ported yet: the cash-on-delivery float by week (the new e-com
// snapshot only has a 30-day payment split), and the discount percentage (the retail feed's discount column has no
// agreed definition here yet). Both are left out rather than guessed.
import { MO, MORNING_KEY, WATCHER_SYSTEM, WD } from "@/lib/constants";
import type { DailyShopRow, MorningWatchResult, Signals, WatchEcomDay } from "@/lib/types";
import { notify } from "@/lib/cron/notify";
import { queueWhatsApp } from "@/lib/whatsapp/outbox";
import { geminiText } from "@/lib/api/gemini";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { getEcomDaily } from "@/lib/live/ecom-report-snapshot";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { shopByCode } from "@/lib/shops";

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

/** Turns the feeds into facts. Pure: no reads, no clock except `asOf`. */
export function computeSignals({ shopDay, ecomDaily, asOf }: { shopDay: DailyShopRow[]; ecomDaily: WatchEcomDay[]; asOf: number }): Signals {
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

/** Why the model call failed, in words a reader can act on. */
function degradedWords(code: string): string {
  if (code === "missing-key") return "the AI key is not set on the server";
  if (code === "gemini-400") return "the AI service refused the request";
  if (code === "gemini-401" || code === "gemini-403") return "the AI key was not accepted";
  if (code === "gemini-429") return "the AI account has reached its usage limit for now";
  if (/^gemini-5/.test(code)) return "the AI service is down";
  if (code === "blocked") return "the AI service declined to write it";
  return `the AI summary could not be written (${code})`;
}

/**
 * The brief in plain sentences from the computed facts, for when the model cannot write it. The same numbers the
 * model would be given; nothing is judged or added.
 */
export function plainBrief(signals: Signals): string {
  type Retail = { net: number; units: number; bills: number; same_weekday_avg_net: number | null; vs_same_weekday_pct: number | null; last28d_avg_net: number | null; vs_28d_pct: number | null };
  type Returns = { yesterday_pkr: number; last14d_avg_pkr: number | null; vs_avg_pct: number | null };
  type Store = { store: string; sales: number; units: number; bills: number; avg14d: number | null; vs_avg_pct: number | null };
  type Stores = { best: Store | null; worst: Store | null; zero_sales_yesterday: string[]; count: number };
  type Ecom = { orders: number; revenue: number; same_weekday_avg_revenue: number | null; vs_same_weekday_pct: number | null };
  const rs = (n: number) => "Rs " + Math.round(n).toLocaleString("en-US");
  const pct = (p: number | null) => (p == null ? "" : `${Math.abs(p)}% ${p >= 0 ? "above" : "below"}`);
  if (!signals.report_day) return "No completed retail day was found, so there are no numbers to report.";
  const lines: string[] = [`Numbers for ${signals.report_day_label ?? signals.report_day}.`];
  const r = signals.retail as Retail | undefined;
  if (r) {
    const vs = [
      r.vs_same_weekday_pct != null && r.same_weekday_avg_net != null ? `${pct(r.vs_same_weekday_pct)} the same weekday's average (${rs(r.same_weekday_avg_net)})` : "",
      r.vs_28d_pct != null && r.last28d_avg_net != null ? `${pct(r.vs_28d_pct)} the last 28 days' average (${rs(r.last28d_avg_net)})` : "",
    ].filter(Boolean).join(", and ");
    lines.push(`Shops: ${rs(r.net)} net from ${r.bills.toLocaleString("en-US")} bills and ${r.units.toLocaleString("en-US")} units${vs ? `. That is ${vs}` : ""}.`);
  }
  const ret = signals.returns as Returns | undefined;
  if (ret) lines.push(`Returns: ${rs(ret.yesterday_pkr)}${ret.vs_avg_pct != null && ret.last14d_avg_pkr != null ? `, ${pct(ret.vs_avg_pct)} the 14-day average (${rs(ret.last14d_avg_pkr)})` : ""}.`);
  const st = signals.stores as Stores | undefined;
  const shop = (s: Store) => `${s.store}, ${rs(s.sales)} from ${s.bills} bills${s.vs_avg_pct != null && s.avg14d != null ? `, ${pct(s.vs_avg_pct)} its 14-day average (${rs(s.avg14d)})` : ""}`;
  if (st?.best) lines.push(`Best shop against its own average: ${shop(st.best)}.`);
  if (st?.worst && st.worst.store !== st.best?.store) lines.push(`Weakest shop against its own average: ${shop(st.worst)}.`);
  if (st?.zero_sales_yesterday?.length) lines.push(`No sales at: ${st.zero_sales_yesterday.join(", ")}.`);
  const e = signals.ecom as Ecom | undefined;
  if (e) lines.push(`Online: ${e.orders.toLocaleString("en-US")} Shopify orders, ${rs(e.revenue)} gross${e.vs_same_weekday_pct != null && e.same_weekday_avg_revenue != null ? `, ${pct(e.vs_same_weekday_pct)} the same weekday's average (${rs(e.same_weekday_avg_revenue)})` : ""}. This is orders placed, not comparable with the shops' net figure.`);
  return lines.join("\n");
}

export function buildUserPrompt(signals: Signals): string {
  return `Write the CEO morning brief from these computed FACTS, following your rules exactly.\n\nFACTS:\n${JSON.stringify(signals, null, 1)}`;
}

/**
 * Gathers, computes, writes the brief, pushes it to the phone (unless `push` is false), and saves it for the board.
 * `dryRun` neither pushes nor saves. The CEO page calls it with push false and the caller as `by`.
 */
export async function runMorningWatch({ dryRun = false, now = new Date(), push = true, by = "cron:morning-watch" }: { dryRun?: boolean; now?: Date; push?: boolean; by?: string } = {}): Promise<MorningWatchResult> {
  const [retail, ecom] = await Promise.all([getRetailDaily(), getEcomDaily()]);
  const signals = computeSignals({
    shopDay: retail.shop_day,
    ecomDaily: (ecom?.daily ?? []).map((e) => ({ d: e.d, orders: e.orders, revenue: e.revenue })),
    asOf: now.getTime(),
  });

  let brief: string;
  let degraded: string | null = null;
  try {
    brief = await geminiText(WATCHER_SYSTEM, buildUserPrompt(signals));
  } catch (e) {
    // The numbers still reach the phone when the model is down.
    degraded = e instanceof Error ? e.message.slice(0, 160) : "model call failed";
    brief = `Numbers only: ${degradedWords(degraded)}.\n\n${plainBrief(signals)}`;
  }

  if (dryRun) return { report_day: signals.report_day as string | null, degraded, brief, pushed: false, saved: false, dryRun, signals };

  const title = `Mendeez - morning brief (${signals.report_day_label ?? "no day"})${degraded ? " - numbers only" : ""}`;
  const pushed = push ? await notify(title, brief, { tags: "sunrise", url: "/ceo" }) : false;
  // The phone push stays while the WhatsApp outbox only previews. One brief a morning, also when the job runs twice.
  if (push) await queueWhatsApp({ type: "morning_brief", key: String(signals.as_of_pkt), body: `${title}\n\n${brief}`, by });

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
