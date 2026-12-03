import { dbConfigured, getPool } from "@/lib/api/gtech";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { sqlText } from "@/lib/services/sql";

const FALLBACK_KEY = "red-november-tables";

// Red November tables for one outlet: which product sits on which table, with its photo, price and what the warehouse
// is sending. Port of api/retail/red-november-shelf.js (shopView) from the legacy app.
//
// LIVE ONLY. There is no bundled copy. When a source cannot be read, the tables are null and the page says why.
//   - shop stock: GTech FinishGoodsStockBalance at the shops (same stock rule as lib/live/retail-shelf.ts)
//   - barcodes and tickets: GTech MasterData
//   - offers and sale plan: app_config keys red_november_offers and red_november (lib/live/app-config.ts)
//   - photos: Shopify featured image per barcode, SHOPIFY_API_KEY. A design with no photo shows "no photo".
//   - incoming: not read. The warehouse push plan has no live source in the new app yet, so "coming" is always 0.
//
// getShopTables is async. A stale or missing live copy starts a background rebuild; the render that asks gets the last
// good live copy, or waits up to 45 seconds on a cold start. With no live copy it returns null and marks why.
//
// Shop quantities are NOT returned: the legacy stock-count lock hides them, and the new app has no stock count yet.
// Offers that never go on a shop floor (online-only and held stock) are left out, as in the legacy app.

const LIVE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const PHOTO_HIT_MS = 6 * 3600_000;
const PHOTO_MISS_MS = 30 * 60_000;
const PHOTO_BATCH = 40;
const PHOTO_ROUNDS = 3;
const NEVER_IN_SHOP = new Set(["ECOM50", "HOLD"]);
const OFFER_RE = /^[A-Z][A-Z0-9]{1,8}$/;
const DESIGN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/;
const SHOP_RE = /^\d{11}$/;
const BARCODE_RE = /^[0-9A-Za-z-]{3,30}$/;

export type TableItem = {
  design: string;
  name: string;
  category: string;
  price: number;
  ticket: number;
  img: string | null;
  coming: number;
  coming_status: string | null;
};

export type TableGroup = { offer: string; label: string; items: TableItem[]; coming: number };

export type ShopTables = {
  generated: string;
  launch: string;
  groups: TableGroup[];
  designs: number;
  coming: number;
};

type Row = {
  design: string;
  offer: string;
  name: string;
  category: string;
  price: number;
  ticket: number;
  img: string | null;
  coming: number;
  comingStatus: string | null;
};

type LiveDesign = { offer: string; name: string; category: string; price: number; ticket: number; img: string | null };

type LiveData = {
  built: string;
  launch: string;
  offerNames: Record<string, string>;
  designs: Map<string, LiveDesign>;
  shopQty: Map<string, number>; // `${shop}|${design}` -> pieces on the shop floor
};

type SaleSetup = { launch?: string; stores?: Record<string, unknown> };
type OfferBook = {
  offers?: Record<string, unknown>;
  designs?: Record<string, { o?: unknown; p?: unknown; t?: unknown; n?: unknown; c?: unknown }>;
};

// A failure whose message is already written for the page (it is shown as the reason). Anything else is logged and
// shown as a generic reason, so raw GTech or Shopify error text never reaches the page.
class PlainError extends Error {}

let live: { at: number; data: LiveData } | null = null;
let building: Promise<void> | null = null;
let failedAt = 0;
let failure = "";
const photoCache = new Map<string, { url: string | null; at: number }>();

