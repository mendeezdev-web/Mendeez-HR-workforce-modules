import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { SHOPS } from "@/lib/shops";

/**
 * Live self-audit cards - the port of finance-dashboard/tools/refresh_self_audit.ps1, which wrote
 * data/self_audit_cards/<location>.json (+ index.json) and ran daily with the snapshot, hourly for
 * the movements.
 *
 * A CARD = one design in one colour at that shop (all its sizes). The manager types one number per
 * card and the API compares it with the MORNING snapshot net of what the shop sold or transferred out
 * today. The file carries quantities, prime cost (gated to finance / admin / RM by the caller) and the
 * tag price, which prices a shortage or excess for every viewer - never a stock value.
 */

const FRESH_MS = 5 * 60_000;
const MEND =
  "ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags') AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')";
const OH = "b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold";

export type AuditCardSize = { bc: string; size: string; qty: number; adj: number };
export type AuditCard = {
  id: string;
  design: string;
  desc: string;
  category: string;
  item: string;
  colour: string;
  img: string | null;
  cost: number;
  price: number;
  b: boolean;
  sizes: AuditCardSize[];
  total: number;
  s30: number;
  s90: number;
};

export type AuditShopCards = {
  generated: string;
  as_of: string;
  loc: string;
  name: string;
  totals: { cards: number; units: number; sold_today: number; out_today: number };
  cards: AuditCard[];
  sold_today: Record<string, number>;
  out_today: Record<string, number>;
  in_today: Record<string, number>;
};

export type AuditIndexRow = { loc: string; name: string; cards: number; units: number; sold_today: number; out_today: number };

type Raw = Record<string, unknown>;
type Pack = { at: number; generated: string; as_of: string; shops: Map<string, AuditShopCards> };

const IMAGE_FRESH_MS = 15 * 60_000;
const IMAGE_RETRY_MS = 2 * 60_000; // a failed photo walk is retried after 2 minutes
let images: { at: number; map: Map<string, string>; ok: boolean } | null = null;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function pktNow() {
  const stamp = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return { generated: stamp.slice(0, 16).replace("T", " "), as_of: stamp.slice(0, 10) };
}

const IMAGES_PAGE = `query($cursor: String) {
  products(first: 250, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      handle
      featuredMedia { preview { image { url } } }
      media(first: 1) { nodes { ... on MediaImage { image { url } } } }
      variants(first: 100) { nodes { sku barcode } }
    }
  }
}`;
const MAX_IMAGE_PAGES = 80; // 20,000 products: far above the ~3,500 listed

type ImagesPage = {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      featuredMedia?: { preview?: { image?: { url?: string | null } | null } | null } | null;
      media?: { nodes?: { image?: { url?: string | null } | null }[] } | null;
      variants?: { nodes?: { sku?: string | null; barcode?: string | null }[] } | null;
    }[];
  };
};

