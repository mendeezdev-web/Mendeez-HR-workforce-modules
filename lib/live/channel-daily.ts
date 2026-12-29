// Day-by-day ad spend, orders and revenue for Meta, Google, TikTok and Snapchat, with Shopify's sales beside them, for any
// range. The Overview, the scoreboard and the trend all read this. Read-only towards the platforms. Server-only.
//
// Each channel answers for itself and says how: read live, from the daily Google Ads sheet, failed, or not connected. A
// channel that cannot be read keeps its days UNKNOWN (lib/marketing/channel-math.ts); it is never counted as zero.
import { GOOGLE_SCRIPT_ROWS_KEY, TTL } from "@/lib/constants";
import { AdMoneyError, graphRows, metaAccounts, metaConfigured, metaProblem, metaRate, purchases, rowsInRupees } from "@/lib/api/meta";
import { shopifyQl } from "@/lib/api/shopify";
import { liveAdDaily } from "@/lib/live/ad-connect";
import { rupeeRate } from "@/lib/live/ad-money";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { AD_PLATFORMS, addDays, daysOf, LAST_CLICK_GROUPS, lastClickGroup, type AdDay, type AdPlatform, type DailyBook, type DayRange, type LastClickGroup, type ShopDay } from "@/lib/marketing/channel-math";
import { GOOGLE_SHEET_LINK, newestDay, parseGoogleSheet } from "@/lib/marketing/google-script-feed";
import { cached } from "@/lib/services/cache";

export type ChannelState = {
  key: AdPlatform | "shopify";
  label: string;
  /** live = read from the platform now; sheet = the daily Google Ads sheet; failed = connected but not read; off = not connected */
  state: "live" | "sheet" | "failed" | "off";
  /** the last day this source has figures for; null when it has none */
  asOf: string | null;
  note: string;
};
export type ChannelDaily = { book: DailyBook; states: ChannelState[] };

type Read = { days: Record<string, AdDay>; state: ChannelState["state"]; asOf: string | null; note: string };