const n = (value: unknown) => {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
const pktNow = () => new Date(Date.now() + 5 * 3600e3).toISOString();

// ---- live ------------------------------------------------------------------------------------------------------------

async function offerLists() {
  const sale = await readAppConfig<SaleSetup>("red_november");
  if (!sale) throw new PlainError("the sale setup is not available from the app store");
  const book = await readAppConfig<OfferBook>("red_november_offers");
  if (!book) throw new PlainError("the offer list is not available from the app store");
  const offerNames: Record<string, string> = {};
  for (const [code, label] of Object.entries(book.offers || {})) if (OFFER_RE.test(code)) offerNames[code] = String(label || code);
  const known = new Set(Object.keys(offerNames));
  const designs: { design: string; offer: string; name: string; category: string; price: number; ticket: number }[] = [];
  for (const [design, row] of Object.entries(book.designs || {})) {
    const offer = String(row?.o || "");
    if (!DESIGN_RE.test(design) || !known.has(offer)) continue;
    designs.push({
      design,
      offer,
      name: String(row?.n || design),
      category: String(row?.c || ""),
      price: n(row?.p),
      ticket: n(row?.t),
    });
  }
  const shops = Object.keys(sale.stores || {}).filter((code) => SHOP_RE.test(code));
  return { launch: String(sale.launch || ""), offerNames, designs, shops };
}

// Shopify photo per design: the featured image of the product that carries the design's barcode.
async function livePhotos(targets: Map<string, string[]>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!shopifyConfigured() || targets.size === 0) return out;
  const now = Date.now();
  for (const design of targets.keys()) {
    const hit = photoCache.get(design);
    if (hit && now - hit.at < (hit.url ? PHOTO_HIT_MS : PHOTO_MISS_MS)) out.set(design, hit.url);
  }
  let failed = false;
  for (let round = 0; round < PHOTO_ROUNDS && !failed; round++) {
    const todo = [...targets].filter(([design, codes]) => !out.has(design) && codes[round]);
    for (let i = 0; i < todo.length; i += PHOTO_BATCH) {
      const chunk = todo.slice(i, i + PHOTO_BATCH);
      const query = "query {\n" + chunk
        .map(([, codes], j) => `p${j}: productVariants(first: 1, query: "barcode:${codes[round]}") { nodes { product { featuredMedia { preview { image { url } } } } } }`)
        .join("\n") + "\n}";
      try {
        const data = await shopifyGraph<Record<string, { nodes?: { product?: { featuredMedia?: { preview?: { image?: { url?: string } | null } | null } | null } | null }[] } | null>>(query);
        chunk.forEach(([design], j) => {
          const url = data[`p${j}`]?.nodes?.[0]?.product?.featuredMedia?.preview?.image?.url || null;
          if (url) {
            out.set(design, url);
            photoCache.set(design, { url, at: now });
          }
        });
      } catch (e) {
        failed = true;
        console.error(`[red-november-tables] Shopify photos not refreshed, these designs show no photo: ${errText(e)}`);
        break;
      }
    }
  }
  for (const design of targets.keys()) {
    if (out.has(design)) continue;
    out.set(design, null);
    if (!failed) photoCache.set(design, { url: null, at: now });
  }
  return out;
}

async function buildLive(): Promise<LiveData> {
  const { launch, offerNames, designs, shops } = await offerLists();
  const list = designs.map((d) => sqlText(d.design)).join(",") || "''";
  const shopIn = shops.map((code) => `'${code}'`).join(",") || "''";

  const pool = await getPool();
  const request = pool.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT b.Location loc, LTRIM(RTRIM(m.design)) dn, LTRIM(RTRIM(ISNULL(m.size,''))) sz,
      CAST(SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold) AS float) units
    FROM FinishGoodsStockBalance b
    JOIN (
      SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design, MAX(NULLIF(LTRIM(RTRIM(Sizes)),'')) size
      FROM MasterData WHERE LTRIM(RTRIM(DesignNo)) IN (${list}) GROUP BY Barcode
    ) m ON m.Barcode=b.Barcode
    WHERE b.Location IN (${shopIn}) AND LTRIM(RTRIM(m.design)) IN (${list})
    GROUP BY b.Location, LTRIM(RTRIM(m.design)), LTRIM(RTRIM(ISNULL(m.size,'')))
    HAVING SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold)>0;

    SELECT LTRIM(RTRIM(DesignNo)) dn, LTRIM(RTRIM(CAST(Barcode AS varchar(40)))) bc, CAST(ISNULL(Price,0) AS float) price
    FROM MasterData
    WHERE LTRIM(RTRIM(DesignNo)) IN (${list});
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];

  const shopQty = new Map<string, number>();
  for (const row of sets[0] || []) {
    const key = `${String(row.loc || "")}|${String(row.dn || "")}`;
    shopQty.set(key, (shopQty.get(key) || 0) + Math.round(n(row.units)));
  }
  const ticketOf = new Map<string, number>();
  const codesOf = new Map<string, string[]>();
  for (const row of sets[1] || []) {
    const design = String(row.dn || "");
    const price = n(row.price);
    if (price > (ticketOf.get(design) || 0)) ticketOf.set(design, price);
    const code = String(row.bc || "").trim();
    const codes = codesOf.get(design) || [];
    if (BARCODE_RE.test(code) && !codes.includes(code) && codes.length < PHOTO_ROUNDS) codes.push(code);
    codesOf.set(design, codes);
  }

  // photos only for designs that can appear on a table (held and online-only stock never does)
  const shown = new Set<string>();
  for (const [key, qty] of shopQty) if (qty > 0) shown.add(key.split("|")[1]);
  const photoTargets = new Map<string, string[]>();
  for (const d of designs) if (shown.has(d.design) && !NEVER_IN_SHOP.has(d.offer)) photoTargets.set(d.design, codesOf.get(d.design) || []);
  const photos = await livePhotos(photoTargets);

  const out = new Map<string, LiveDesign>();
  for (const d of designs) {
    const img = photos.get(d.design) || null;
    out.set(d.design, { offer: d.offer, name: d.name, category: d.category, price: d.price, ticket: ticketOf.get(d.design) || d.ticket, img });
  }
  return { built: pktNow().slice(0, 16).replace("T", " "), launch, offerNames, designs: out, shopQty };
}

