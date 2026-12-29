// New-customer scorecard for the e-com Cockpit. Live port of finance-dashboard/tools/build_new_customers.mjs.
//
// LIVE, read-only:
//   Shopify orders since the 1st of last month, with customerJourneySummary (GraphQL query, no writes).
//     New = first ONLINE order (customerOrderIndex = 1). Channel = last visit before the order. Cancelled orders are left out.
//   Meta campaign spend (Marketing API GET, read-only): this month to yesterday, and last month. Needs META_ACCESS_TOKEN.
//
//   Google, Snapchat and TikTok spend, month to yesterday (lib/live/channel-daily.ts); blank unless every day is known.
//   The ceiling: average first order x margin (lib/marketing/ad-figures.ts). The target: E-com targets.
// The return rate is that of ALL online orders of the channel, not only first orders: first orders are not split out yet.
//
// No snapshot fallback: when Shopify is not configured or the build fails, the feed is null and the page says so.
//   - no META_ACCESS_TOKEN -> the Shopify counts stay live, the Meta cost fields are blank and the feed says why.
// Month to YESTERDAY only (Pakistan time). Aggregates only: no order names, phones or addresses leave this file.
import { BACKOFF_MS, GRAPH, ECOM_TARGETS_KEY, NEW_CUSTOMERS_KEY, NEW_CUSTOMERS_LABEL, NEW_CUSTOMERS_MAX_ORDER_PAGES, ORDERS_Q, PAID, SERVE_STALE, TTL } from "@/lib/constants";
import type { CampaignRow, ChannelRow, MetaCamp, MetaSpend, NewCustomersBuilt, NewCustomersFeed, NewCustomersOrderNode, NewCustomersOrdersPage, Order } from "@/lib/types";
import { metaAccounts as sharedMetaAccounts, metaRate } from "@/lib/api/meta";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { readAppConfig } from "@/lib/live/app-config";
import { getChannelDaily } from "@/lib/live/channel-daily";
import { getContributionMargin } from "@/lib/live/contribution-margin";
import { loadReturns } from "@/lib/live/ecom-returns";
import { breakEvenRoas, CEILING_WATCH, ceilingStatus, newCustomerCeiling } from "@/lib/marketing/ad-figures";
import { channelTotal } from "@/lib/marketing/channel-math";
import { goalsFor } from "@/lib/marketing/cockpit-rules";
import { cached } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

// ---- output shape (the same shape the legacy builder wrote to data/marketing/new_customers.json) -------------------------

// ---- small helpers ------------------------------------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, "0");
const pktNow = () => new Date(Date.now() + 5 * 3600e3);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5));
const dayOf = (ts: string) => ymd(new Date(Date.parse(ts) + 5 * 3600e3));
const stamp = () => pktNow().toISOString().slice(0, 16).replace("T", " ");
const daysIn = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const pc = (a: number, b: number) => (b ? +((100 * a) / b).toFixed(1) : null);
const r0 = (x: number | null | undefined) => (x == null || !isFinite(x) ? null : Math.round(x));
const r1 = (x: number | null | undefined) => (x == null || !isFinite(x) ? null : +x.toFixed(1));
const div = (a: number | null, b: number | null | undefined) => (a != null && b ? a / b : null);
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const low = (v: unknown) => (v == null ? "" : String(v).toLowerCase().trim());
const sumMap = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

