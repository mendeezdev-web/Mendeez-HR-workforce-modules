import { gtechRows } from "@/lib/api/gtech";
import { shopifyGraph } from "@/lib/api/shopify";
import { cached, TTL } from "@/lib/services/cache";
import { getDiscountLive } from "@/lib/live/discount-feed";
import { getStockExplorer } from "@/lib/live/stock-explorer-feed";

// Live inputs for the creative feed (port of the reads in finance-dashboard/tools/build_creative_plan.mjs).
// READ ONLY: nothing here writes to Shopify, Meta or GTech. Costs are read by the stock explorer but never
// leave it into the creative feed (the builder refuses to write them).

export type NewArrival = { age_days: number; first_sale: string };

export type ImageIndex = {
  synced_at: string;
  by_barcode: Record<string, string>;
  by_sku: Record<string, string>;
  barcode_product: Record<string, string>;
  products: number;
  variants_truncated: number;
};

export type MetaAd = {
  id: string;
  name: string;
  status: string;
  metrics: { spend: number; roas: number; ctr: number; freq: number };
};

// same shape the legacy builder read from data/marketing/perf_report.json (campaign > ad set > ad, last 7 days)
export type MetaTree = {
  campaign: { name: string; since: string | null; until: string | null };
  adsets: { id: string; name: string; end: string | null; ads: MetaAd[] }[];
}[];