function startRebuild() {
  if (building || Date.now() - failedAt < RETRY_MS || !dbConfigured()) return;
  building = buildLive()
    .then((data) => {
      live = { at: Date.now(), data };
      failure = "";
      clearFallback(FALLBACK_KEY);
    })
    .catch((e) => {
      live = null;
      failedAt = Date.now();
      failure = e instanceof PlainError ? e.message : "the GTech pull did not finish";
      console.error(`[red-november-tables] live build failed: ${errText(e)}`);
    })
    .finally(() => {
      building = null;
    });
}

function liveCopy(): LiveData | null {
  if (!live || Date.now() - live.at >= LIVE_MS) startRebuild();
  return live ? live.data : null;
}

function unavailableReason() {
  if (!dbConfigured()) return "the GTech SQL login is not set";
  if (failure) return failure;
  return "the GTech pull has not finished";
}

function liveRows(data: LiveData, shopCode: string): Row[] {
  const rows: Row[] = [];
  for (const [design, d] of data.designs) {
    const onShop = data.shopQty.get(`${shopCode}|${design}`) || 0;
    if (onShop <= 0) continue;
    rows.push({ design, offer: d.offer, name: d.name, category: d.category, price: d.price, ticket: d.ticket, img: d.img, coming: 0, comingStatus: null });
  }
  return rows;
}

// ---- shared shaping (same grouping and order as the legacy shopView) --------------------------------------------------

function toTables(rows: Row[], names: Record<string, string>, generated: string, launch: string): ShopTables {
  const byOffer = new Map<string, TableItem[]>();
  let coming = 0;
  let count = 0;
  for (const row of rows) {
    if (!row.offer || NEVER_IN_SHOP.has(row.offer)) continue;
    const item: TableItem = {
      design: row.design,
      name: row.name,
      category: row.category,
      price: row.price,
      ticket: row.ticket,
      img: row.img,
      coming: row.coming,
      coming_status: row.comingStatus,
    };
    coming += row.coming;
    count += 1;
    byOffer.set(row.offer, [...(byOffer.get(row.offer) || []), item]);
  }
  // tables in the order of the offer list, then anything unknown at the end
  const order = Object.keys(names).filter((code) => byOffer.has(code) && !NEVER_IN_SHOP.has(code));
  for (const code of byOffer.keys()) if (!order.includes(code)) order.push(code);
  const groups: TableGroup[] = order.map((code) => {
    const items = (byOffer.get(code) || []).sort((a, b) => b.coming - a.coming || a.design.localeCompare(b.design));
    return { offer: code, label: names[code] || code, items, coming: items.reduce((s, i) => s + i.coming, 0) };
  });
  return { generated, launch, groups, designs: count, coming };
}

// One shop's tables. Live copy when GTech has built one. Once a live copy exists it is served at once and refreshed in
// the background. On a cold start it waits up to 45 seconds for the first live build. With no live copy: null.
const COLD_WAIT_MS = 45_000;
export async function getShopTables(shopCode: string): Promise<ShopTables | null> {
  if (!live && (building || Date.now() - failedAt >= RETRY_MS)) {
    startRebuild();
    if (building) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([building, new Promise<void>((resolve) => (timer = setTimeout(resolve, COLD_WAIT_MS)))]);
      if (timer) clearTimeout(timer);
    }
  }
  const current = liveCopy();
  if (current) return toTables(liveRows(current, shopCode), current.offerNames, current.built, current.launch);
  markFallback(
    FALLBACK_KEY,
    `Live Red November tables are not available (${unavailableReason()}). Nothing is shown until the live build works.`,
  );
  return null;
}
