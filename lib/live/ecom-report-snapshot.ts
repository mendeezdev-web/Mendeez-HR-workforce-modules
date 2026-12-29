import { BASELINE, CATALOG_NOTE, CUSTOMERS_NOTE, DAY_MS, ECOM_REPORT_SNAPSHOT_BUDGET_MS, EDIT_NOTE, FAIL_TTL_MS, FRESH_MS_5_MIN, FUNNEL_NOTE, LIVE_TTL_MS, NO_PII_NOTE, NO_SESSIONS_NOTE, PARALLEL, PKT_MS, QB, QL_VERSION, RECON_NOTE, SALES_NOTE, SERVE_STALE, STAGES_NOTE, TODAY_PATTERN_WEEKS } from "@/lib/constants";
import type { EcomDaily, EcomDailyRow, OnlineHours, EcomFunnel, EcomPeriod, EcomReportSnapshotAgg, EcomReportSnapshotConn, EcomReportSnapshotRow, EcomReportSnapshotTotals, EcomSnapshot, FunnelStage, OrderA, OrderB, OrdersA, SalesQuality } from "@/lib/types";
import { gtechRows } from "@/lib/api/gtech";
import { shopifyGraph } from "@/lib/api/shopify";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";

// E-com report data, built live.
// Live: Shopify Admin API (120d orders, 30d line items, catalog counts, ShopifyQL sales, sessions and channels) and a
// GTech tbl_oe_orders query for the reconciliation. The queries mirror finance-dashboard/tools/ecom_report_pull.mjs.
// Differences from that builder: reconciliation queries GTech directly (not ecom_summary.json), and nothing is written to disk.
// Read-only: queries only. Kept 15 minutes and saved for other servers (2-minute pause after a failed pull).
// No snapshot fallback. A failed order pass (pass A) makes the whole report null. Any other section that cannot be read
// live is null, and the reason is set with markFallback() so the page shows it as not available.

const round = (n: number) => Math.round(n);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pktDate = (ms: number) => new Date(ms + PKT_MS).toISOString().slice(0, 10);
const pktDayOf = (iso: string) => pktDate(Date.parse(iso));
const pktShift = (days: number) => pktDate(Date.now() - days * DAY_MS);
const pktStamp = () => new Date(Date.now() + PKT_MS).toISOString().slice(0, 16).replace("T", " ");
const isCod = (gates: string[]) => (gates || []).some((g) => /cash on delivery|\bcod\b/i.test(g));
const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const shopDomain = () => (process.env.SHOPIFY_STORE_DOMAIN || "mendeez.myshopify.com").replace(/^https?:\/\//, "").replace(/\/$/, "");

// ---- Shopify: orders (paged) ----------------------------------------------------------------------------------

const orderFieldsA = (pii: boolean) =>
  `createdAt cancelledAt sourceName totalPriceSet{shopMoney{amount}} totalDiscountsSet{shopMoney{amount}} paymentGatewayNames${pii ? " customer{id numberOfOrders} shippingAddress{city}" : ""}`;
const QA = (pii: boolean) =>
  `query($cur:String,$q:String){ orders(first:250, after:$cur, sortKey:CREATED_AT, query:$q){ pageInfo{hasNextPage endCursor} nodes{ ${orderFieldsA(pii)} } } }`;

async function probePii(): Promise<boolean> {
  try {
    await shopifyGraph(`{ orders(first:1, query:"test:false"){ nodes{ customer{ id numberOfOrders } shippingAddress{ city } } } }`);
    return true;
  } catch {
    return false;
  }
}

// Walks every page of an orders search. Stops with an error once the time budget is spent.
async function eachPage<N>(query: string, search: string, deadline: number, onNode: (n: N) => void): Promise<number> {
  let cursor: string | null = null;
  let pages = 0;
  for (;;) {
    if (Date.now() > deadline) throw new Error("time budget reached");
    const data: EcomReportSnapshotConn<N> = await shopifyGraph<EcomReportSnapshotConn<N>>(query, { cur: cursor, q: search });
    pages += 1;
    for (const node of data.orders.nodes) onNode(node);
    const info = data.orders.pageInfo;
    if (!info.hasNextPage || !info.endCursor) return pages;
    cursor = info.endCursor;
  }
}

/**
 * The window from `days` days before today (Pakistan date) to now, cut into up to `parts` back-to-back ranges of whole days,
 * so each range can be paged on its own. Shopify compares created_at by date in the shop's timezone (Asia/Karachi) and
 * treats "created_at:<D" as including day D, so each range ends with "<=" its own last day and the last range is
 * open-ended. Checked against Shopify's ordersCount: the ranges add up to the whole window exactly.
 */
export function orderWindows(days: number, parts: number, now: number = Date.now()): string[] {
  const day = (n: number) => new Date(now + PKT_MS - n * DAY_MS).toISOString().slice(0, 10);
  const step = Math.max(1, Math.ceil(days / parts));
  const out: string[] = [];
  for (let from = days; from >= 0; from -= step) {
    const last = from - step + 1;
    out.push(`test:false created_at:>=${day(from)}${last > 0 ? ` created_at:<=${day(last)}` : ""}`);
    if (last <= 0) break;
  }
  return out;
}

/** Pages several searches, at most PARALLEL at a time. `onNode` only adds up totals, so the order rows arrive in does not matter. */
async function eachPageParallel<N>(query: string, searches: string[], deadline: number, onNode: (n: N) => void): Promise<number> {
  let pages = 0;
  let next = 0;
  const worker = async () => {
    while (next < searches.length) {
      const search = searches[next++];
      // Await first, then add: 'pages += await …' would read pages before the await and lose other workers' counts.
      const n = await eachPage<N>(query, search, deadline, onNode);
      pages += n;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, searches.length) }, worker));
  return pages;
}

