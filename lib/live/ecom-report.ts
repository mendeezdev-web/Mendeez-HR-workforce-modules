import { shopifyGraph, shopifyQl } from "@/lib/api/shopify";

const FRESH_MS = 60_000;
// Page through every order in the window. These limits are only a runaway guard (50,000 and 48,000 orders);
// if one is reached the report says its figures are short instead of showing a partial total as the whole.
const MAX_ORDER_PAGES = 250;
const MAX_LINE_PAGES = 600;

export type EcomDay = { day: string; orders: number; revenue: number; aov: number };
export type EcomReport = {
  generated: string;
  today: EcomDay;
  yesterday: EcomDay;
  last7: EcomDay;
  last30: EcomDay;
  mtd: EcomDay;
  codOrders: number;
  prepaidOrders: number;
  codShare: number;
  cities: { city: string; orders: number; revenue: number }[];
  products: { title: string; units: number; revenue: number }[];
  catalog: { active: number; published: number; unpublished: number } | null;
  customersNote: string | null;
  /** Set when paging stopped before the last order, so the totals are short. */
  pagingNote?: string | null;
  newCustomers: number | null;
  returningCustomers: number | null;
  categories: { category: string; units: number; revenue: number }[];
  quality: { gross: number; discounts: number; returns: number; net: number; returnsPct: number } | null;
  funnel: { sessions: number; carts: number; checkout: number; completed: number; cartPct: number; checkoutPct: number; completedPct: number } | null;
  channels: { channel: string; orders: number; total: number; net: number }[];
  analyticsNote: string | null;
  recent: EcomDay[];
  codRevenue: number;
  prepaidRevenue: number;
  cancelled: number;
  units: number;
  editOrders: number;
  editRevenue: number;
  site: { label: string; status: number; ms: number; ok: boolean }[];
};

type OrderNode = {
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  totalPriceSet: { shopMoney: { amount: string } };
  paymentGatewayNames: string[];
  shippingAddress?: { city: string | null } | null;
  customer?: { numberOfOrders: number | null } | null;
};

type LinePage = {
  orders: {
    pageInfo: { hasNextPage: boolean; endCursor: string };
    nodes: {
      cancelledAt: string | null;
      sourceName: string | null;
      lineItems: { nodes: { quantity: number; title: string; discountedTotalSet: { shopMoney: { amount: string } }; product: { productType: string | null } | null; customAttributes: { key: string; value: string }[] }[] };
    }[];
  };
};

let cache: { at: number; data: EcomReport } | null = null;

function pktDay(iso: string) {
  const d = new Date(iso);
  d.setUTCHours(d.getUTCHours() + 5);
  return d.toISOString().slice(0, 10);
}

function pktStamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

function shiftDay(days: number) {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function isCod(gates: string[]) {
  return (gates || []).some((g) => /cash on delivery|\bcod\b/i.test(g));
}

function skip(order: { cancelledAt: string | null; sourceName: string | null }) {
  if (order.cancelledAt) return true;
  return (order.sourceName || "") === "shopify_draft_order";
}

async function siteChecks() {
  const pages: [string, string][] = [
    ["Home", "https://mendeez.com/"],
    ["Sale", "https://mendeez.com/collections/sale"],
    ["Cart", "https://mendeez.com/cart"],
  ];
  const out: { label: string; status: number; ms: number; ok: boolean }[] = [];
  for (const [label, url] of pages) {
    const started = Date.now();
    try {
      const res = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(12000) });
      out.push({ label, status: res.status, ms: Date.now() - started, ok: res.ok });
    } catch {
      out.push({ label, status: 0, ms: Date.now() - started, ok: false });
    }
  }
  return out;
}

function roll(days: Map<string, { orders: number; revenue: number }>, from: string, to: string): EcomDay {
  let orders = 0;
  let revenue = 0;
  for (const [day, row] of days) {
    if (day >= from && day <= to) {
      orders += row.orders;
      revenue += row.revenue;
    }
  }
  return { day: from === to ? from : `${from} to ${to}`, orders, revenue: Math.round(revenue), aov: orders ? Math.round(revenue / orders) : 0 };
}

