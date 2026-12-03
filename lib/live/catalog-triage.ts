import { shopifyGraph } from "@/lib/api/shopify";
import { getStockLookup, type StockLookup } from "@/lib/live/stock-lookup-feed";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

// Catalog sorter triage: which ACTIVE-but-UNPUBLISHED Shopify products have real stock in the network?
// XStak syncs stock only for PUBLISHED products, so Shopify reads 0 for them. Their real stock is in the GTech
// feed, joined here by barcode. Port of finance-dashboard/tools/catalog_publish_triage.mjs.
// READ ONLY: this module only sends Shopify queries, never mutations.

export type Triage = {
  refreshed_at: string;
  note: string;
  unpublished_active: number;
  with_central_stock: number;
  photo_ready_central: number;
  est_central_value_rs: number;
  est_ecom_value_rs: number;
  est_photoready_value_rs: number;
  est_network_value_rs: number;
  match: { variants: number; with_barcode: number; matched: number; match_rate_pct: number };
  by_category: { cat: string; products: number; units_central: number; units_network: number; est_value_central: number }[];
  top: { title: string; handle: string; cat: string; price: number; units_central: number; units_ecom: number; units_network: number; est_value_central: number; has_img: boolean; created: string }[];
};

const CACHE_MS = 15 * 60_000;
const FAIL_BACKOFF_MS = 2 * 60_000; // after a failed live build, wait before trying Shopify again
const PAGE_SIZE = 50;
const VARIANTS_FIRST = 15; // per product in the main query; the rest are fetched per product, never dropped
const MAX_PAGES = 200; // safety valve: 200 x 50 = 10,000 products. If hit, the note says so.
const VARIANT_PAGE = 100; // variants per page when a product has more than VARIANTS_FIRST

// Central = E-COMMERCE warehouse + Factory finished goods + TWH inventory (same three locations as shopify-publish CENTRAL_CODES).
const ECOM = "00100010019";
const FACTORY = "00100020001";
const TWH = "00100010005";

const PRODUCTS_Q = `query($after:String){ products(first:${PAGE_SIZE}, after:$after, query:"status:active published_status:unpublished"){ pageInfo{hasNextPage endCursor} nodes{ id title handle productType createdAt featuredImage{url} priceRangeV2{minVariantPrice{amount}} variants(first:${VARIANTS_FIRST}){ pageInfo{hasNextPage endCursor} nodes{ barcode sku } } } } }`;
const COUNT_Q = `{ productsCount(query:"status:active published_status:unpublished"){ count } }`;
const VARIANTS_Q = `query($id:ID!,$after:String){ product(id:$id){ variants(first:${VARIANT_PAGE}, after:$after){ pageInfo{hasNextPage endCursor} nodes{ barcode sku } } } }`;

type Conn<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };
type VariantNode = { barcode: string | null; sku: string | null };
type ProductNode = {
  id: string;
  title: string;
  handle: string;
  productType: string | null;
  createdAt: string | null;
  featuredImage: { url: string } | null;
  priceRangeV2: { minVariantPrice: { amount: string } | null } | null;
  variants: Conn<VariantNode>;
};

type Row = {
  title: string;
  handle: string;
  cat: string;
  price: number;
  created: string;
  has_img: boolean;
  total: number; // network units, all locations
  central: number; // e-com + factory + TWH units
  ecom: number;
  matched: number;
  variants: number;
};

const norm = (s: unknown) => {
  const t = String(s == null ? "" : s).trim();
  return /^\d+$/.test(t) ? t.padStart(7, "0") : t;
};