export const pktDate = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const why = (e: unknown) => (e instanceof Error ? e.message : "the read failed").replace(/access_token=[^&\s"']+/g, "access_token=***").slice(0, 240);

function parts(r: DayRange, size: number): DayRange[] {
  const out: DayRange[] = [];
  for (let from = r.from; from <= r.to; from = addDays(from, size)) {
    const end = addDays(from, size - 1);
    out.push({ from, to: end > r.to ? r.to : end });
  }
  return out;
}

// ---- Meta ------------------------------------------------------------------------------------------------------------

/** Every Mendeez account added up in rupees. One account that cannot be read or converted fails the lot: a total with an account missing would read as less spend. */
async function readMeta(r: DayRange): Promise<Record<string, AdDay>> {
  const out: Record<string, AdDay> = Object.fromEntries(daysOf(r).map((d) => [d, { spend: 0, orders: 0, revenue: 0 }]));
  for (const ac of await metaAccounts()) {
    const rate = await metaRate(ac);
    for (const p of parts(r, 90)) {
      const rows = await graphRows(`/act_${ac.id}/insights`, { level: "account", time_increment: "1", time_range: JSON.stringify({ since: p.from, until: p.to }), fields: "spend,actions,action_values" });
      for (const row of rowsInRupees(rows, rate)) {
        const d = out[String(row.date_start || "").slice(0, 10)];
        if (!d) continue;
        d.spend += num(row.spend);
        d.orders += purchases(row.actions);
        d.revenue += purchases(row.action_values);
      }
    }
  }
  return out;
}

async function metaRead(r: DayRange, today: string): Promise<Read> {
  if (!metaConfigured()) return { days: {}, state: "off", asOf: null, note: "META_ACCESS_TOKEN is not set." };
  try {
    return { days: await cached(`ads-daily:meta:${r.from}:${r.to}`, TTL.ads / 3, () => readMeta(r)), state: "live", asOf: today, note: "" };
  } catch (e) {
    return { days: {}, state: "failed", asOf: null, note: e instanceof AdMoneyError ? `${e.message}.` : metaProblem(e) };
  }
}

// ---- TikTok, Snapchat, Google ----------------------------------------------------------------------------------------

/** Null when the channel is not connected. */
async function connectedRead(id: "tiktok" | "snapchat" | "google", r: DayRange, today: string): Promise<Read | null> {
  try {
    const live = await cached(`ads-daily:${id}:${r.from}:${r.to}`, TTL.ads / 3, () => liveAdDaily(id, r));
    if (!live) return null;
    const { rate, converted, day } = await rupeeRate(live.currency);
    const days = Object.fromEntries(Object.entries(live.days).map(([d, v]) => [d, { spend: v.spend * rate, orders: v.orders, revenue: v.revenue * rate }]));
    const note = [live.source === "supermetrics" ? "Through Supermetrics." : "", converted ? `Billed in ${live.currency}, shown in rupees at ${rate.toFixed(2)}${day ? ` (${day})` : ""}.` : ""].filter(Boolean).join(" ");
    return { days, state: "live", asOf: today, note };
  } catch (e) {
    return { days: {}, state: "failed", asOf: null, note: `${why(e)}.` };
  }
}

type SheetDoc = { rows: Record<string, [spend: number, orders: number, revenue: number]>; newest: string; at: string };

async function readGoogleSheet(): Promise<Record<string, AdDay> | null> {
  const link = (process.env.GOOGLE_ADS_DAILY_CSV || "").trim();
  if (!link) return null;
  if (!GOOGLE_SHEET_LINK.test(link)) throw new Error("GOOGLE_ADS_DAILY_CSV is not a published Google Sheet link");
  const res = await fetch(link, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`the Google Ads sheet answered ${res.status}`);
  return parseGoogleSheet(await res.text());
}

/** The sheet's rows over the ones kept from earlier days: the sheet itself holds only 30 days. */
async function sheetRead(): Promise<{ rows: Record<string, AdDay>; problem: string }> {
  const [kept, fresh] = await Promise.all([
    readAppConfig<SheetDoc>(GOOGLE_SCRIPT_ROWS_KEY),
    cached("ads-daily:google-sheet", TTL.ads, readGoogleSheet).then((rows) => ({ rows, problem: "" }), (e) => ({ rows: null, problem: why(e) })),
  ]);
  const old = Object.fromEntries(Object.entries(kept?.rows ?? {}).map(([d, v]) => [d, { spend: v[0], orders: v[1], revenue: v[2] }]));
  return { rows: { ...old, ...(fresh.rows ?? {}) }, problem: fresh.problem };
}

/**
 * Keeps the sheet's rows, so days older than its 30 stay known. Run by the feed schedule; it saves only when the sheet has
 * something new. Nothing happens when no sheet is set.
 */
export async function keepGoogleSheetRows(): Promise<"none" | "same" | "saved"> {
  const fresh = await readGoogleSheet();
  if (!fresh) return "none";
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<SheetDoc>(GOOGLE_SCRIPT_ROWS_KEY);
    const rows = { ...(row?.value.rows ?? {}) };
    let changed = false;
    for (const [d, v] of Object.entries(fresh)) {
      const next: [number, number, number] = [v.spend, v.orders, v.revenue];
      if (String(rows[d]) !== String(next)) changed = true;
      rows[d] = next;
    }
    if (!changed) return "same";
    if (await writeAppConfigIf(GOOGLE_SCRIPT_ROWS_KEY, { rows, newest: newestDay(rows)!, at: new Date().toISOString() }, "google-ads-sheet", row?.updated_at ?? null)) return "saved";
  }
  throw new Error("the Google Ads rows were being saved by someone else");
}

async function googleRead(r: DayRange, today: string): Promise<Read> {
  const direct = await connectedRead("google", r, today);
  if (direct?.state === "live") return direct;
  const { rows, problem } = await sheetRead();
  const newest = newestDay(rows);
  if (!newest) return direct ?? { days: {}, state: problem ? "failed" : "off", asOf: null, note: problem ? `${problem}.` : "" };
  const days = Object.fromEntries(Object.entries(rows).filter(([d]) => d >= r.from && d <= r.to));
  const note = [
    direct ? `The Google Ads connection could not be read (${direct.note.replace(/\.$/, "")}), so these are from the daily Google Ads sheet.` : "From the daily Google Ads sheet: a day appears the next morning.",
    problem ? `The sheet could not be read just now (${problem}), so these are the rows kept from it.` : "",
  ].filter(Boolean).join(" ");
  return { days, state: "sheet", asOf: newest, note };
}

// ---- Shopify ---------------------------------------------------------------------------------------------------------

type ShopRead = { shop: Record<string, ShopDay>; lastClick: DailyBook["lastClick"] };

async function readShop(r: DayRange): Promise<ShopRead> {
  const products = (x: Record<string, string>) => num(x.gross_sales) + num(x.discounts); // discounts are negative
  const daily = await shopifyQl(`FROM sales SHOW orders, gross_sales, discounts, shipping_charges GROUP BY day SINCE ${r.from} UNTIL ${r.to} ORDER BY day LIMIT 1000`);
  if (!daily) throw new Error("Shopify did not answer the daily sales question");
  const shop: Record<string, ShopDay> = Object.fromEntries(daysOf(r).map((d) => [d, { orders: 0, revenue: 0, products: 0 }]));
  for (const x of daily) {
    const d = String(x.day || "").slice(0, 10);
    if (d in shop) shop[d] = { orders: num(x.orders), products: products(x), revenue: products(x) + num(x.shipping_charges) };
  }
  // by the visit that brought the order, a month at a time; a month that fails stays unknown
  const lastClick: DailyBook["lastClick"] = {};
  await Promise.all(
    parts(r, 31).map(async (p) => {
      const rows = await shopifyQl(`FROM sales SHOW gross_sales, discounts, shipping_charges GROUP BY day, referring_channel SINCE ${p.from} UNTIL ${p.to} ORDER BY day LIMIT 5000`);
      if (!rows) return;
      for (const d of daysOf(p)) lastClick[d] = Object.fromEntries(LAST_CLICK_GROUPS.map((k) => [k, 0])) as Record<LastClickGroup, number>;
      for (const x of rows) {
        const day = lastClick[String(x.day || "").slice(0, 10)];
        if (day) day[lastClickGroup(x.referring_channel)] = (day[lastClickGroup(x.referring_channel)] ?? 0) + products(x) + num(x.shipping_charges);
      }
    }),
  );
  return { shop, lastClick };
}

// ---- all together ----------------------------------------------------------------------------------------------------

/** Every channel for the range (days after today are left out). Never throws: a source that fails says so in `states`. */
export async function getChannelDaily(range: DayRange): Promise<ChannelDaily> {
  const today = pktDate();
  const r = { from: range.from, to: range.to > today ? today : range.to };
  const other = async (id: "tiktok" | "snapchat"): Promise<Read> => (await connectedRead(id, r, today)) ?? { days: {}, state: "off", asOf: null, note: "" };
  const shopP: Promise<ShopRead & { problem: string }> = (process.env.SHOPIFY_API_KEY || "").trim()
    ? cached(`ads-daily:shopify:${r.from}:${r.to}`, TTL.ads / 3, () => readShop(r)).then((v) => ({ ...v, problem: "" }), (e) => ({ shop: {}, lastClick: {}, problem: `${why(e)}.` }))
    : Promise.resolve({ shop: {}, lastClick: {}, problem: "off" });
  const [meta, google, tiktok, snapchat, shop] = await Promise.all([metaRead(r, today), googleRead(r, today), other("tiktok"), other("snapchat"), shopP]);
  const reads = { meta, google, tiktok, snapchat };
  const states: ChannelState[] = AD_PLATFORMS.map((p) => ({ key: p.key, label: p.label, state: reads[p.key].state, asOf: reads[p.key].asOf, note: reads[p.key].note }));
  states.push({ key: "shopify", label: "Shopify", state: shop.problem === "off" ? "off" : shop.problem ? "failed" : "live", asOf: shop.problem ? null : today, note: shop.problem === "off" ? "SHOPIFY_API_KEY is not set." : shop.problem });
  return { book: { platforms: { meta: meta.days, google: google.days, tiktok: tiktok.days, snapchat: snapchat.days }, shop: shop.shop, lastClick: shop.lastClick }, states };
}

/** Two ranges as one book (the period and its comparison). `states` are the first range's. */
export async function getChannelDailyPair(a: DayRange, b: DayRange | null): Promise<ChannelDaily> {
  // next to each other: one read; far apart (last year): two, so the months between are not pulled
  if (b && addDays(b.to, 1) === a.from) return getChannelDaily({ from: b.from, to: a.to });
  const [x, y] = await Promise.all([getChannelDaily(a), b ? getChannelDaily(b) : null]);
  if (!y) return x;
  const platforms = Object.fromEntries(AD_PLATFORMS.map((p) => [p.key, { ...y.book.platforms[p.key], ...x.book.platforms[p.key] }])) as DailyBook["platforms"];
  return { states: x.states, book: { platforms, shop: { ...y.book.shop, ...x.book.shop }, lastClick: { ...y.book.lastClick, ...x.book.lastClick } } };
}
