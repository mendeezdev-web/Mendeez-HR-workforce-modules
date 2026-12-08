import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { getStockLookup, type StockLookup } from "@/lib/live/stock-lookup-feed";

// Site Health & Audits. Site health, speed, SEO, omni sync and the e-com extras are live only: they return null when the
// live check fails (no snapshot fallback). Speed and SEO live in their own feeds and are re-exported from here.
export { getSiteSpeed } from "@/lib/live/pagespeed-feed";
export type { SiteSpeed } from "@/lib/live/pagespeed-feed";
export { getSeoGsc } from "@/lib/live/search-console-feed";
export type { SeoGsc } from "@/lib/live/search-console-feed";

export type SiteHealthCheck = {
  label: string;
  path: string;
  status: number;
  ok: boolean;
  ms: number;
  kb: number | null;
  has_brand?: boolean;
  error?: string;
};

export type SiteHealth = {
  refreshed_at: string;
  base: string;
  source: string;
  up: number;
  total: number;
  all_ok: boolean;
  avg_ms: number;
  checks: SiteHealthCheck[];
};

export type OmniSync = {
  refreshed_at: string;
  source: string;
  online_node: string;
  variants_checked: number;
  matched: number;
  unmatched: number;
  match_rate_pct: number;
  aggregation_basis?: { verdict?: string };
  totals: { online: number; network: number; sellable_after_buffer: number; ecom: number; central: number; shops: number; online_vs_sellable_pct: number; online_vs_network_pct: number };
  health: { in_sync: number; real_under_push: number; real_under_push_units: number; real_under_push_pct_of_matched: number; thin_buffered: number; oversell: number; both_zero: number };
  retail_only?: { count: number; hidden_beyond_buffer: number; hidden_units: number };
};

export type TheEdit = {
  orders: number;
  units: number;
  revenue: number;
  by_look: { look: string; units: number; revenue: number }[];
  note: string;
};

export type ReconGtech = { shopify_30d: number; gtech_30d: number; diff: number; diff_pct: number; gtech_as_of?: string; note: string };

// ---- site health: live -----------------------------------------------------------------------------------------------
// Port of finance-dashboard/tools/pull_site_health.mjs. Read-only: plain GET requests to the public storefront, no auth.
// Cached in memory for 5 minutes. A run where no page got any answer means this server could not reach the store at
// all, so null is returned instead of a table of zeros.
const SITE_BASE = "https://mendeez.com";
const SITE_UA = "Mozilla/5.0 (compatible; MendeezHealthBot/1.0; +https://mendeez.com)";
const SITE_TTL_S = 300;

type SiteHealthRun = { reachable: boolean; value: SiteHealth };

async function probe(path: string, label: string): Promise<SiteHealthCheck> {
  const url = SITE_BASE + path + (path.includes("?") ? "&" : "?") + "cb=" + Date.now();
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": SITE_UA },
    });
    const body = await r.text();
    return {
      label,
      path,
      status: r.status,
      ok: r.status >= 200 && r.status < 400,
      ms: Date.now() - t0,
      kb: Math.round(body.length / 1024),
      has_brand: /mendeez/i.test(body),
    };
  } catch (e) {
    return {
      label,
      path,
      status: 0,
      ok: false,
      ms: Date.now() - t0,
      kb: null,
      error: e instanceof Error ? e.message.slice(0, 120) : "request failed",
    };
  }
}

// a real product handle for the product-page check, falling back to a collection page
async function productPath(): Promise<string> {
  try {
    const r = await fetch(`${SITE_BASE}/products.json?limit=1`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": SITE_UA },
    });
    const j = (await r.json()) as { products?: { handle?: string }[] };
    const handle = j.products?.[0]?.handle;
    if (handle) return `/products/${handle}`;
  } catch {
    // no handle: use the collection page
  }
  return "/collections/all";
}

async function buildSiteHealthLive(): Promise<SiteHealthRun> {
  const pdp = await productPath();
  const checks = await Promise.all([
    probe("/", "Home"),
    probe("/collections/mens-underwear", "Collection"),
    probe(pdp, "Product (PDP)"),
    probe("/cart", "Cart"),
    probe("/search?q=shirt", "Search"),
    probe("/pages/store-locator", "Store locator"),
  ]);
  const up = checks.filter((c) => c.ok).length;
  return {
    reachable: checks.some((c) => c.status > 0),
    value: {
      refreshed_at: pktStamp(),
      base: SITE_BASE,
      source: "Live synthetic page checks against mendeez.com (HTTP status, load time, HTML size) across the funnel. Plain GET requests, no auth.",
      up,
      total: checks.length,
      all_ok: up === checks.length,
      avg_ms: Math.round(checks.reduce((a, c) => a + c.ms, 0) / checks.length),
      checks,
    },
  };
}