export function reasonOf(e: unknown): string {
  const msg = e instanceof Error ? e.message : "unknown error";
  return msg.replace(/access_token=[^&\s"]+/g, "access_token=***").slice(0, 200);
}

// Same rule as the legacy pull: which kind of traffic a visit was.
function classify(s: string): string | null {
  if (!s) return null;
  if (/mergn/.test(s)) return "mergn";
  if (/facebook|instagram|\bfb\b|\big\b|\bmeta\b/.test(s)) return "meta";
  if (/snap/.test(s)) return "snapchat";
  if (/tiktok/.test(s)) return "tiktok";
  if (/google/.test(s) && !/android\.gm\b/.test(s)) return "google";
  return null;
}

// ---- Shopify (read-only) --------------------------------------------------------------------------------------------------

function toOrder(n: NewCustomersOrderNode): Order {
  const j = n.customerJourneySummary;
  const visit = j?.lastVisit || j?.firstVisit || null;
  const src = low(visit?.source);
  const utm = low(visit?.utmParameters?.source);
  const channel = !visit
    ? "unknown"
    : classify(utm) === "mergn"
      ? "mergn"
      : classify(src) || classify(utm) || (src === "direct" ? "direct" : "other");
  const camp = visit?.utmParameters?.campaign;
  const sub = n.subtotalPriceSet?.shopMoney.amount ?? n.totalPriceSet?.shopMoney.amount;
  return {
    day: dayOf(n.createdAt),
    cancelled: Boolean(n.cancelledAt),
    idx: j?.customerOrderIndex == null ? null : Number(j.customerOrderIndex),
    channel,
    utm_campaign: camp ? String(camp).slice(0, 80) : null,
    value: num(sub), // merchandise after discounts, before delivery
  };
}

async function fetchOrders(fromDay: string): Promise<Order[]> {
  const orders: Order[] = [];
  let after: string | null = null;
  for (let page = 0; page <= NEW_CUSTOMERS_MAX_ORDER_PAGES; page++) {
    if (page === NEW_CUSTOMERS_MAX_ORDER_PAGES) throw new Error(`Shopify order walk stopped after ${NEW_CUSTOMERS_MAX_ORDER_PAGES} pages - refusing an incomplete count`);
    const d: NewCustomersOrdersPage = await shopifyGraph<NewCustomersOrdersPage>(ORDERS_Q, { q: `created_at:>=${fromDay}`, after });
    for (const node of d.orders.nodes) orders.push(toOrder(node));
    if (!d.orders.pageInfo.hasNextPage) break;
    after = d.orders.pageInfo.endCursor;
  }
  return orders;
}

// ---- Meta (read-only GET) -------------------------------------------------------------------------------------------------

// Shared with lib/live/stock-ads-guard.ts. Read-only GET helpers.
export const metaToken = () => process.env.META_ACCESS_TOKEN?.trim() || "";

// Errors name the endpoint and status only: never the URL, which carries the token.
export async function metaRows(path: string, params: Record<string, string>, maxPages = 20): Promise<Record<string, unknown>[]> {
  const token = metaToken();
  if (!token) throw new Error("META_ACCESS_TOKEN is not set");
  const url = new URL(GRAPH + path);
  for (const [k, v] of Object.entries({ limit: "500", ...params })) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const what = path.split("/").pop() || path;
  const out: Record<string, unknown>[] = [];
  let next: string | null = url.toString();
  for (let page = 0; next && page < maxPages; page++) {
    const res: Response = await fetch(next, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Meta ${what} answered HTTP ${res.status}`);
    const body = (await res.json()) as { data?: Record<string, unknown>[]; paging?: { next?: string } };
    out.push(...(body.data || []));
    next = body.paging?.next || null;
  }
  if (next) throw new Error(`Meta ${what} has more pages than the build reads`);
  return out;
}

/** The Mendeez ad accounts (lib/api/meta.ts), or an empty list when there is none. */
export async function metaAccounts(): Promise<{ id: string; name: string; currency: string }[]> {
  try {
    return await sharedMetaAccounts();
  } catch (e) {
    if (e instanceof Error && e.message === "missing-account") return [];
    throw e;
  }
}

async function addSpend(acct: string, since: string, until: string, rate: number, into: Map<string, number>, camps: Map<string, MetaCamp>) {
  const rows = await metaRows(`/act_${acct}/insights`, {
    level: "campaign",
    time_range: JSON.stringify({ since, until }),
    fields: "campaign_id,campaign_name,spend",
  });
  for (const r of rows) {
    const id = String(r.campaign_id);
    into.set(id, (into.get(id) || 0) + num(r.spend) * rate);
    if (!camps.has(id)) camps.set(id, { name: String(r.campaign_name || id), account: null, status: null });
  }
}

async function loadMeta(from: string, to: string, prevFrom: string, prevTo: string): Promise<MetaSpend> {
  if (!metaToken()) throw new Error("META_ACCESS_TOKEN is not set");
  const accounts = await metaAccounts();
  if (!accounts.length) throw new Error("no Meta ad account (META_AD_ACCOUNT_ID is blank)");
  const out: MetaSpend = { camps: new Map(), thisSpend: new Map(), prevSpend: new Map() };
  for (const acct of accounts) {
    const label = acct.name || `act_${acct.id}`;
    const rate = await metaRate(acct);
    const camps = await metaRows(`/act_${acct.id}/campaigns`, { fields: "id,name,effective_status" });
    for (const c of camps) {
      out.camps.set(String(c.id), { name: String(c.name || c.id), account: label, status: String(c.effective_status || "") || null });
    }
    await addSpend(acct.id, from, to, rate, out.thisSpend, out.camps);
    await addSpend(acct.id, prevFrom, prevTo, rate, out.prevSpend, out.camps);
  }
  return out;
}

// ---- the build -----------------------------------------------------------------------------------------------------------

async function build(): Promise<NewCustomersBuilt> {
  const asOf = ymd(pktNow());
  const to = addDays(asOf, -1); // today is partial
  const month = to.slice(0, 7);
  const from = `${month}-01`;
  const dim = daysIn(month);
  const daysElapsed = +to.slice(8, 10);
  const daysLeft = dim - daysElapsed;
  const prevMonth = ymd(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1))).slice(0, 7);
  const prevFrom = `${prevMonth}-01`;
  const prevDim = daysIn(prevMonth);
  const prevTo = `${prevMonth}-${pad2(prevDim)}`;

  const orders = (await fetchOrders(addDays(prevFrom, -1))).filter((o) => !o.cancelled);

  let meta: MetaSpend | null = null;
  let metaReason: string | null = null;
  try {
    meta = await loadMeta(from, to, prevFrom, prevTo);
  } catch (e) {
    metaReason = reasonOf(e);
  }

  const isNew = (o: Order) => o.idx === 1;
  const mtd = orders.filter((o) => o.day >= from && o.day <= to);
  const prev = orders.filter((o) => o.day >= prevFrom && o.day <= prevTo);
  const last7 = orders.filter((o) => o.day >= addDays(to, -6) && o.day <= to);
  const newMtd = mtd.filter(isNew);

  const [daily, margin, returns, targetsDoc] = await Promise.all([
    getChannelDaily({ from, to }),
    getContributionMargin(),
    loadReturns(),
    readAppConfig<Record<string, unknown>>(ECOM_TARGETS_KEY),
  ]);
  const marginPct = margin?.ecom_margin_pct ?? null;
  const goal = goalsFor(targetsDoc, month)?.newCustomers ?? { target: null, status: "" };
  const blendedReturn = returns.metrics?.rto_pct ?? null;
  const returnOf = (key: string): { pct: number | null; basis: string | null } => {
    const own = returns.byChannel?.available ? returns.byChannel.by_channel.find((c) => c.channel === key && !c.low_n) : undefined;
    return own?.rto_pct != null ? { pct: own.rto_pct, basis: "this channel, all online orders" } : { pct: blendedReturn, basis: blendedReturn == null ? null : "all channels, all online orders" };
  };
  const delivered = (n: number, pct: number | null) => (pct == null ? null : n * (1 - pct / 100));
  const spendDaily = (key: "google" | "snapchat" | "tiktok") => {
    const t = channelTotal(daily.book.platforms[key], { from, to });
    const state = daily.states.find((s) => s.key === key);
    if (t.full) return { spend: t.spend, basis: `${state?.state === "sheet" ? "daily Google Ads sheet" : "read from the platform"}, ${from}..${to}` };
    return { spend: null, basis: t.none ? (state?.state === "failed" ? "connected, but not read" : "not connected") : `only ${t.known} of ${t.days} days known` };
  };
  const others = { google: spendDaily("google"), snapchat: spendDaily("snapchat"), tiktok: spendDaily("tiktok") };

  // spend per channel: Meta from its campaigns, the others from their day rows; unknown stays blank
  const metaSpendMtd = meta ? sumMap(meta.thisSpend) : null;
  const metaSpendPrev = meta ? sumMap(meta.prevSpend) : null;
  const spendOf: Record<string, number | null> = { meta: metaSpendMtd, google: others.google.spend, snapchat: others.snapchat.spend, tiktok: others.tiktok.spend };
  const basisOf: Record<string, string | null> = {
    meta: meta ? `exact, Meta campaigns ${from}..${to} (Meta Marketing API)` : null,
    google: others.google.basis,
    snapchat: others.snapchat.basis,
    tiktok: others.tiktok.basis,
  };

  const firstVal = newMtd.length ? newMtd.reduce((a, o) => a + o.value, 0) / newMtd.length : null;
  const ceiling = newCustomerCeiling(firstVal, marginPct);

  const chRow = (key: string, rows: Order[]): ChannelRow => {
    const nw = rows.filter(isNew);
    const n = nw.length;
    const paid = PAID.includes(key);
    const spend = paid ? spendOf[key] ?? null : null;
    const ret = returnOf(key);
    const dn = delivered(n, ret.pct);
    const perDelivered = paid ? div(spend, dn) : null;
    const row: ChannelRow = {
      key,
      label: NEW_CUSTOMERS_LABEL[key] || key,
      paid,
      orders: rows.length,
      new: n,
      new_pct: pc(n, rows.length),
      new_value_avg: r0(n ? nw.reduce((a, o) => a + o.value, 0) / n : null),
      spend: r0(spend),
      spend_basis: paid ? basisOf[key] ?? null : null,
      spend_estimated: false,
      cost_per_new: r0(paid ? div(spend, n) : null),
      return_pct_used: ret.pct,
      return_basis: ret.basis,
      delivered_new_est: r0(dn),
      cost_per_delivered_new: r0(perDelivered),
      status: spend ? (n === 0 ? "none" : ceilingStatus(perDelivered, n, ceiling)) : null,
    };
    if (key === "google") {
      row.note = "Shopify cannot split paid Google from free search, so this cost is spend over ALL Google new customers.";
    }
    if (key === "snapchat" || key === "tiktok") {
      row.note = "Counted on last visit only. The platform claims far more orders than land here, so judge it on the Budget by results table as well.";
    }
    return row;
  };

  const grp = new Map<string, Order[]>();
  for (const o of mtd) grp.set(o.channel, [...(grp.get(o.channel) || []), o]);
  const by_channel = [...grp.entries()].map(([k, rows]) => chRow(k, rows));
  if (meta && (spendOf.meta ?? 0) > 0 && !grp.has("meta")) by_channel.push(chRow("meta", []));
  by_channel.sort((a, b) => b.new - a.new);

  // Meta by campaign: utm_campaign on the order is the Meta campaign id
  let by_campaign: CampaignRow[] = [];
  if (meta) {
    const cg = new Map<string, Order[]>();
    for (const o of mtd.filter((x) => x.channel === "meta")) {
      const id = o.utm_campaign && meta.camps.has(o.utm_campaign) ? o.utm_campaign : o.utm_campaign ? "_other" : "_none";
      cg.set(id, [...(cg.get(id) || []), o]);
    }
    const ids = new Set<string>([
      ...[...cg.keys()].filter((k) => k[0] !== "_"),
      ...[...meta.thisSpend.entries()].filter(([, s]) => s > 0).map(([id]) => id),
    ]);
    by_campaign = [...ids].map((id) => {
      const rows = cg.get(id) || [];
      const n = rows.filter(isNew).length;
      const c = meta.camps.get(id);
      const spend = meta.thisSpend.has(id) ? meta.thisSpend.get(id)! : null;
      return {
        id,
        name: c?.name || id,
        account: c?.account ?? null,
        effective_status: c?.status ?? null,
        spend: r0(spend),
        orders: rows.length,
        new: n,
        new_pct: pc(n, rows.length),
        cost_per_new: r0(div(spend, n)),
        delivered_new_est: r0(delivered(n, returnOf("meta").pct)),
        cost_per_delivered_new: r0(div(spend, delivered(n, returnOf("meta").pct))),
        status: spend ? (n === 0 ? "none" : ceilingStatus(div(spend, delivered(n, returnOf("meta").pct)), n, ceiling)) : null,
      };
    });
    for (const [key, name] of [
      ["_none", "Meta, no campaign tag on the order"],
      ["_other", "Meta, tag does not match a campaign"],
    ] as const) {
      const rows = cg.get(key) || [];
      if (!rows.length) continue;
      const n = rows.filter(isNew).length;
      by_campaign.push({
        id: key,
        name,
        account: null,
        effective_status: null,
        spend: null,
        orders: rows.length,
        new: n,
        new_pct: pc(n, rows.length),
        cost_per_new: null,
        delivered_new_est: null,
        cost_per_delivered_new: null,
        status: null,
      });
    }
    by_campaign.sort((a, b) => (b.spend || 0) - (a.spend || 0));
  }

  // totals and pace (month to yesterday)
  const n = newMtd.length;
  const perDay = daysElapsed ? n / daysElapsed : null;
  const n7 = last7.filter(isNew).length;
  const perDay7 = n7 / 7;
  const prevNew = prev.filter(isNew).length;
  const prevPerDay = prevDim ? prevNew / prevDim : null;
  const knownSpend = PAID.map((k) => spendOf[k]).filter((x): x is number => x != null);
  const spendMissing = PAID.filter((k) => spendOf[k] == null);
  const paidSpend = knownSpend.length ? knownSpend.reduce((a, b) => a + b, 0) : null;

  const prevMeta = prev.filter((o) => o.channel === "meta");
  const prevMetaNew = prevMeta.filter(isNew).length;

  const flags: string[] = [];
  if (!meta) flags.push(`Meta spend is not live (${metaReason}): the Meta cost columns and the blended cost are blank.`);
  for (const k of ["google", "snapchat", "tiktok"] as const) {
    if (others[k].spend == null) flags.push(`${NEW_CUSTOMERS_LABEL[k]} spend is ${others[k].basis}: its cost per new customer, and the blended cost, are blank.`);
  }
  if (blendedReturn == null) flags.push("The courier return rate could not be read: delivered new customers are blank.");
  if (ceiling == null) flags.push("The margin could not be read: the cost ceiling and the statuses are blank.");
  if (goal.target == null) flags.push("No new-customer target is saved for this month in E-com targets.");
  const allSpend = spendMissing.length ? null : paidSpend;
  const deliveredNew = delivered(n, blendedReturn);
  const pctOfTarget = goal.target ? (100 * n) / goal.target : null;

  return {
    metaReason,
    feed: {
      generated: stamp(),
      as_of: asOf,
      available: true,
      reason: null,
      month,
      range: { from, to },
      days_elapsed: daysElapsed,
      days_in_month: dim,
      days_left: daysLeft,
      in_sale: false,
      sale: null,
      totals: {
        orders: mtd.length,
        new: n,
        new_pct: pc(n, mtd.length),
        new_per_day: r1(perDay),
        new_per_day_7d: r1(perDay7),
        new_7d: n7,
        projection: {
          at_month_pace: r0(perDay != null ? perDay * dim : null),
          low: r0(prevPerDay != null ? n + prevPerDay * daysLeft : null),
          high: r0(n + perDay7 * daysLeft),
          basis:
            "Month pace = new per day so far x days in month. Low = the rest of the month at last month's daily rate. High = the rest at the last 7 days' rate.",
        },
        target: goal.target,
        target_status: goal.status || null,
        pct_of_target: r1(pctOfTarget),
        needed_per_day: goal.target && daysLeft ? r1(Math.max(0, goal.target - n) / daysLeft) : null,
        ad_spend: r0(paidSpend),
        ad_spend_missing: spendMissing,
        cost_per_new: r0(div(allSpend, n)),
        delivered_new_est: r0(deliveredNew),
        cost_per_delivered_new: r0(div(allSpend, deliveredNew)),
        status: allSpend == null ? null : ceilingStatus(div(allSpend, deliveredNew), n, ceiling),
      },
      ceiling: {
        first_order_value_avg: r0(firstVal),
        breakeven_roas: breakEvenRoas(marginPct),
        breakeven_cost_per_delivered_new: r0(ceiling),
        watch_up_to: r0(ceiling == null ? null : ceiling * CEILING_WATCH),
        basis: "Average first order this month x online margin: the most an ad may cost per delivered new customer before the first order loses money.",
      },
      first_order_return: {
        available: blendedReturn != null,
        blended_pct: blendedReturn,
        n: returns.metrics?.sample_n ?? 0,
        settled_cut: null,
        by_channel: {},
        basis: "The courier return rate of all online orders old enough to have settled. First orders are not split out.",
      },
      last_month: {
        month: prevMonth,
        orders: prev.length,
        new: prevNew,
        new_pct: pc(prevNew, prev.length),
        new_per_day: r1(prevPerDay),
        meta_orders: prevMeta.length,
        meta_new: prevMetaNew,
        meta_spend: r0(metaSpendPrev),
        meta_cost_per_new: r0(div(metaSpendPrev, prevMetaNew)),
        meta_cost_per_delivered_new: null,
        other_spend: null,
        other_spend_note:
          "Google, Snapchat and TikTok spend for last month is not read here. See the Overview for past dates.",
      },
      by_channel,
      by_campaign,
      daily: [...mtd
        .reduce((m, o) => {
          const x = m.get(o.day) || { orders: 0, new: 0 };
          x.orders++;
          if (isNew(o)) x.new++;
          m.set(o.day, x);
          return m;
        }, new Map<string, { orders: number; new: number }>())
        .entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([date, x]) => ({ date, orders: x.orders, new: x.new })),
      flags,
      caveat:
        "New = the customer's first ONLINE order. Someone who has bought in a shop and now buys online for the first time counts as new. " +
        "Channel = the last visit before the order, as Shopify records it. Meta, Snapchat and TikTok each claim more orders than this. " +
        "Cost per new customer divides ad spend by new customers only, although the same ads also bring repeat orders. " +
        "Month to yesterday only (Pakistan time). Cancelled orders are left out. The sale calendar is not checked live, so in_sale is false.",
      source:
        "Shopify Admin orders and customerJourneySummary (read-only) x Meta Marketing API campaign insights (read-only). Other channels' day rows, GTech margin and courier returns.",
    },
  };
}

// ---- entry point ---------------------------------------------------------------------------------------------------------

let lastFail: { at: number; reason: string } | null = null;

function unavailable(reason: string): null {
  markFallback(NEW_CUSTOMERS_KEY, `Live new-customer data is not available (${reason}). Nothing is shown until the live build works.`);
  return null;
}

/**
 * The new-customer scorecard: live from Shopify orders and Meta spend. Null when the live build fails.
 * Cached 30 minutes; a failed build is retried after 2 minutes.
 */
export async function getNewCustomers(): Promise<NewCustomersFeed | null> {
  if (!shopifyConfigured()) return unavailable("SHOPIFY_API_KEY is not set");
  if (lastFail && Date.now() - lastFail.at < BACKOFF_MS) return unavailable(lastFail.reason);
  try {
    const built = await cached(NEW_CUSTOMERS_KEY, TTL.ads, build, SERVE_STALE);
    lastFail = null;
    // re-mark on every read: a cached value never reaches the build again, so the banner must come from here
    if (built.metaReason) {
      markFallback(NEW_CUSTOMERS_KEY, `Meta spend is not live (${built.metaReason}), so cost per new customer is blank. The Shopify counts are live.`);
    } else {
      clearFallback(NEW_CUSTOMERS_KEY);
    }
    return built.feed;
  } catch (e) {
    const reason = reasonOf(e);
    lastFail = { at: Date.now(), reason };
    console.warn("[new-customers] live build failed:", reason);
    return unavailable(reason);
  }
}
