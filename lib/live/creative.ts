import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { SHOPS } from "@/lib/shops";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";

const FRESH_MS = 60_000;
const SHOP_LIST = SHOPS.map((s) => `'${s.code}'`).join(",");
const STOCK_LIST = [...SHOPS.map((s) => s.code), "00100020001"].map((c) => `'${c}'`).join(",");
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Papper Bags','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%' AND m.DesignNo NOT LIKE '%[0-9]B'`;

export type Shot = {
  design: string;
  colour: string;
  sold: number;
  onHand: number;
  price: number;
  offer: boolean;
  photo: string;
};

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

async function photos(barcodes: string[]) {
  const map = new Map<string, string>();
  if (!shopifyConfigured() || !barcodes.length) return map;
  const q = barcodes.slice(0, 24).map((b) => `barcode:${b}`).join(" OR ");
  try {
    const data = await shopifyGraph<{
      productVariants: { nodes: { barcode?: string | null; product?: { featuredImage?: { url?: string | null } | null } | null }[] };
    }>(
      `query($q: String!) { productVariants(first: 40, query: $q) { nodes { barcode product { featuredImage { url } } } } }`,
      { q },
    );
    for (const node of data.productVariants?.nodes || []) {
      const code = String(node.barcode || "");
      const url = node.product?.featuredImage?.url || "";
      if (code && url) map.set(code, url);
    }
  } catch {
    return map;
  }
  return map;
}

export async function getShots(): Promise<Shot[]> {
  return cached("feed:creative", FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<Shot[]> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const batch = await request.query(`
    WITH sold AS (
      SELECT TOP 24 m.DesignNo design, ISNULL(m.ColorName,'') colour,
        CAST(SUM(CASE WHEN s.Qty>0 THEN s.Qty ELSE 0 END) AS int) units,
        CAST(MAX(ISNULL(m.Price,0)) AS int) price,
        MIN(m.Barcode) barcode,
        CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.BarcodeDiscount,0) ELSE 0 END) AS bigint) offer
      FROM SalesBI s
      JOIN MasterData m ON m.Barcode=s.Barcode
      WHERE s.BillDate>=DATEADD(DAY,-14,CAST(GETDATE() AS DATE))
        AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))
        AND s.Location IN (${SHOP_LIST})${ex}${SELL}
      GROUP BY m.DesignNo, m.ColorName
      ORDER BY SUM(CASE WHEN s.Qty>0 THEN s.Qty ELSE 0 END) DESC
    )
    SELECT sold.design, sold.colour, sold.units, sold.price, sold.barcode, sold.offer, CAST(ISNULL(st.oh,0) AS int) oh
    FROM sold
    LEFT JOIN (
      SELECT m.DesignNo design, ISNULL(m.ColorName,'') colour, SUM(f.q) oh
      FROM (
        SELECT Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
        FROM FinishGoodsStockBalance WHERE Location IN (${STOCK_LIST})
      ) f
      JOIN MasterData m ON m.Barcode=f.Barcode
      GROUP BY m.DesignNo, m.ColorName
    ) st ON st.design=sold.design AND st.colour=sold.colour
    ORDER BY sold.units DESC;
  `);
  const rows = ((batch.recordset || []) as Record<string, unknown>[]).map((r) => ({
    design: String(r.design || "").trim(),
    colour: String(r.colour || "").trim(),
    sold: n(r.units),
    onHand: n(r.oh),
    price: n(r.price),
    offer: n(r.offer) > 0,
    barcode: String(r.barcode || "").trim(),
  }));
  const pics = await photos(rows.map((r) => r.barcode).filter(Boolean));
  const shots = rows.map((r) => ({
    design: r.design,
    colour: r.colour,
    sold: r.sold,
    onHand: r.onHand,
    price: r.price,
    offer: r.offer,
    photo: pics.get(r.barcode) || "",
  }));
  return shots;
}