const SITE_HEALTH_KEY = "site-health";

/** Site health table: live from the storefront (5 minute cache). Null, with a banner reason, when the live check fails. */
export async function getSiteHealth(): Promise<SiteHealth | null> {
  let run: SiteHealthRun | null = null;
  try {
    run = await cached<SiteHealthRun>("site-health:live", SITE_TTL_S, buildSiteHealthLive, SERVE_STALE);
  } catch (e) {
    console.warn("[site-health] live check threw:", e instanceof Error ? e.message.slice(0, 160) : "error");
  }
  if (run?.reachable) {
    clearFallback(SITE_HEALTH_KEY);
    return run.value;
  }
  markFallback(SITE_HEALTH_KEY, "Site health is not live: no check could reach mendeez.com from this server, so the table is not shown.");
  return null;
}

// ---- omni sync: live -------------------------------------------------------------------------------------------------
// Port of finance-dashboard/tools/omni_sync_audit.mjs. Read-only: Shopify queries only (published products and their
// available quantity at the Factory location, the only location that fulfils online orders), joined by barcode to the
// GTech network stock (getStockLookup, the feed the catalog sorter uses). Units only.
// Cached in memory for 15 minutes. A failed build is retried after 2 minutes. A build still running after 40 seconds
// answers null and finishes in the background for the next load.
const OMNI_TTL_S = 900;
const OMNI_RETRY_MS = 2 * 60_000;
const OMNI_WAIT_MS = 40_000;
const OMNI_MAX_PAGES = 400; // 400 pages x 40 products = 16,000 published products
const OMNI_FACTORY_LOCATION = "gid://shopify/Location/527794188";
const OMNI_ECOM = "00100010019";
const OMNI_FACTORY = "00100020001";
const OMNI_BUFFER = 1; // XStak keeps one unit back on each shop

const OMNI_Q = `query($after:String){ products(first:40, after:$after, query:"status:active published_status:published"){ pageInfo{hasNextPage endCursor} nodes{ variants(first:20){ nodes{ sku inventoryItem{ inventoryLevel(locationId:"${OMNI_FACTORY_LOCATION}"){ quantities(names:["available"]){ name quantity } } } } } } } }`;

type OmniVariant = { sku: string | null; inventoryItem: { inventoryLevel: { quantities?: { name: string; quantity: number }[] } | null } | null };
type OmniPage = { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { variants: { nodes: OmniVariant[] } }[] } };
type ShopStock = { total: number; ecom: number; central: number; shops: number; shopMap: Record<string, number> };
type Sellable = ShopStock & { sellable: number };

const padCode = (s: unknown) => {
  const t = String(s == null ? "" : s).trim();
  return /^\d+$/.test(t) ? t.padStart(7, "0") : t;
};
const numKey = (s: unknown) => {
  const t = String(s == null ? "" : s).trim();
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : null;
};
const pctOf = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const pktStamp = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

// barcode -> units per location, from the network stock feed (size level)
function barcodeStock(feed: StockLookup) {
  const bc = new Map<string, ShopStock>();
  for (const v of feed.variants) {
    const sizes = v.sizes || {};
    for (const [loc, ld] of Object.entries(v.loc || {})) {
      for (const [size, q] of Object.entries(ld.sz || {})) {
        const code = sizes[size];
        if (!code) continue;
        const k = padCode(code);
        let o = bc.get(k);
        if (!o) {
          o = { total: 0, ecom: 0, central: 0, shops: 0, shopMap: {} };
          bc.set(k, o);
        }
        const n = Number(q) || 0;
        o.total += n;
        if (loc === OMNI_ECOM) o.ecom += n;
        else if (loc === OMNI_FACTORY) o.central += n;
        else {
          o.shops += n;
          o.shopMap[loc] = (o.shopMap[loc] || 0) + n;
        }
      }
    }
  }
  // sellable = warehouse in full + each shop minus the floor buffer (XStak's behaviour), so buffering is not a gap
  const idx = new Map<string, Sellable>();
  for (const [k, o] of bc) {
    const sellable = o.ecom + o.central + Object.values(o.shopMap).reduce((a, q) => a + Math.max(0, q - OMNI_BUFFER), 0);
    const entry: Sellable = { ...o, sellable };
    idx.set(k, entry);
    const nk = numKey(k);
    if (nk) idx.set("#" + nk, entry);
  }
  return idx;
}