// Pass A: 120 days of orders, no line items. Daily totals, periods, payments, cities and customers.
export async function passA(deadline: number, pii: boolean, today: string) {
  const daily = new Map<string, EcomReportSnapshotAgg>();
  const cities = new Map<string, { orders: number; revenue: number }>();
  const customers = new Map<string, { orders30: number; lifetime: number }>();
  const c30 = pktShift(29);
  const pay = { codN: 0, codRev: 0, preN: 0, preRev: 0 };
  // Orders by where they were placed (Shopify sourceName), per day, for the last 30 days: the Pulse channel mix.
  const bySource = new Map<string, { d: string; source: string; orders: number; revenue: number }>();
  let cancelled = 0;
  let total = 0;
  const pages = await eachPageParallel<OrderA>(QA(pii), orderWindows(120, 8), deadline, (o) => {
    if (o.cancelledAt) {
      cancelled += 1;
      return;
    }
    const day = pktDayOf(o.createdAt);
    const rev = Number(o.totalPriceSet?.shopMoney?.amount) || 0;
    const disc = Number(o.totalDiscountsSet?.shopMoney?.amount) || 0;
    const row = daily.get(day) ?? { orders: 0, revenue: 0, discount: 0 };
    row.orders += 1;
    row.revenue += rev;
    row.discount += disc;
    daily.set(day, row);
    total += 1;
    if (day < c30) return;
    const source = (o.sourceName || "").trim() || "(none)";
    const sk = `${day}|${source}`;
    const sr = bySource.get(sk) ?? { d: day, source, orders: 0, revenue: 0 };
    sr.orders += 1;
    sr.revenue += rev;
    bySource.set(sk, sr);
    if (isCod(o.paymentGatewayNames)) {
      pay.codN += 1;
      pay.codRev += rev;
    } else {
      pay.preN += 1;
      pay.preRev += rev;
    }
    if (!pii) return;
    const raw = (o.shippingAddress?.city || "").trim();
    const city = raw ? titleCase(raw) : "(unknown)";
    const c = cities.get(city) ?? { orders: 0, revenue: 0 };
    c.orders += 1;
    c.revenue += rev;
    cities.set(city, c);
    if (o.customer?.id) {
      const cu = customers.get(o.customer.id) ?? { orders30: 0, lifetime: Number(o.customer.numberOfOrders) || 0 };
      cu.orders30 += 1;
      customers.set(o.customer.id, cu);
    }
  });

  const windowOf = (from: string, to?: string): EcomPeriod => {
    let o = 0;
    let r = 0;
    let disc = 0;
    for (const [d, v] of daily) {
      if (d >= from && (!to || d <= to)) {
        o += v.orders;
        r += v.revenue;
        disc += v.discount;
      }
    }
    return { orders: o, revenue: round(r), discount: round(disc), aov: o ? round(r / o) : 0 };
  };
  const ym = today.slice(0, 7);
  const lm = new Date(`${today}T00:00:00Z`);
  lm.setUTCDate(0);
  const lmYm = lm.toISOString().slice(0, 7);
  let lmO = 0;
  let lmR = 0;
  for (const [d, v] of daily) {
    if (d.slice(0, 7) === lmYm) {
      lmO += v.orders;
      lmR += v.revenue;
    }
  }
  const dayRow = (d: string) => {
    const v = daily.get(d);
    return v ? { date: d, orders: v.orders, revenue: round(v.revenue), aov: round(v.revenue / v.orders) } : { date: d, orders: 0, revenue: 0, aov: 0 };
  };

  let customers30: NonNullable<EcomSnapshot["customers_30d"]>;
  let cityRows: EcomSnapshot["cities_30d"] = [];
  if (pii) {
    const list = [...customers.values()];
    const active = list.length;
    const neu = list.filter((c) => c.lifetime <= 1).length;
    customers30 = {
      active,
      new: neu,
      returning: active - neu,
      new_pct: active ? round((1000 * neu) / active) / 10 : 0,
      repeat_pct: active ? round((1000 * (active - neu)) / active) / 10 : 0,
      note: CUSTOMERS_NOTE,
    };
    cityRows = [...cities.entries()]
      .map(([city, v]) => ({ city, orders: v.orders, revenue: round(v.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 12);
  } else {
    customers30 = { note: NO_PII_NOTE };
  }

  const yesterday = pktShift(1);
  return {
    today: { ...dayRow(today), partial: true },
    yesterday: dayRow(yesterday),
    periods: {
      last_7d: windowOf(pktShift(6)),
      last_30d: windowOf(pktShift(29)),
      last_90d: windowOf(pktShift(89)),
      mtd: windowOf(`${ym}-01`),
      last_month: { orders: lmO, revenue: round(lmR), aov: lmO ? round(lmR / lmO) : 0, month: lmYm },
    } as Record<string, EcomPeriod>,
    daily: [...daily.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([d, v]) => ({ d, orders: v.orders, revenue: round(v.revenue), aov: round(v.revenue / v.orders) })),
    payments: {
      cod_orders: pay.codN,
      cod_revenue: round(pay.codRev),
      prepaid_orders: pay.preN,
      prepaid_revenue: round(pay.preRev),
      cod_share_pct: pay.codN + pay.preN ? round((1000 * pay.codN) / (pay.codN + pay.preN)) / 10 : 0,
    },
    cities: cityRows,
    customers: customers30,
    sources: [...bySource.values()].map((r) => ({ ...r, revenue: round(r.revenue) })).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : b.revenue - a.revenue)),
    cancelled,
    total,
    pages,
  };
}

function addTo(m: Map<string, EcomReportSnapshotTotals>, key: string, qty: number, revenue: number) {
  const v = m.get(key) ?? { units: 0, revenue: 0 };
  v.units += qty;
  v.revenue += revenue;
  m.set(key, v);
}

// Pass B: 30 days with line items. Products, categories and The Edit (the bundle tagged _LookId).
async function passB(deadline: number, today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const prod = new Map<string, EcomReportSnapshotTotals>();
  const cat = new Map<string, EcomReportSnapshotTotals>();
  const catMtd = new Map<string, EcomReportSnapshotTotals>();
  const byLook = new Map<string, EcomReportSnapshotTotals>();
  let units = 0;
  let editOrders = 0;
  let editUnits = 0;
  let editRev = 0;
  const pages = await eachPageParallel<OrderB>(QB, orderWindows(30, 8), deadline, (o) => {
    if (o.cancelledAt) return;
    let isEdit = false;
    for (const li of o.lineItems?.nodes ?? []) {
      const qty = Number(li.quantity) || 0;
      const rev = Number(li.discountedTotalSet?.shopMoney?.amount) || 0;
      units += qty;
      const title = (li.title || "").replace(/ - .*$/, "").trim() || li.title || "(item)";
      addTo(prod, title, qty, rev);
      const pt = (li.product?.productType || "(none)").trim() || "(none)";
      addTo(cat, pt, qty, rev);
      if ((o.createdAt || "").slice(0, 10) >= monthStart) addTo(catMtd, pt, qty, rev);
      const attrs = li.customAttributes || [];
      const look = attrs.find((a) => a.key === "_LookId");
      if (look) {
        isEdit = true;
        editUnits += qty;
        editRev += rev;
        addTo(byLook, attrs.find((a) => a.key === "_Look")?.value || look.value, qty, rev);
      }
    }
    if (isEdit) editOrders += 1;
  });

  const sorted = (m: Map<string, EcomReportSnapshotTotals>) =>
    [...m.entries()].map(([k, v]) => ({ k, units: v.units, revenue: round(v.revenue) })).sort((a, b) => b.revenue - a.revenue);
  return {
    units,
    topProducts: sorted(prod)
      .slice(0, 25)
      .map((r) => ({ title: r.k, units: r.units, revenue: r.revenue })),
    byCategoryMtd: sorted(catMtd).map((r) => ({ category: r.k, units: r.units, revenue: r.revenue })),
    byCategory30: sorted(cat)
      .slice(0, 15)
      .map((r) => ({ category: r.k, units: r.units, revenue: r.revenue })),
    theEdit: {
      orders: editOrders,
      units: editUnits,
      revenue: round(editRev),
      by_look: sorted(byLook).map((r) => ({ look: r.k, units: r.units, revenue: r.revenue })),
      note: EDIT_NOTE,
    },
    pages,
  };
}

async function catalogCounts() {
  const c = await shopifyGraph<{ a: { count: number }; p: { count: number } }>(
    `{ a: productsCount(query:"status:active"){ count } p: productsCount(query:"status:active published_status:published"){ count } }`,
  );
  return { active: c.a.count, published: c.p.count, unpublished: c.a.count - c.p.count, note: CATALOG_NOTE };
}

// ---- Shopify: ShopifyQL (sales and sessions reports) -----------------------------------------------------------

async function ql(q: string): Promise<EcomReportSnapshotRow[] | null> {
  const token = process.env.SHOPIFY_API_KEY?.trim();
  if (!token) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`https://${shopDomain()}/admin/api/${QL_VERSION}/graphql.json`, {
        method: "POST",
        headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
        body: JSON.stringify({ query: `{ shopifyqlQuery(query: ${JSON.stringify(q)}){ parseErrors tableData { columns { name } rows } } }` }),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
      const body = (await res.json()) as {
        errors?: { message?: string }[];
        data?: { shopifyqlQuery?: { parseErrors?: unknown[]; tableData?: { rows?: EcomReportSnapshotRow[] } } | null };
      };
      if ((body.errors || []).some((e) => /throttl/i.test(e.message || ""))) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok || body.errors?.length) return null;
      const r = body.data?.shopifyqlQuery;
      if (!r || (r.parseErrors && r.parseErrors.length) || !r.tableData?.rows) return null;
      return r.tableData.rows;
    } catch {
      await sleep(800);
    }
  }
  return null;
}