export async function getEcomReport(): Promise<EcomReport> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const since = new Date(Date.now() - 32 * 86400000).toISOString();
  const query = `test:false status:any created_at:>=${since}`;
  const days = new Map<string, { orders: number; revenue: number }>();
  const cities = new Map<string, { orders: number; revenue: number }>();
  let codOrders = 0;
  let prepaidOrders = 0;
  let codRevenue = 0;
  let prepaidRevenue = 0;
  let cancelled = 0;
  let newCustomers = 0;
  let returningCustomers = 0;
  let sawCustomers = false;
  let customersNote: string | null = null;
  let cursor: string | null = null;
  let includeCustomer = true;

  const withCustomer = `customer { numberOfOrders } shippingAddress { city }`;
  const baseFields = `createdAt cancelledAt sourceName totalPriceSet { shopMoney { amount } } paymentGatewayNames`;

  let ordersCut = false;
  for (let page = 0; ; page++) {
    if (page >= MAX_ORDER_PAGES) {
      ordersCut = true;
      break;
    }
    const fields = includeCustomer ? `${baseFields} ${withCustomer}` : baseFields;
    let data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: OrderNode[] } };
    try {
      data = await shopifyGraph(
        `query($cur:String){ orders(first:200, after:$cur, sortKey:CREATED_AT, query:${JSON.stringify(query)}){ pageInfo{ hasNextPage endCursor } nodes{ ${fields} } } }`,
        { cur: cursor },
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (includeCustomer && /protected|customer|access denied|not approved/i.test(msg)) {
        includeCustomer = false;
        customersNote = "City and new-customer counts need protected customer access on the Shopify app.";
        data = await shopifyGraph(
          `query($cur:String){ orders(first:200, after:$cur, sortKey:CREATED_AT, query:${JSON.stringify(query)}){ pageInfo{ hasNextPage endCursor } nodes{ ${baseFields} } } }`,
          { cur: cursor },
        );
      } else throw e;
    }
    for (const order of data.orders.nodes) {
      if (order.cancelledAt) cancelled += 1;
      if (skip(order)) continue;
      const day = pktDay(order.createdAt);
      const revenue = Number(order.totalPriceSet?.shopMoney?.amount) || 0;
      const row = days.get(day) || { orders: 0, revenue: 0 };
      row.orders += 1;
      row.revenue += revenue;
      days.set(day, row);
      const from30 = shiftDay(29);
      if (day >= from30) {
        if (isCod(order.paymentGatewayNames)) {
          codOrders += 1;
          codRevenue += revenue;
        } else {
          prepaidOrders += 1;
          prepaidRevenue += revenue;
        }
        const city = (order.shippingAddress?.city || "").trim();
        if (city) {
          const key = city.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
          const c = cities.get(key) || { orders: 0, revenue: 0 };
          c.orders += 1;
          c.revenue += revenue;
          cities.set(key, c);
        }
        if (order.customer) {
          sawCustomers = true;
          if ((order.customer.numberOfOrders || 0) <= 1) newCustomers += 1;
          else returningCustomers += 1;
        }
      }
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
  }

  const products = new Map<string, { units: number; revenue: number }>();
  const categories = new Map<string, { units: number; revenue: number }>();
  let units = 0;
  let editOrders = 0;
  let editRevenue = 0;
  cursor = null;
  let linesCut = false;
  for (let page = 0; ; page++) {
    if (page >= MAX_LINE_PAGES) {
      linesCut = true;
      break;
    }
    const data: LinePage = await shopifyGraph<LinePage>(
      `query($cur:String){ orders(first:80, after:$cur, sortKey:CREATED_AT, query:${JSON.stringify(query)}){ pageInfo{ hasNextPage endCursor } nodes{ cancelledAt sourceName lineItems(first:40){ nodes{ quantity title discountedTotalSet{ shopMoney{ amount } } product{ productType } customAttributes{ key value } } } } } }`,
      { cur: cursor },
    );
    for (const order of data.orders.nodes) {
      if (skip(order)) continue;
      let editOrder = false;
      for (const line of order.lineItems.nodes) {
        const title = (line.title || "").replace(/ - .*$/, "").trim() || line.title || "Item";
        const qty = Number(line.quantity) || 0;
        const revenue = Number(line.discountedTotalSet?.shopMoney?.amount) || 0;
        units += qty;
        const row = products.get(title) || { units: 0, revenue: 0 };
        row.units += qty;
        row.revenue += revenue;
        products.set(title, row);
        const category = (line.product?.productType || "").trim() || "Uncategorised";
        const cat = categories.get(category) || { units: 0, revenue: 0 };
        cat.units += qty;
        cat.revenue += revenue;
        categories.set(category, cat);
        if ((line.customAttributes || []).some((a) => a.key === "_LookId")) {
          editOrder = true;
          editRevenue += revenue;
        }
      }
      if (editOrder) editOrders += 1;
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
  }

  let catalog: EcomReport["catalog"] = null;
  try {
    const counts = await shopifyGraph<{ a: { count: number }; p: { count: number } }>(
      `{ a: productsCount(query:"status:active"){ count } p: productsCount(query:"status:active published_status:published"){ count } }`,
    );
    catalog = { active: counts.a.count, published: counts.p.count, unpublished: counts.a.count - counts.p.count };
  } catch {
    catalog = null;
  }

  const qualityRows = await shopifyQl(
    "FROM sales SHOW gross_sales, discounts, sales_reversals, net_sales SINCE -30d UNTIL today",
  );
  const qualityRow = qualityRows?.[0];
  const gross = Number(qualityRow?.gross_sales) || 0;
  const returns = Number(qualityRow?.sales_reversals) || 0;
  const quality = qualityRow
    ? {
        gross: Math.round(gross),
        discounts: Math.round(Number(qualityRow.discounts) || 0),
        returns: Math.round(returns),
        net: Math.round(Number(qualityRow.net_sales) || 0),
        returnsPct: gross ? Math.round((1000 * Math.abs(returns)) / gross) / 10 : 0,
      }
    : null;

  const stageRows = await shopifyQl(
    "FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout SINCE -30d UNTIL today",
  );
  const stage = stageRows?.[0];
  const sessions = Number(stage?.sessions) || 0;
  const pct = (n: number) => (sessions ? Math.round((1000 * n) / sessions) / 10 : 0);
  const carts = Number(stage?.sessions_with_cart_additions) || 0;
  const checkout = Number(stage?.sessions_that_reached_checkout) || 0;
  const completed = Number(stage?.sessions_that_completed_checkout) || 0;
  const funnel = stage
    ? { sessions, carts, checkout, completed, cartPct: pct(carts), checkoutPct: pct(checkout), completedPct: pct(completed) }
    : null;

  const channelRows = (await shopifyQl(
    "FROM sales SHOW orders, total_sales, net_sales GROUP BY referring_channel ORDER BY total_sales DESC SINCE -30d UNTIL today",
  )) || [];
  const channels = channelRows
    .map((row) => ({
      channel: row.referring_channel || "Unknown",
      orders: Number(row.orders) || 0,
      total: Math.round(Number(row.total_sales) || 0),
      net: Math.round(Number(row.net_sales) || 0),
    }))
    .filter((row) => row.total > 0)
    .slice(0, 8);

  const today = pktDay(new Date().toISOString());
  const pay = codOrders + prepaidOrders;
  const data: EcomReport = {
    generated: pktStamp(),
    today: roll(days, today, today),
    yesterday: roll(days, shiftDay(1), shiftDay(1)),
    last7: roll(days, shiftDay(6), today),
    last30: roll(days, shiftDay(29), today),
    mtd: roll(days, today.slice(0, 7) + "-01", today),
    codOrders,
    prepaidOrders,
    codShare: pay ? Math.round((1000 * codOrders) / pay) / 10 : 0,
    cities: [...cities.entries()]
      .map(([city, v]) => ({ city, orders: v.orders, revenue: Math.round(v.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8),
    products: [...products.entries()]
      .map(([title, v]) => ({ title, units: v.units, revenue: Math.round(v.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 15),
    categories: [...categories.entries()]
      .map(([category, v]) => ({ category, units: v.units, revenue: Math.round(v.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 12),
    quality,
    funnel,
    channels,
    analyticsNote: quality || funnel ? null : "Returns, the funnel, and channel sales need the Shopify reports permission. The order totals above do not.",
    recent: [...days.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, 14)
      .map(([day, row]) => ({ day, orders: row.orders, revenue: Math.round(row.revenue), aov: row.orders ? Math.round(row.revenue / row.orders) : 0 })),
    codRevenue: Math.round(codRevenue),
    prepaidRevenue: Math.round(prepaidRevenue),
    cancelled,
    units,
    editOrders,
    editRevenue: Math.round(editRevenue),
    site: await siteChecks(),
    catalog,
    customersNote,
    pagingNote:
      ordersCut || linesCut
        ? `Shopify had more orders than this report reads in one go, so ${ordersCut ? "the order totals" : ""}${ordersCut && linesCut ? " and " : ""}${linesCut ? "the product and category figures" : ""} are short. Do not use them as the full month.`
        : null,
    newCustomers: sawCustomers ? newCustomers : null,
    returningCustomers: sawCustomers ? returningCustomers : null,
  };
  cache = { at: Date.now(), data };
  return data;
}