// Pakistan time (UTC+5), formatted "YYYY-MM-DD HH:mm"
const pkt = (ms: number) => new Date(ms + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

const round = (n: number) => Math.round(n);

// barcode -> units, summed per location, from the GTech feed (size level, same as the legacy index)
function barcodeIndex(feed: StockLookup) {
  const bc = new Map<string, { total: number; ecom: number; factory: number; twh: number }>();
  for (const v of feed.variants) {
    const sizes = v.sizes || {};
    for (const [loc, ld] of Object.entries(v.loc || {})) {
      for (const [size, q] of Object.entries(ld.sz || {})) {
        const code = sizes[size];
        if (!code) continue;
        const k = norm(code);
        let e = bc.get(k);
        if (!e) {
          e = { total: 0, ecom: 0, factory: 0, twh: 0 };
          bc.set(k, e);
        }
        const n = Number(q) || 0;
        e.total += n;
        if (loc === ECOM) e.ecom += n;
        else if (loc === FACTORY) e.factory += n;
        else if (loc === TWH) e.twh += n;
      }
    }
  }
  return bc;
}

async function fetchMoreVariants(productId: string, after: string | null): Promise<VariantNode[]> {
  const out: VariantNode[] = [];
  let cursor = after;
  while (cursor) {
    const d = await shopifyGraph<{ product: { variants: Conn<VariantNode> } | null }>(VARIANTS_Q, { id: productId, after: cursor });
    const c = d.product?.variants;
    if (!c) break;
    out.push(...c.nodes);
    cursor = c.pageInfo.hasNextPage ? c.pageInfo.endCursor : null;
  }
  return out;
}

// Crawls every unpublished active product (cursor pagination). Returns the rows and whether the page cap was hit.
async function crawlProducts(): Promise<{ products: ProductNode[][]; capped: boolean }> {
  const pages: ProductNode[][] = [];
  let after: string | null = null;
  let capped = false;
  do {
    const d: { products: Conn<ProductNode> } = await shopifyGraph<{ products: Conn<ProductNode> }>(PRODUCTS_Q, { after });
    pages.push(d.products.nodes);
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (after && pages.length >= MAX_PAGES) {
      capped = true;
      break;
    }
  } while (after);
  return { products: pages, capped };
}

async function buildLive(): Promise<Triage> {
  const [crawl, feed, countRes] = await Promise.all([
    crawlProducts(),
    getStockLookup(),
    shopifyGraph<{ productsCount: { count: number } }>(COUNT_Q).catch(() => null),
  ]);

  const bc = barcodeIndex(feed);

  const rows: Row[] = [];
  let vtotal = 0;
  let vwbc = 0;
  let vmatched = 0;
  for (const page of crawl.products) {
    for (const p of page) {
      let variants = p.variants.nodes;
      if (p.variants.pageInfo.hasNextPage) {
        variants = variants.concat(await fetchMoreVariants(p.id, p.variants.pageInfo.endCursor));
      }
      let total = 0;
      let ecom = 0;
      let factory = 0;
      let twh = 0;
      let matched = 0;
      for (const v of variants) {
        vtotal++;
        const raw = [v.barcode, v.sku].filter(Boolean) as string[];
        if (raw.length) vwbc++;
        const codes = raw.map(norm);
        let hit: { total: number; ecom: number; factory: number; twh: number } | undefined;
        for (const c of codes) {
          const e = bc.get(c);
          if (e) {
            hit = e;
            break;
          }
        }
        if (hit) {
          total += hit.total;
          ecom += hit.ecom;
          factory += hit.factory;
          twh += hit.twh;
          matched++;
          vmatched++;
        }
      }
      rows.push({
        title: p.title,
        handle: p.handle,
        cat: p.productType || "",
        price: Number(p.priceRangeV2?.minVariantPrice?.amount) || 0,
        created: (p.createdAt || "").slice(0, 10),
        has_img: !!p.featuredImage?.url,
        total,
        central: ecom + factory + twh,
        ecom,
        matched,
        variants: variants.length,
      });
    }
  }

  const withStock = rows.filter((r) => r.total > 0);
  const withCentral = rows.filter((r) => r.central > 0);
  const photoReady = withCentral.filter((r) => r.has_img);
  const sum = (list: Row[], f: (r: Row) => number) => list.reduce((a, r) => a + f(r), 0);

  const byCatMap = new Map<string, Triage["by_category"][number]>();
  for (const r of withStock) {
    const c = r.cat || "(uncategorized)";
    let o = byCatMap.get(c);
    if (!o) {
      o = { cat: c, products: 0, units_central: 0, units_network: 0, est_value_central: 0 };
      byCatMap.set(c, o);
    }
    o.products++;
    o.units_central += r.central;
    o.units_network += r.total;
    o.est_value_central += round(r.central * r.price);
  }
  const by_category = [...byCatMap.values()].sort((a, b) => b.est_value_central - a.est_value_central).slice(0, 20);

  const top = rows
    .filter((r) => r.total > 0)
    .sort((a, b) => b.ecom - a.ecom || b.central - a.central || b.total - a.total || b.total * b.price - a.total * a.price)
    .slice(0, 100)
    .map((r) => ({
      title: r.title,
      handle: r.handle,
      cat: r.cat,
      price: r.price,
      units_central: r.central,
      units_ecom: r.ecom,
      units_network: r.total,
      est_value_central: round(r.central * r.price),
      has_img: r.has_img,
      created: r.created,
    }));

  let note =
    "Value is RETAIL (price x units), NOT margin - this page is visible to the ad agency, so cost/margin is never shown here. photo_ready = product already has an image, so publishing is near-zero cost (publish those first regardless of depth). central = E-COMMERCE warehouse + Factory finished goods + TWH inventory; e-com-only value shown separately. All variants of every product are counted. See match{} for the barcode match rate.";
  if (crawl.capped) note += ` CAPPED: only the first ${MAX_PAGES * PAGE_SIZE} unpublished products were checked.`;

  return {
    refreshed_at: pkt(Date.now()),
    note,
    unpublished_active: countRes?.productsCount?.count ?? rows.length,
    with_central_stock: withCentral.length,
    photo_ready_central: photoReady.length,
    est_central_value_rs: round(sum(withCentral, (r) => r.central * r.price)),
    est_ecom_value_rs: round(sum(rows, (r) => r.ecom * r.price)),
    est_photoready_value_rs: round(sum(photoReady, (r) => r.central * r.price)),
    est_network_value_rs: round(sum(withStock, (r) => r.total * r.price)),
    match: {
      variants: vtotal,
      with_barcode: vwbc,
      matched: vmatched,
      match_rate_pct: vwbc ? Math.round((1000 * vmatched) / vwbc) / 10 : 0,
    },
    by_category,
    top,
  };
}

// No snapshot fallback: a failed build marks the banner and returns null.
function unavailable(reason: string): null {
  markFallback(
    "catalog-triage",
    `Live catalog data is not available (Shopify and GTech build failed: ${reason}). Nothing is shown until the live build works.`,
  );
  return null;
}

let cached: { at: number; value: Triage } | null = null;
let lastFailure: { at: number; reason: string } | null = null;
let inflight: Promise<Triage | null> | null = null;

async function refresh(): Promise<Triage | null> {
  try {
    const live = await buildLive();
    cached = { at: Date.now(), value: live };
    lastFailure = null;
    clearFallback("catalog-triage");
    return live;
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 120) : "unknown error";
    console.error("[catalog-triage] live build failed:", reason);
    lastFailure = { at: Date.now(), reason };
    return unavailable(reason);
  }
}

/**
 * The catalog sorter's triage, built live from Shopify (read-only queries) and the GTech stock feed.
 * Cached in memory for 15 minutes; concurrent callers share one build. Null when the live build fails.
 * Failures are remembered for 2 minutes so a down Shopify is not hammered on every page load.
 */
export async function getCatalogTriage(): Promise<Triage | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  if (lastFailure && Date.now() - lastFailure.at < FAIL_BACKOFF_MS) return unavailable(lastFailure.reason);
  if (!inflight) {
    inflight = refresh().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