async function qlAll(today: string) {
  const ym0 = `${today.slice(0, 7)}-01`;
  const sales = (since: string) =>
    `FROM sales SHOW orders, gross_sales, discounts, sales_reversals, net_sales, total_sales, average_order_value SINCE ${since} UNTIL today`;
  const stages = (since: string) =>
    `FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout SINCE ${since} UNTIL today`;
  const channels = (since: string) => `FROM sales SHOW orders, total_sales, net_sales GROUP BY referring_channel ORDER BY total_sales DESC SINCE ${since} UNTIL today`;
  const [s7, s30, s90, sm, g7, g30, g90, gm, sessDay, bySrc, landing, ch30, chm] = await Promise.all([
    ql(sales("-7d")),
    ql(sales("-30d")),
    ql(sales("-90d")),
    ql(sales(ym0)),
    ql(stages("-7d")),
    ql(stages("-30d")),
    ql(stages("-90d")),
    ql(stages(ym0)),
    ql(`FROM sessions SHOW sessions GROUP BY day SINCE -120d UNTIL today ORDER BY day`),
    ql(`FROM sessions SHOW sessions GROUP BY referrer_source SINCE -30d UNTIL today ORDER BY sessions DESC`),
    ql(`FROM sessions SHOW sessions GROUP BY landing_page_path SINCE -30d UNTIL today ORDER BY sessions DESC LIMIT 12`),
    ql(channels("-30d")),
    ql(channels(ym0)),
  ]);
  return {
    sales: { last_7d: s7, last_30d: s30, last_90d: s90, mtd: sm },
    stages: { last_7d: g7, last_30d: g30, last_90d: g90, mtd: gm },
    sessDay,
    bySrc,
    landing,
    ch30,
    chm,
  };
}

