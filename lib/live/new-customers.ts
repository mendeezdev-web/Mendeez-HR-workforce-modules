// New-customer scorecard for the e-com Cockpit. Live port of finance-dashboard/tools/build_new_customers.mjs.
//
// LIVE, read-only:
//   Shopify orders since the 1st of last month, with customerJourneySummary (GraphQL query, no writes).
//     New = first ONLINE order (customerOrderIndex = 1). Channel = last visit before the order. Cancelled orders are left out.
//   Meta campaign spend (Marketing API GET, read-only): this month to yesterday, and last month. Needs META_ACCESS_TOKEN.
//
// NOT LIVE YET (blank and flagged, never filled in): Google, Snapchat and TikTok spend (no live feed), the first-order
// return rate (courier cohorts), the break-even ROAS (margin feed) and the new-customer target.
//
// No snapshot fallback: when Shopify is not configured or the build fails, the feed is null and the page says so.
//   - no META_ACCESS_TOKEN -> the Shopify counts stay live, the Meta cost fields are blank and the feed says why.
// Month to YESTERDAY only (Pakistan time). Aggregates only: no order names, phones or addresses leave this file.
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

const KEY = "marketing:new-customers";
const GRAPH = "https://graph.facebook.com/v23.0";
const PAID = ["meta", "google", "snapchat", "tiktok"];
const LABEL: Record<string, string> = {
  meta: "Meta",
  google: "Google",
  snapchat: "Snapchat",
  tiktok: "TikTok",
  direct: "Direct",
  mergn: "Mergn (email, SMS, push)",
  other: "Other",
  unknown: "Unknown",
};
const MAX_ORDER_PAGES = 80; // 80 x 100 orders: two months is about 4,000
const BACKOFF_MS = 2 * 60_000; // after a failed live build, wait before asking Shopify again
const PURCHASE_TYPES = ["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase"];

// ---- output shape (the same shape the legacy builder wrote to data/marketing/new_customers.json) -------------------------

export type ChannelRow = {
  key: string;
  label: string;
  paid: boolean;
  orders: number;
  new: number;
  new_pct: number | null;
  new_value_avg: number | null;
  spend: number | null;
  spend_basis: string | null;
  spend_estimated: boolean;
  cost_per_new: number | null;
  return_pct_used: number | null;
  return_basis: string | null;
  delivered_new_est: number | null;
  cost_per_delivered_new: number | null;
  status: string | null;
  note?: string;
};

export type CampaignRow = {
  id: string;
  name: string;
  account: string | null;
  effective_status: string | null;
  spend: number | null;
  orders: number;
  new: number;
  new_pct: number | null;
  cost_per_new: number | null;
  delivered_new_est: number | null;
  cost_per_delivered_new: number | null;
  status: string | null;
};

export type NewCustomersFeed = {
  generated: string;
  as_of: string;
  available: boolean;
  reason: string | null;
  month: string;
  range: { from: string; to: string };
  days_elapsed: number;
  days_in_month: number;
  days_left: number;
  in_sale: boolean;
  sale: { label: string; start: string; end: string } | null;
  totals: {
    orders: number;
    new: number;
    new_pct: number | null;
    new_per_day: number | null;
    new_per_day_7d: number | null;
    new_7d: number;
    projection: { at_month_pace: number | null; low: number | null; high: number | null; basis: string };
    target: number | null;
    target_status: string | null;
    pct_of_target: number | null;
    needed_per_day: number | null;
    ad_spend: number | null;
    ad_spend_missing: string[];
    cost_per_new: number | null;
    delivered_new_est: number | null;
    cost_per_delivered_new: number | null;
    status: string | null;
  };
  ceiling: {
    first_order_value_avg: number | null;
    breakeven_roas: number | null;
    breakeven_cost_per_delivered_new: number | null;
    watch_up_to: number | null;
    basis: string;
  };
  first_order_return: {
    available: boolean;
    blended_pct: number | null;
    n: number;
    settled_cut: string | null;
    by_channel: Record<string, unknown>;
    basis: string;
  };
  last_month: {
    month: string;
    orders: number;
    new: number;
    new_pct: number | null;
    new_per_day: number | null;
    meta_orders: number;
    meta_new: number;
    meta_spend: number | null;
    meta_cost_per_new: number | null;
    meta_cost_per_delivered_new: number | null;
    other_spend: number | null;
    other_spend_note: string;
  };
  by_channel: ChannelRow[];
  by_campaign: CampaignRow[];
  daily: { date: string; orders: number; new: number }[];
  flags: string[];
  caveat: string;
  source: string;
};