// ---- helpers ----------------------------------------------------------------------------------------
function num(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function str(v: unknown) {
  return v == null ? "" : String(v);
}

function pktYmd() {
  return new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
}

// ---- Meta gate ----------------------------------------------------------------------------------------
// The token is checked for presence only. When it is missing NO Meta call is made.
export function metaTokenSet() {
  return Boolean(process.env.META_ACCESS_TOKEN?.trim());
}

const GRAPH = "https://graph.facebook.com/v23.0";

async function graphRows(path: string, fields: Record<string, string>): Promise<Record<string, unknown>[]> {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("META_ACCESS_TOKEN is not set");
  const url = new URL(GRAPH + path);
  for (const [k, v] of Object.entries({ ...fields, limit: "250" })) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const out: Record<string, unknown>[] = [];
  let next: string | null = url.toString();
  for (let page = 0; next && page < 40; page++) {
    // errors name the endpoint and status only: never the URL, which carries the token
    const res: Response = await fetch(next, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Meta ${path.split("/").pop()} answered HTTP ${res.status}`);
    const body = (await res.json()) as { data?: Record<string, unknown>[]; paging?: { next?: string } };
    out.push(...(body.data || []));
    next = body.paging?.next || null;
  }
  if (next) throw new Error(`Meta ${path.split("/").pop()} has more pages than the build reads`);
  return out;
}

// purchase value from action_values, same action types the legacy Meta reader accepted
function purchaseValue(arr: unknown) {
  if (!Array.isArray(arr)) return 0;
  const hit = arr.find((a) => {
    const t = str((a as { action_type?: unknown }).action_type);
    return t === "purchase" || t === "omni_purchase" || t === "offsite_conversion.fb_pixel_purchase";
  }) as { value?: unknown } | undefined;
  return num(hit?.value);
}

function ymdOf(v: unknown) {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/**
 * Ad sets, ads and last-7-day ad insights from the ad account (level=ad, date_preset=last_7d).
 * Only called when META_ACCESS_TOKEN is set. Builds the same tree the legacy perf_report.json carried.
 * Not exercised yet: the token is not set on this host.
 */
export async function loadMetaTree(): Promise<MetaTree> {
  return cached("creative:meta-tree", TTL.ads, queryMetaTree, { persist: true });
}

async function queryMetaTree(): Promise<MetaTree> {
  const acct = str(process.env.META_AD_ACCOUNT_ID).trim().replace(/^act_/, "");
  if (!acct) throw new Error("META_AD_ACCOUNT_ID is not set");
  const base = `/act_${acct}`;
  const [campaigns, adsets, ads, insights] = await Promise.all([
    graphRows(`${base}/campaigns`, { fields: "id,name,status,start_time,stop_time" }),
    graphRows(`${base}/adsets`, { fields: "id,name,status,campaign_id,end_time" }),
    graphRows(`${base}/ads`, { fields: "id,name,status,adset_id,campaign_id" }),
    graphRows(`${base}/insights`, {
      level: "ad",
      date_preset: "last_7d",
      fields: "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,ctr,frequency,action_values",
    }),
  ]);

  const campById = new Map(campaigns.map((c) => [str(c.id), c]));
  const setById = new Map(adsets.map((s) => [str(s.id), s]));
  const adById = new Map(ads.map((a) => [str(a.id), a]));

  // campaign id -> ad set id -> ads
  const tree = new Map<string, { name: string; sets: Map<string, { name: string; ads: MetaAd[] }> }>();
  for (const r of insights) {
    const spend = num(r.spend);
    if (spend <= 0) continue; // the legacy tree only kept what spent money in the window
    const cid = str(r.campaign_id);
    const sid = str(r.adset_id);
    const aid = str(r.ad_id);
    const camp = tree.get(cid) || { name: str(campById.get(cid)?.name) || str(r.campaign_name), sets: new Map() };
    tree.set(cid, camp);
    const set = camp.sets.get(sid) || { name: str(setById.get(sid)?.name) || str(r.adset_name), ads: [] };
    camp.sets.set(sid, set);
    set.ads.push({
      id: aid,
      name: str(adById.get(aid)?.name) || str(r.ad_name),
      status: str(adById.get(aid)?.status),
      metrics: {
        spend: Math.round(spend),
        roas: spend > 0 ? purchaseValue(r.action_values) / spend : 0,
        ctr: num(r.ctr),
        freq: num(r.frequency),
      },
    });
  }

  return [...tree.entries()].map(([cid, camp]) => {
    const c = campById.get(cid);
    return {
      campaign: { name: camp.name, since: ymdOf(c?.start_time), until: ymdOf(c?.stop_time) },
      adsets: [...camp.sets.entries()].map(([sid, set]) => ({
        id: sid,
        name: set.name,
        end: ymdOf(setById.get(sid)?.end_time),
        ads: set.ads,
      })),
    };
  });
}

// ---- GTech ----------------------------------------------------------------------------------------------
const SELL_FILTER =
  "m.CoBrandName <> 'Shopping Bags' AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags') AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND ISNULL(m.DesignNo,'')<>''";

// retail and e-commerce sales, the same union the legacy planning engine used for the lifecycle
const SALES_ALL =
  "(SELECT BillDate, Barcode FROM SalesBI WHERE BillDate <= CAST(GETDATE() AS DATE) UNION ALL SELECT BookingDate AS BillDate, SKU AS Barcode FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate <= CAST(GETDATE() AS DATE))";

/** designs whose FIRST sale is within the last 45 days (the legacy "new" stage). Full-history scan, like the planning engine. */
export async function loadNewArrivals(): Promise<Record<string, NewArrival>> {
  return cached("creative:new-arrivals", TTL.stock, queryNewArrivals, { persist: true });
}

async function queryNewArrivals(): Promise<Record<string, NewArrival>> {
  const rows = await gtechRows(
    `SELECT m.DesignNo dn, CONVERT(char(10), MIN(s.BillDate), 126) first_sale
FROM ${SALES_ALL} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE ${SELL_FILTER}
GROUP BY m.DesignNo
HAVING MIN(s.BillDate) >= DATEADD(DAY, -45, CAST(GETDATE() AS DATE))`,
    300_000,
  );
  const today = Date.parse(pktYmd() + "T00:00:00Z");
  const out: Record<string, NewArrival> = {};
  for (const r of rows) {
    const dn = str(r.dn).trim();
    const fs = str(r.first_sale);
    if (!dn || !/^\d{4}-\d{2}-\d{2}$/.test(fs)) continue;
    const age = Math.round((today - Date.parse(fs + "T00:00:00Z")) / 86400e3);
    if (age < 0 || age > 45) continue;
    out[dn] = { age_days: age, first_sale: fs };
  }
  return out;
}

// ---- Shopify --------------------------------------------------------------------------------------------
// Full cursor walk of every product (250 a page). Nothing is dropped silently: a failed page fails the build,
// and products with more than 100 variants are counted in variants_truncated and reported in the feed note.
const PRODUCTS_PAGE = `query($cursor: String) {
  products(first: 250, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      handle
      featuredMedia { preview { image { url } } }
      media(first: 1) { nodes { ... on MediaImage { image { url } } } }
      variants(first: 100) { pageInfo { hasNextPage } nodes { sku barcode } }
    }
  }
}`;

type ProductNode = {
  handle: string;
  featuredMedia?: { preview?: { image?: { url?: string | null } | null } | null } | null;
  media?: { nodes?: { image?: { url?: string | null } | null }[] } | null;
  variants?: { pageInfo?: { hasNextPage?: boolean }; nodes?: { sku?: string | null; barcode?: string | null }[] } | null;
};

type ProductsPage = {
  products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ProductNode[] };
};

const MAX_PAGES = 80; // 20,000 products: far above the ~3,500 listed

export async function loadShopifyImages(): Promise<ImageIndex> {
  return cached("creative:shopify-images", TTL.images, queryShopifyImages, { persist: true });
}

async function queryShopifyImages(): Promise<ImageIndex> {
  const by_barcode: Record<string, string> = {};
  const by_sku: Record<string, string> = {};
  const barcode_product: Record<string, string> = {};
  let products = 0;
  let variants_truncated = 0;
  let cursor: string | null = null;
  let pages = 0;
  do {
    if (pages >= MAX_PAGES) throw new Error(`Shopify walk stopped after ${MAX_PAGES} pages - refusing an incomplete image index`);
    const data: ProductsPage = await shopifyGraph<ProductsPage>(PRODUCTS_PAGE, { cursor });
    pages++;
    for (const p of data.products.nodes) {
      products++;
      const url = p.featuredMedia?.preview?.image?.url || p.media?.nodes?.[0]?.image?.url || null;
      if (p.variants?.pageInfo?.hasNextPage) variants_truncated++;
      for (const v of p.variants?.nodes || []) {
        const bc = str(v.barcode).trim();
        const sku = str(v.sku).trim();
        if (bc.length >= 3) {
          barcode_product[bc] = p.handle;
          if (url) by_barcode[bc] = url;
        }
        if (sku.length >= 3 && url) by_sku[sku] = url;
      }
    }
    cursor = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (cursor);
  return {
    synced_at: new Date().toISOString(),
    by_barcode,
    by_sku,
    barcode_product,
    products,
    variants_truncated,
  };
}

// ---- the other live reads ------------------------------------------------------------------------------
export { getStockExplorer, getDiscountLive };