function salesOf(rows: EcomReportSnapshotRow[] | null): SalesQuality | null {
  const r = rows?.[0];
  if (!r) return null;
  const gross = Number(r.gross_sales) || 0;
  const ret = Number(r.sales_reversals) || 0;
  return {
    orders: Number(r.orders) || 0,
    gross: round(gross),
    discounts: round(Number(r.discounts) || 0),
    returns: round(ret),
    net: round(Number(r.net_sales) || 0),
    total: round(Number(r.total_sales) || 0),
    aov: round(Number(r.average_order_value) || 0),
    returns_pct_of_gross: gross ? round((1000 * Math.abs(ret)) / gross) / 10 : 0,
  };
}

function stageOf(rows: EcomReportSnapshotRow[] | null): FunnelStage | undefined {
  const r = rows?.[0];
  if (!r) return undefined;
  const s = Number(r.sessions) || 0;
  const cart = Number(r.sessions_with_cart_additions) || 0;
  const chk = Number(r.sessions_that_reached_checkout) || 0;
  const done = Number(r.sessions_that_completed_checkout) || 0;
  const p = (n: number) => (s ? round((1000 * n) / s) / 10 : 0);
  return { sessions: s, carts: cart, reached_checkout: chk, completed: done, cart_pct: p(cart), checkout_pct: p(chk), completed_pct: p(done) };
}