// the same lookup order as the legacy audit: padded code first, then the number without leading zeros
function look(idx: Map<string, Sellable>, sku: string): Sellable | null {
  const hit = idx.get(padCode(sku));
  if (hit) return hit;
  const nk = numKey(sku);
  return nk ? idx.get("#" + nk) ?? null : null;
}

async function buildOmniLive(): Promise<OmniSync> {
  const feed = await getStockLookup();
  const idx = barcodeStock(feed);

  const rows: { sku: string; online: number }[] = [];
  let after: string | null = null;
  let pages = 0;
  do {
    const d: OmniPage = await shopifyGraph<OmniPage>(OMNI_Q, { after });
    pages += 1;
    for (const p of d.products.nodes) {
      for (const v of p.variants.nodes || []) {
        if (!v.sku) continue;
        const q = (v.inventoryItem?.inventoryLevel?.quantities || []).find((x) => x.name === "available");
        rows.push({ sku: v.sku, online: q ? Number(q.quantity) || 0 : 0 });
      }
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after && pages < OMNI_MAX_PAGES);
  const capped = Boolean(after);

  let matched = 0;
  let unmatched = 0;
  let insync = 0;
  let realUnder = 0;
  let realUnderUnits = 0;
  let thinBuffered = 0;
  let bothZero = 0;
  let oversell = 0;
  let sumOnline = 0;
  let sumNet = 0;
  let sumSell = 0;
  let sumEcom = 0;
  let sumCentral = 0;
  let sumShops = 0;
  let retailOnly = 0;
  let retailHidden = 0;
  let retailHiddenUnits = 0;
  let bNet = 0;
  let bWh = 0;
  let bSell = 0;
  let bEcom = 0;
  for (const r of rows) {
    const n = look(idx, r.sku);
    if (!n) {
      unmatched += 1;
      continue;
    }
    matched += 1;
    const wh = n.ecom + n.central;
    sumOnline += r.online;
    sumNet += n.total;
    sumSell += n.sellable;
    sumEcom += n.ecom;
    sumCentral += n.central;
    sumShops += n.shops;
    if (n.total > 0) {
      const d = (x: number) => Math.abs(r.online - x);
      const cand: [string, number][] = [["net", d(n.total)], ["wh", d(wh)], ["sell", d(n.sellable)], ["ecom", d(n.ecom)]];
      const best = cand.sort((x, y) => x[1] - y[1])[0][0];
      if (best === "net") bNet += 1;
      else if (best === "wh") bWh += 1;
      else if (best === "sell") bSell += 1;
      else bEcom += 1;
    }
    if (r.online > n.total) oversell += 1;
    else if (n.sellable <= 0) {
      if (n.total > 0 && r.online <= 0) thinBuffered += 1;
      else if (r.online <= 0) bothZero += 1;
      else insync += 1;
    } else if (r.online >= n.sellable - 1) insync += 1;
    else {
      realUnder += 1;
      realUnderUnits += n.sellable - r.online;
    }
    if (n.shops > 0 && n.ecom <= 0 && n.central <= 0) {
      retailOnly += 1;
      if (n.sellable > 0 && r.online < n.sellable) {
        retailHidden += 1;
        retailHiddenUnits += n.sellable - r.online;
      }
    }
  }

  const verdict =
    bSell >= bNet && bSell >= bWh && bSell >= bEcom
      ? "NETWORK-WIDE minus ~1/shop buffer (pulls shop stock, as designed)"
      : bNet >= bWh && bNet >= bSell
        ? "NETWORK-WIDE (full, no buffer)"
        : bWh > bSell
          ? "WAREHOUSE-ONLY (ecom+central; NOT pulling shop stock)"
          : "ECOM-ONLY";

  return {
    refreshed_at: pktStamp(),
    source:
      `Shopify published-variant online qty (Factory node) vs ERP network stock (GTech stock feed, ${feed.refreshed_at || "time unknown"}) by barcode. ` +
      `Units only. Benchmark = sellable (warehouse full + each shop minus ${OMNI_BUFFER}).` +
      (capped ? ` CAPPED: only the first ${OMNI_MAX_PAGES * 40} published products were checked.` : ""),
    online_node: "Factory (only location with fulfillsOnlineOrders=true)",
    variants_checked: rows.length,
    matched,
    unmatched,
    match_rate_pct: pctOf(matched, rows.length),
    aggregation_basis: { verdict },
    totals: {
      online: sumOnline,
      network: sumNet,
      sellable_after_buffer: sumSell,
      ecom: sumEcom,
      central: sumCentral,
      shops: sumShops,
      online_vs_sellable_pct: pctOf(sumOnline, sumSell),
      online_vs_network_pct: pctOf(sumOnline, sumNet),
    },
    health: {
      in_sync: insync,
      real_under_push: realUnder,
      real_under_push_units: realUnderUnits,
      real_under_push_pct_of_matched: pctOf(realUnder, matched),
      thin_buffered: thinBuffered,
      oversell,
      both_zero: bothZero,
    },
    retail_only: { count: retailOnly, hidden_beyond_buffer: retailHidden, hidden_units: retailHiddenUnits },
  };
}

const OMNI_KEY = "omni-sync";
const OMNI_FAILED_WHY = "the live Shopify and GTech read did not answer";
let omniFailedAt = 0;

/** Omnichannel sync (admin page): live from Shopify and the GTech stock feed. Null, with a banner reason, when not live. */
export async function getOmniSync(): Promise<OmniSync | null> {
  if (!shopifyConfigured()) {
    markFallback(OMNI_KEY, "Omnichannel sync is not live: Shopify is not configured on this server, so the table is not shown.");
    return null;
  }
  if (Date.now() - omniFailedAt < OMNI_RETRY_MS) {
    markFallback(OMNI_KEY, `Omnichannel sync is not live (${OMNI_FAILED_WHY}), so the table is not shown. It is retried shortly.`);
    return null;
  }
  // cached() is single-flight: a build already running is joined, not started a second time
  const job = cached<OmniSync>("site-health:omni-sync", OMNI_TTL_S, buildOmniLive, SERVE_STALE).then(
    (value) => ({ state: "live" as const, value }),
    (e: unknown) => {
      omniFailedAt = Date.now();
      console.warn("[omni-sync] live build failed:", e instanceof Error ? e.message.slice(0, 160) : "error");
      return { state: "failed" as const };
    },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<{ state: "slow" }>((resolve) => {
    timer = setTimeout(() => resolve({ state: "slow" }), OMNI_WAIT_MS);
  });
  const result = await Promise.race([job, slow]);
  clearTimeout(timer);
  if (result.state === "live") {
    clearFallback(OMNI_KEY);
    return result.value;
  }
  // a slow build keeps running in the background and is cached for the next load
  if (result.state === "failed") {
    markFallback(OMNI_KEY, `Omnichannel sync is not live (${OMNI_FAILED_WHY}), so the table is not shown. It is retried shortly.`);
  } else {
    markFallback(OMNI_KEY, "Omnichannel sync is still building from Shopify and GTech, which takes longer than the page waits. It will show on the next load.");
  }
  return null;
}

// ---- App bill ----------------------------------------------------------------------------------------------------------

// App bill: the e-com billing ledger (app_config row billing_ecom). Amounts stay null until someone enters the plan price.
export type AppBillItem = {
  id: number;
  platform: string;
  amount: number | null;
  currency: string;
  billing_cycle: "monthly" | "annual" | "usage" | "one_time" | string;
  status: string;
  notes?: string | null;
};

/**
 * Same read as the e-com report's Spend & budgets: the saved app_config row billing_ecom. Read-only here.
 */
export async function getAppBill(): Promise<AppBillItem[] | null> {
  // 5 minutes, not config's hour: the ledger is hand-edited and a save must not lag. A missing or unreadable
  // ledger throws inside the cache, so it is never stored; the caller still gets null.
  try {
    const items = await cached("catalog:app-bill", TTL.stock, async () => {
      const r = await readAppConfig<{ items?: AppBillItem[] }>("billing_ecom");
      if (!r || !Array.isArray(r.items)) throw new Error("billing ledger not readable");
      return r.items.filter((i) => i.status !== "cancelled");
    });
    clearFallback("app-bill");
    return items;
  } catch {
    markFallback("app-bill", "The app bill is not live: the e-com billing ledger could not be read from the app's store, so the list is not shown.");
    return null;
  }
}

// The Edit, the GTech reconcile and the catalog counts come from the live e-com report pull (cached 15 minutes).
export async function getEcomExtras() {
  const eco = await getEcomSnapshot();
  return {
    theEdit: eco?.the_edit_30d ?? null,
    recon: eco?.recon_gtech ?? null,
    catalog: eco?.catalog ?? null,
  };
}