// ---- small helpers ------------------------------------------------------------------------------------------------------

type Order = { day: string; cancelled: boolean; idx: number | null; channel: string; utm_campaign: string | null; value: number };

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

type Money = { shopMoney: { amount: string } } | null;
type Visit = { source: string | null; utmParameters: { source: string | null; campaign: string | null } | null } | null;
type OrderNode = {
  createdAt: string;
  cancelledAt: string | null;
  subtotalPriceSet: Money;
  totalPriceSet: Money;
  customerJourneySummary: { customerOrderIndex: number | null; firstVisit: Visit; lastVisit: Visit } | null;
};
type OrdersPage = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: OrderNode[] } };

const ORDERS_Q = `query($q:String!,$after:String){ orders(first:100, after:$after, sortKey:CREATED_AT, query:$q){ pageInfo{ hasNextPage endCursor } nodes{ createdAt cancelledAt subtotalPriceSet{ shopMoney{ amount } } totalPriceSet{ shopMoney{ amount } } customerJourneySummary{ customerOrderIndex firstVisit{ source utmParameters{ source campaign } } lastVisit{ source utmParameters{ source campaign } } } } } }`;

function toOrder(n: OrderNode): Order {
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
  for (let page = 0; page <= MAX_ORDER_PAGES; page++) {
    if (page === MAX_ORDER_PAGES) throw new Error(`Shopify order walk stopped after ${MAX_ORDER_PAGES} pages - refusing an incomplete count`);
    const d: OrdersPage = await shopifyGraph<OrdersPage>(ORDERS_Q, { q: `created_at:>=${fromDay}`, after });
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

// Primary account from META_AD_ACCOUNT_ID, plus active Mendeez accounts the token can see (same rule as lib/api/meta.ts).
export async function metaAccounts(): Promise<{ id: string; name: string }[]> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const exclude = new Set(
    String(process.env.META_AD_ACCOUNT_EXCLUDE || "")
      .split(",")
      .map((s) => s.trim().replace(/^act_/, ""))
      .filter(Boolean),
  );
  const found = new Map<string, string>();
  try {
    const rows = await metaRows("/me/adaccounts", { fields: "id,name,account_status" }, 4);
    for (const a of rows) {
      const id = String(a.id || "").replace(/^act_/, "");
      const name = String(a.name || "");
      if (id && Number(a.account_status) === 1 && /mendeez/i.test(name)) found.set(id, name);
    }
  } catch {
    /* the primary account alone */
  }
  if (primary && !found.has(primary)) found.set(primary, "");
  for (const id of exclude) found.delete(id);
  return [...found.entries()].map(([id, name]) => ({ id, name }));
}

type MetaCamp = { name: string; account: string | null; status: string | null };
type MetaSpend = { camps: Map<string, MetaCamp>; thisSpend: Map<string, number>; prevSpend: Map<string, number> };

async function addSpend(acct: string, since: string, until: string, into: Map<string, number>, camps: Map<string, MetaCamp>) {
  const rows = await metaRows(`/act_${acct}/insights`, {
    level: "campaign",
    time_range: JSON.stringify({ since, until }),
    fields: "campaign_id,campaign_name,spend",
  });
  for (const r of rows) {
    const id = String(r.campaign_id);
    into.set(id, (into.get(id) || 0) + num(r.spend));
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
    const camps = await metaRows(`/act_${acct.id}/campaigns`, { fields: "id,name,effective_status" });
    for (const c of camps) {
      out.camps.set(String(c.id), { name: String(c.name || c.id), account: label, status: String(c.effective_status || "") || null });
    }
    await addSpend(acct.id, from, to, out.thisSpend, out.camps);
    await addSpend(acct.id, prevFrom, prevTo, out.prevSpend, out.camps);
  }
  return out;
}

// ---- the build -----------------------------------------------------------------------------------------------------------

type Built = { feed: NewCustomersFeed; metaReason: string | null };

async function build(): Promise<Built> {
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

  // spend per channel: Meta is exact; the other paid channels have no live feed yet
  const metaSpendMtd = meta ? sumMap(meta.thisSpend) : null;
  const metaSpendPrev = meta ? sumMap(meta.prevSpend) : null;
  const spendOf: Record<string, number | null> = { meta: metaSpendMtd, google: null, snapchat: null, tiktok: null };
  const basisOf: Record<string, string | null> = {
    meta: meta ? `exact, Meta campaigns ${from}..${to} (Meta Marketing API)` : null,
    google: "no live feed yet",
    snapchat: "no live feed yet",
    tiktok: "no live feed yet",
  };

  const chRow = (key: string, rows: Order[]): ChannelRow => {
    const nw = rows.filter(isNew);
    const n = nw.length;
    const paid = PAID.includes(key);
    const spend = paid ? spendOf[key] ?? null : null;
    const row: ChannelRow = {
      key,
      label: LABEL[key] || key,
      paid,
      orders: rows.length,
      new: n,
      new_pct: pc(n, rows.length),
      new_value_avg: r0(n ? nw.reduce((a, o) => a + o.value, 0) / n : null),
      spend: r0(spend),
      spend_basis: paid ? basisOf[key] ?? null : null,
      spend_estimated: false,
      cost_per_new: r0(paid ? div(spend, n) : null),
      return_pct_used: null,
      return_basis: null,
      delivered_new_est: null,
      cost_per_delivered_new: null,
      status: null,
    };
    if (key === "google") {
      row.note = "Shopify cannot split paid Google from free search, so when Google spend is live this cost is spend over ALL Google new customers.";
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
        delivered_new_est: null,
        cost_per_delivered_new: null,
        status: spend && n === 0 ? "none" : null,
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
  const firstVal = newMtd.length ? newMtd.reduce((a, o) => a + o.value, 0) / newMtd.length : null;

  const prevMeta = prev.filter((o) => o.channel === "meta");
  const prevMetaNew = prevMeta.filter(isNew).length;

  const flags: string[] = [];
  if (!meta) flags.push(`Meta spend is not live (${metaReason}): the Meta cost columns and the blended cost are blank.`);
  flags.push("Google, Snapchat and TikTok spend has no live feed yet, so their cost per new customer and the blended cost are blank.");
  flags.push("The first-order return rate is not live yet (courier cohorts): delivered new customers and cost per delivered new customer are blank.");
  flags.push("The break-even ROAS is not live yet (margin feed): the cost ceiling and the statuses are blank.");
  flags.push("No new-customer target is loaded: target and pace against target are blank.");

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
        target: null,
        target_status: null,
        pct_of_target: null,
        needed_per_day: null,
        ad_spend: r0(paidSpend),
        ad_spend_missing: spendMissing,
        cost_per_new: r0(spendMissing.length ? null : div(paidSpend, n)),
        delivered_new_est: null,
        cost_per_delivered_new: null,
        status: null,
      },
      ceiling: {
        first_order_value_avg: r0(firstVal),
        breakeven_roas: null,
        breakeven_cost_per_delivered_new: null,
        watch_up_to: null,
        basis:
          "Average first order value this month divided by break-even ROAS. The break-even ROAS is not live yet (margin feed), so the ceiling is blank.",
      },
      first_order_return: {
        available: false,
        blended_pct: null,
        n: 0,
        settled_cut: null,
        by_channel: {},
        basis: "First-order return rates need courier returns on settled cohorts, which are not live yet. Delivered figures are blank.",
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
          "Google, Snapchat and TikTok spend for a past calendar month is not in the live feeds yet, so it is left blank.",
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
        "Shopify Admin orders and customerJourneySummary (read-only) x Meta Marketing API campaign insights (read-only). Google, Snapchat, TikTok, the courier return rate and the break-even ROAS are not live yet.",
    },
  };
}

// ---- entry point ---------------------------------------------------------------------------------------------------------

let lastFail: { at: number; reason: string } | null = null;

function unavailable(reason: string): null {
  markFallback(KEY, `Live new-customer data is not available (${reason}). Nothing is shown until the live build works.`);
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
    const built = await cached(KEY, TTL.ads, build, SERVE_STALE);
    lastFail = null;
    // re-mark on every read: a cached value never reaches the build again, so the banner must come from here
    if (built.metaReason) {
      markFallback(KEY, `Meta spend is not live (${built.metaReason}), so cost per new customer is blank. The Shopify counts are live.`);
    } else {
      clearFallback(KEY);
    }
    return built.feed;
  } catch (e) {
    const reason = reasonOf(e);
    lastFail = { at: Date.now(), reason };
    console.warn("[new-customers] live build failed:", reason);
    return unavailable(reason);
  }
}