function channelsOf(rows: EcomReportSnapshotRow[] | null) {
  return (rows ?? [])
    .map((r) => ({
      channel: r.referring_channel || "(none)",
      orders: Number(r.orders) || 0,
      total: round(Number(r.total_sales) || 0),
      net: round(Number(r.net_sales) || 0),
    }))
    .filter((x) => x.total > 0);
}

// ---- GTech: reconciliation ---------------------------------------------------------------------------------------

async function gtechRevenue30d(): Promise<number> {
  const rows = await gtechRows(
    `SELECT CAST(SUM(ISNULL(ItemNetSale,0)) AS float) AS revenue FROM tbl_oe_orders WHERE BookingDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND BookingDate < CAST(GETDATE() AS DATE)`,
    60_000,
  );
  if (!rows.length) throw new Error("no GTech revenue row");
  return Number(rows[0].revenue) || 0;
}

let aCache: OrdersA | null = null;
let aFailedAt = 0;
let aInflight: Promise<OrdersA> | null = null;

async function ordersA(): Promise<OrdersA> {
  const today = pktDate(Date.now());
  if (aCache && aCache.today === today && Date.now() - aCache.at < LIVE_TTL_MS) return aCache;
  if (Date.now() - aFailedAt < FAIL_TTL_MS) throw new Error("the Shopify order pull failed a moment ago");
  if (!aInflight) {
    aInflight = (async () => {
      try {
        const pii = await probePii();
        const data = await passA(Date.now() + ECOM_REPORT_SNAPSHOT_BUDGET_MS, pii, today);
        aCache = { at: Date.now(), today, generated: pktStamp(), pii, data };
        return aCache;
      } catch (e) {
        aFailedAt = Date.now();
        throw e;
      }
    })().finally(() => {
      aInflight = null;
    });
  }
  return aInflight;
}