/** live: Shopify's featured photo for every variant barcode and SKU (the same walk the creative feed uses). Fails if the walk is incomplete. */
async function liveImageMap(): Promise<Map<string, string>> {
  const byBarcode = new Map<string, string>();
  const bySku = new Map<string, string>();
  let cursor: string | null = null;
  let pages = 0;
  do {
    if (pages >= MAX_IMAGE_PAGES) throw new Error("Shopify image walk stopped early");
    const data: ImagesPage = await shopifyGraph<ImagesPage>(IMAGES_PAGE, { cursor });
    pages++;
    for (const p of data.products.nodes) {
      const url = p.featuredMedia?.preview?.image?.url || p.media?.nodes?.[0]?.image?.url || null;
      if (!url) continue;
      for (const v of p.variants?.nodes || []) {
        const bc = String(v.barcode ?? "").trim();
        const sku = String(v.sku ?? "").trim();
        if (bc.length >= 3) byBarcode.set(bc, url);
        if (sku.length >= 3) bySku.set(sku, url);
      }
    }
    cursor = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (cursor);
  // same precedence as the snapshot: a barcode match wins over a SKU match
  return new Map([...bySku, ...byBarcode]);
}

/** barcode -> photo, live from Shopify and cached 15 minutes. When Shopify is not configured or the walk fails, the map is
 *  empty (the cards render without a picture) and the failure is retried after 2 minutes. No snapshot is used. */
async function imageMap(): Promise<Map<string, string>> {
  if (images && Date.now() - images.at < (images.ok ? IMAGE_FRESH_MS : IMAGE_RETRY_MS)) return images.map;
  let map = new Map<string, string>();
  let ok = false;
  if (shopifyConfigured()) {
    try {
      map = await liveImageMap();
      ok = true;
    } catch (error) {
      console.warn(`[self-audit] Shopify photos failed, cards show no picture: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  images = { at: Date.now(), map, ok };
  return map;
}

function key(loc: string, bc: string) {
  return `${loc}|${bc}`;
}

async function load(): Promise<Pack> {
  await getPool();
  const inList = `(${SHOPS.map((shop) => `'${shop.code}'`).join(",")})`;
  const [stock, sold, out, inn, vel] = await gtechBatch(
    `
SELECT b.Location AS loc, b.Barcode AS bc, ISNULL(m.DesignNo,'') AS dn, ISNULL(m.DesignDesc,'') AS dd,
  ISNULL(m.CategoryName,'') AS cat, ISNULL(m.ItemName,'') AS itm, ISNULL(m.ColorName,'') AS col,
  ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'-') AS sz,
  CAST(${OH} AS int) AS qty, CAST(ISNULL(b.Adjustment,0) AS int) AS adj,
  CAST(ISNULL(m.PrimeCost,0) AS float) AS prime, CAST(ISNULL(m.Price,0) AS float) AS price
FROM FinishGoodsStockBalance b JOIN MasterData m ON m.Barcode=b.Barcode
WHERE b.Location IN ${inList} AND ${MEND} AND (${OH}) > 0;

SELECT s.Location AS loc, s.Barcode AS bc, CAST(SUM(s.Qty) AS int) AS q
FROM SalesBI s WHERE s.BillDate = CAST(GETDATE() AS DATE) AND s.Location IN ${inList}
GROUP BY s.Location, s.Barcode;

SELECT m.LocationFrm AS loc, d.Barcode AS bc, CAST(SUM(ISNULL(d.Qty,0)) AS int) AS q
FROM tblTransferIssueDesignMst m JOIN tblTransferIssueDesignDtl d ON d.IssueNo=m.IssueNo
WHERE ISNULL(m.Cancel,0)<>1 AND CAST(m.IssueDate AS DATE) = CAST(GETDATE() AS DATE)
  AND m.LocationFrm IN ${inList} AND ISNULL(d.Barcode,'')<>''
GROUP BY m.LocationFrm, d.Barcode;

SELECT m.LocationTo AS loc, d.Barcode AS bc, CAST(SUM(ISNULL(d.Qty,0)) AS int) AS q
FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo=m.ReceiveNo
WHERE CAST(m.ReceiveDate AS DATE) = CAST(GETDATE() AS DATE) AND m.LocationTo IN ${inList} AND ISNULL(d.Barcode,'')<>''
GROUP BY m.LocationTo, d.Barcode;

SELECT s.Location AS loc, s.Barcode AS bc,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(day,-30,CAST(GETDATE() AS DATE)) THEN s.Qty ELSE 0 END) AS int) AS s30,
  CAST(SUM(s.Qty) AS int) AS s90
FROM SalesBI s
WHERE s.BillDate >= DATEADD(day,-90,CAST(GETDATE() AS DATE)) AND s.Location IN ${inList}
GROUP BY s.Location, s.Barcode;
`,
    180_000,
  );

  const velocity = new Map<string, { s30: number; s90: number }>();
  for (const row of vel || []) velocity.set(key(text(row.loc), text(row.bc)), { s30: num(row.s30), s90: num(row.s90) });

  type Draft = Omit<AuditCard, "img"> & { firstBc: string };
  const books = new Map<string, Map<string, Draft>>();
  const pics = await imageMap();
  for (const row of stock || []) {
    const loc = text(row.loc);
    const bc = text(row.bc);
    if (!loc || !bc) continue;
    const design = text(row.dn) || text(row.itm);
    if (!design) continue;
    const colour = text(row.col).replace(/\s+/g, " ") || "-";
    const id = `${design}|${colour}`;
    const book = books.get(loc) || new Map<string, Draft>();
    books.set(loc, book);
    let card = book.get(id);
    if (!card) {
      card = {
        id,
        design,
        desc: text(row.dd),
        category: text(row.cat),
        item: text(row.itm),
        colour,
        cost: 0,
        price: 0,
        b: false,
        sizes: [],
        total: 0,
        s30: 0,
        s90: 0,
        firstBc: bc,
      };
      book.set(id, card);
    }
    const qty = num(row.qty);
    card.sizes.push({ bc, size: text(row.sz).toUpperCase(), qty, adj: num(row.adj) });
    card.total += qty;
    const speed = velocity.get(key(loc, bc));
    if (speed) {
      card.s30 += speed.s30;
      card.s90 += speed.s90;
    }
    // prime cost and tag price are per piece; the last line wins, as in the script (near-identical within a design)
    if (num(row.prime) > 0) card.cost = num(row.prime);
    if (num(row.price) > 0) card.price = num(row.price);
    if (/\dB$/.test(design) || /-B$/i.test(text(row.dd)) || /-B$/i.test(text(row.itm))) card.b = true;
  }

  const soldBy = new Map<string, Record<string, number>>();
  for (const row of sold || []) {
    const map = soldBy.get(text(row.loc)) || {};
    map[text(row.bc)] = num(row.q);
    soldBy.set(text(row.loc), map);
  }
  const outBy = new Map<string, Record<string, number>>();
  for (const row of out || []) {
    const map = outBy.get(text(row.loc)) || {};
    map[text(row.bc)] = num(row.q);
    outBy.set(text(row.loc), map);
  }
  const inBy = new Map<string, Record<string, number>>();
  for (const row of inn || []) {
    const map = inBy.get(text(row.loc)) || {};
    map[text(row.bc)] = num(row.q);
    inBy.set(text(row.loc), map);
  }

  const stamp = pktNow();
  const shops = new Map<string, AuditShopCards>();
  for (const shop of SHOPS) {
    const book = books.get(shop.code) || new Map<string, Draft>();
    const cards: AuditCard[] = [...book.values()]
      .sort((a, b) => a.category.localeCompare(b.category) || a.design.localeCompare(b.design) || a.colour.localeCompare(b.colour))
      .map(({ firstBc, ...card }) => ({
        ...card,
        sizes: [...card.sizes].sort((a, b) => a.size.localeCompare(b.size)),
        img: pics.get(firstBc) || pics.get(card.design) || null,
      }));
    const soldToday = soldBy.get(shop.code) || {};
    const outToday = outBy.get(shop.code) || {};
    const sum = (map: Record<string, number>) => Object.values(map).reduce((total, qty) => total + qty, 0);
    shops.set(shop.code, {
      generated: stamp.generated,
      as_of: stamp.as_of,
      loc: shop.code,
      name: shop.name,
      totals: { cards: cards.length, units: cards.reduce((sum2, card) => sum2 + card.total, 0), sold_today: sum(soldToday), out_today: sum(outToday) },
      cards,
      sold_today: soldToday,
      out_today: outToday,
      in_today: inBy.get(shop.code) || {},
    });
  }

  return { at: Date.now(), generated: stamp.generated, as_of: stamp.as_of, shops };
}

async function held() {
  return cached("feed:self-audit", FRESH_MS / 1000, load, SERVE_STALE);
}

export async function getSelfAuditCards(code: string): Promise<AuditShopCards | null> {
  return (await held()).shops.get(code) || null;
}

export async function getSelfAuditIndex(): Promise<{ generated: string; as_of: string; shops: AuditIndexRow[] }> {
  const pack = await held();
  return {
    generated: pack.generated,
    as_of: pack.as_of,
    shops: SHOPS.flatMap((shop) => {
      const row = pack.shops.get(shop.code);
      if (!row) return [];
      return [{
        loc: shop.code,
        name: shop.name,
        cards: row.totals.cards,
        units: row.totals.units,
        sold_today: row.totals.sold_today,
        out_today: row.totals.out_today,
      }];
    }),
  };
}