/** Daily placed orders (120 days) and order sources (30 days) from Shopify, without the rest of the report. Null when the pull fails. */
export async function getEcomDaily(): Promise<EcomDaily | null> {
  try {
    const a = await ordersA();
    return { generated: a.generated, daily: a.data.daily.map((r) => ({ d: r.d, orders: r.orders, revenue: r.revenue })), source_daily_30d: a.data.sources };
  } catch (e) {
    console.warn("[ecom-daily] order pull failed:", e instanceof Error ? e.message.slice(0, 160) : "error");
    return null;
  }
}

/**
 * Placed orders by the hour they were placed, for today and the same weekday of the eight weeks before it: the same order
 * pages and the same rule (cancelled orders left out) as the daily totals above, for nine days instead of 120, so it can be
 * read every few minutes. Throws when Shopify cannot be read.
 */
export async function getOnlineHours(): Promise<OnlineHours> {
  const today = pktToday();
  return cached(
    `online-hours:${today}`,
    FRESH_MS_5_MIN / 1000,
    async () => {
      const dates = Array.from({ length: TODAY_PATTERN_WEEKS + 1 }, (_, week) => addDays(today, -7 * week));
      const days: OnlineHours["days"] = Object.fromEntries(dates.map((d) => [d, { orders: 0, hours: Array<number>(24).fill(0) }]));
      const searches = dates.map((d) => `test:false created_at:>=${d} created_at:<=${d}`);
      await eachPageParallel<OrderA>(QA(false), searches, Date.now() + ECOM_REPORT_SNAPSHOT_BUDGET_MS, (o) => {
        const day = days[pktDayOf(o.createdAt)];
        if (o.cancelledAt || !day) return;
        day.orders += 1;
        day.hours[new Date(Date.parse(o.createdAt) + PKT_MS).getUTCHours()] += Number(o.totalPriceSet?.shopMoney?.amount) || 0;
      });
      return { generated: pktStamp(), days };
    },
    SERVE_STALE,
  );
}

// Builds the full shape. Pass A failing throws, so the whole report is null. Every other source is null by section.
async function buildLive(): Promise<EcomSnapshot> {
  const today = pktDate(Date.now());
  const { pii, data: A } = await ordersA();
  const [B, catalog, Q, gRevenue] = await Promise.all([
    passB(Date.now() + ECOM_REPORT_SNAPSHOT_BUDGET_MS, today).catch(() => null),
    catalogCounts().catch(() => null),
    qlAll(today),
    gtechRevenue30d().catch(() => null),
  ]);

  const missing: string[] = [];
  const need = (label: string) => {
    if (!missing.includes(label)) missing.push(label);
  };

  // Sales quality (ShopifyQL)
  const sales: EcomSnapshot["sales_quality"] = {
    last_7d: salesOf(Q.sales.last_7d),
    last_30d: salesOf(Q.sales.last_30d),
    last_90d: salesOf(Q.sales.last_90d),
    mtd: salesOf(Q.sales.mtd),
    note: SALES_NOTE,
  };
  if ([sales.last_7d, sales.last_30d, sales.last_90d, sales.mtd].includes(null)) need("sales quality");

  // Sessions, daily conversion and funnel (ShopifyQL). No session rows means no sessions, conversion or funnel.
  const sessOk = Q.sessDay !== null && Q.sessDay.length > 0;
  if (!sessOk) need("sessions and funnel");
  const sByDay = new Map<string, number>();
  for (const r of Q.sessDay ?? []) sByDay.set(r.day, Number(r.sessions) || 0);
  const sessSum = (from: string) => {
    let s = 0;
    for (const [d, v] of sByDay) if (d >= from) s += v;
    return s;
  };
  const s7 = sessSum(pktShift(6));
  const s30 = sessSum(pktShift(29));
  const s90 = sessSum(pktShift(89));
  const conv = (orders: number, sessions: number): number | null => (sessions ? round((1000 * orders) / sessions) / 10 : null);

  const dailyLive: EcomDailyRow[] = A.daily.map((r) => {
    const s = sessOk ? (sByDay.get(r.d) ?? 0) : null;
    return { ...r, sessions: s, conversion_pct: s === null ? null : conv(r.orders, s) };
  });

  const stageRows = {
    last_7d: stageOf(Q.stages.last_7d),
    last_30d: stageOf(Q.stages.last_30d),
    last_90d: stageOf(Q.stages.last_90d),
    mtd: stageOf(Q.stages.mtd),
  };
  const haveStages = Object.values(stageRows).some((v) => v !== undefined);
  if (sessOk && !haveStages) need("funnel stages");

  let funnel: EcomFunnel;
  if (sessOk) {
    const srcTot = (Q.bySrc ?? []).reduce((a, r) => a + (Number(r.sessions) || 0), 0) || 1;
    const bySource = Q.bySrc
      ? Q.bySrc.map((r) => ({ source: r.referrer_source || "(unknown)", sessions: Number(r.sessions) || 0, pct: round((1000 * (Number(r.sessions) || 0)) / srcTot) / 10 }))
      : null;
    if (!Q.bySrc) need("funnel sources");
    const landing = Q.landing
      ? Q.landing.map((r) => ({ path: r.landing_page_path || "(none)", sessions: Number(r.sessions) || 0 }))
      : null;
    if (!Q.landing) need("funnel landing pages");
    funnel = {
      available: true,
      sessions_7d: s7,
      sessions_30d: s30,
      sessions_90d: s90,
      conversion_7d_pct: conv(A.periods.last_7d.orders, s7),
      conversion_30d_pct: conv(A.periods.last_30d.orders, s30),
      conversion_90d_pct: conv(A.periods.last_90d.orders, s90),
      daily: dailyLive.map((x) => ({ d: x.d, sessions: x.sessions ?? 0, conversion_pct: x.conversion_pct })),
      by_source_30d: bySource,
      top_landing_30d: landing,
      stages: haveStages
        ? { last_7d: stageRows.last_7d, last_30d: stageRows.last_30d, last_90d: stageRows.last_90d, mtd: stageRows.mtd, note: STAGES_NOTE }
        : { note: STAGES_NOTE },
      note: FUNNEL_NOTE,
    };
  } else {
    funnel = {
      available: false,
      conversion_7d_pct: null,
      conversion_30d_pct: null,
      conversion_90d_pct: null,
      stages: { note: NO_SESSIONS_NOTE },
      note: NO_SESSIONS_NOTE,
    };
  }

  // Revenue by channel (ShopifyQL, order-attributed)
  const ch30 = Q.ch30 ? channelsOf(Q.ch30) : null;
  if (!ch30) need("channels (30d)");
  const chm = Q.chm ? channelsOf(Q.chm) : null;
  if (!chm) need("channels (MTD)");

  // Products, categories, The Edit (line items, pass B)
  if (!B) need("products, categories and The Edit");

  // Catalog and reconciliation
  if (!catalog) need("catalog");
  const shop30 = A.periods.last_30d.revenue;
  let recon: EcomSnapshot["recon_gtech"] = null;
  if (gRevenue !== null) {
    const g = round(gRevenue);
    recon = { shopify_30d: shop30, gtech_30d: g, diff: shop30 - g, diff_pct: g ? round((1000 * (shop30 - g)) / g) / 10 : 0, gtech_as_of: pktStamp(), note: RECON_NOTE };
  } else {
    need("reconciliation (GTech)");
  }

  const refreshed = pktStamp();
  const source =
    "Live Shopify Admin API (orders, product lines, catalog, ShopifyQL sales and sessions) and GTech tbl_oe_orders for the reconciliation, pulled " +
    refreshed +
    " PKT. " +
    (missing.length ? "NOT AVAILABLE LIVE: " + missing.join("; ") + "." : "All sections live.");
  if (missing.length) {
    markFallback("ecom-report", `Some e-com report sections are not available live: ${missing.join(", ")}. They stay blank until the source answers.`);
  } else {
    clearFallback("ecom-report");
  }

  return {
    refreshed_at: refreshed,
    source,
    today_pkt: today,
    baseline: BASELINE,
    periods: A.periods,
    today: A.today,
    yesterday: A.yesterday,
    daily: dailyLive,
    payments_30d: A.payments,
    cities_30d: A.cities,
    source_daily_30d: A.sources,
    customers_30d: A.customers,
    pii_access: pii,
    orders_120d: A.total,
    cancelled_120d: A.cancelled,
    passA_pages: A.pages,
    passB_pages: B ? B.pages : null,
    units_30d: B ? B.units : null,
    top_products_30d: B ? B.topProducts : null,
    by_category_mtd: B ? B.byCategoryMtd : null,
    by_category_30d: B ? B.byCategory30 : null,
    the_edit_30d: B ? B.theEdit : null,
    sales_quality: sales,
    funnel,
    revenue_by_channel_30d: ch30,
    revenue_by_channel_mtd: chm,
    catalog,
    recon_gtech: recon,
  };
}

let failedAt = 0;

// The e-com report data, live from Shopify and GTech. Kept 15 minutes and saved for other servers (lib/services/cache.ts);
// past that the last copy is shown while one rebuild runs behind the page. Null when the order pull fails and there is no
// earlier copy; a failed pull is retried after 2 minutes.
export async function getEcomSnapshot(): Promise<EcomSnapshot | null> {
  if (Date.now() - failedAt < FAIL_TTL_MS) return null;
  try {
    const data = await cached("ecom-report:snapshot", LIVE_TTL_MS / 1000, buildLive, SERVE_STALE);
    // a copy built on another server set its banner there: set it again here from the copy itself
    const missing = /NOT AVAILABLE LIVE: (.*)\.$/.exec(data.source || "");
    if (missing) markFallback("ecom-report", `Some e-com report sections are not available live: ${missing[1].split("; ").join(", ")}. They stay blank until the source answers.`);
    else clearFallback("ecom-report");
    return data;
  } catch (e) {
    console.warn("[ecom-report] live pull failed:", e instanceof Error ? e.message.slice(0, 160) : "error");
    markFallback("ecom-report", "The live Shopify order pull failed, so the e-com report is not available right now.");
    failedAt = Date.now();
    return null;
  }
}
