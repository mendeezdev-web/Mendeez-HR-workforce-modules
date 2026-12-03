import { getPool, gtechBatch } from "@/lib/api/gtech";

/**
 * Live planning reports - the [phase1] stages of finance-dashboard/tools/refresh_planning.ps1
 * (sell-through by co-brand/category, the 60-day daily sales + discount line, and the 90-day best
 * sellers), which wrote them into data/planning_bootstrap.json.
 *
 * Same sales basis as the script: SalesBI (retail, up to today) UNION ALL online orders from
 * tbl_oe_orders (booked as of BookingDate at the e-commerce location), returns included as negative
 * Qty/NetSale so SUM() nets them.
 */

const FRESH_MS = 5 * 60_000;
const ECOM = "00100010019";

const SALES = `
  SELECT BillDate, Location, Barcode, Qty, NetSale, ISNULL(TotalDiscount,0) AS TotalDiscount, 'retail' AS SaleChannel
  FROM SalesBI WHERE BillDate <= CAST(GETDATE() AS DATE)
  UNION ALL
  SELECT BookingDate AS BillDate, '${ECOM}' AS Location, SKU AS Barcode, Qty, ISNULL(ItemNetSale,0) AS NetSale, ISNULL(ItemDiscount,0) AS TotalDiscount, 'ecom' AS SaleChannel
  FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate <= CAST(GETDATE() AS DATE)`;

/** drop packaging / non-sellable lines, the same exclusions the explorer uses */
const EXCL = `(ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa'))`;

type Raw = Record<string, unknown>;

export type SellThroughRow = { cobrand: string; category: string; sold_90d: number; on_hand: number; sell_through_pct: number; net_sales_90d: number };
export type DailySalesRow = { date: string; units: number; net_sales: number; discount_pkr: number; discount_pct: number };
export type BestSellerRow = { cobrand: string; category: string; design_desc: string; units: number; revenue: number };

let cache: { at: number; feed: { generated: string; sell_through: SellThroughRow[]; daily_sales: DailySalesRow[]; best_sellers: BestSellerRow[] } } | null = null;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function day(value: unknown) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

async function build() {
  await getPool();
  const [sellRows, dailyRows, bestRows] = await gtechBatch(
    `
WITH S AS (${SALES}),
sold AS (
  SELECT m.CoBrandName cobrand, m.CategoryName category, SUM(s.Qty) sold_qty, SUM(s.NetSale) net_sales
  FROM S s JOIN MasterData m ON m.Barcode = s.Barcode
  WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND ${EXCL}
  GROUP BY m.CoBrandName, m.CategoryName
),
onhand AS (
  SELECT m.CoBrandName cobrand, m.CategoryName category,
    SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) on_hand
  FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode = f.Barcode
  WHERE ${EXCL}
  GROUP BY m.CoBrandName, m.CategoryName
)
SELECT COALESCE(so.cobrand,oh.cobrand) cobrand, COALESCE(so.category,oh.category) category,
  ISNULL(so.sold_qty,0) sold_90d, ISNULL(oh.on_hand,0) on_hand, ISNULL(so.net_sales,0) net_sales_90d
FROM sold so FULL OUTER JOIN onhand oh ON oh.cobrand = so.cobrand AND oh.category = so.category;

WITH S AS (${SALES})
SELECT CAST(s.BillDate AS DATE) d, SUM(s.Qty) units, SUM(s.NetSale) net_sales,
  SUM(s.TotalDiscount) disc, SUM(s.NetSale + s.TotalDiscount) gross
FROM S s
WHERE s.BillDate >= DATEADD(DAY,-60,CAST(GETDATE() AS DATE))
  AND s.Barcode NOT IN (SELECT Barcode FROM MasterData WHERE CoBrandName = 'Shopping Bags')
GROUP BY CAST(s.BillDate AS DATE)
ORDER BY CAST(s.BillDate AS DATE) DESC;

WITH S AS (${SALES})
SELECT TOP 50 m.CoBrandName cobrand, m.CategoryName category, m.DesignDesc design_desc,
  SUM(s.Qty) units, SUM(s.NetSale) revenue
FROM S s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE))
  AND ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.DesignDesc,'') <> ''
GROUP BY m.CoBrandName, m.CategoryName, m.DesignDesc
ORDER BY SUM(s.Qty) DESC;
`,
    180_000,
  );

  const sell_through: SellThroughRow[] = (sellRows || [])
    .map((row: Raw) => {
      const sold = n(row.sold_90d);
      const onHand = n(row.on_hand);
      const den = sold + onHand;
      return {
        cobrand: text(row.cobrand),
        category: text(row.category),
        sold_90d: Math.round(sold),
        on_hand: Math.round(onHand),
        sell_through_pct: den > 0 ? Math.round((1000 * sold) / den) / 10 : 0,
        net_sales_90d: Math.round(n(row.net_sales_90d)),
      };
    })
    .filter((row) => row.sold_90d > 0 || row.on_hand > 0)
    .sort((a, b) => b.sell_through_pct - a.sell_through_pct);

  const daily_sales: DailySalesRow[] = (dailyRows || []).map((row: Raw) => {
    const gross = n(row.gross);
    const disc = n(row.disc);
    return {
      date: day(row.d),
      units: Math.round(n(row.units)),
      net_sales: Math.round(n(row.net_sales)),
      discount_pkr: Math.round(disc),
      discount_pct: gross > 0 ? Math.round((1000 * disc) / gross) / 10 : 0,
    };
  });

  const best_sellers: BestSellerRow[] = (bestRows || []).map((row: Raw) => ({
    cobrand: text(row.cobrand),
    category: text(row.category),
    design_desc: text(row.design_desc),
    units: Math.round(n(row.units)),
    revenue: Math.round(n(row.revenue)),
  }));

  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return { generated: `${iso.slice(0, 10)} ${iso.slice(11, 16)}`, sell_through, daily_sales, best_sellers };
}

async function held() {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}

export async function getSellThroughFeed() {
  const feed = await held();
  return { generated: feed.generated, rows: feed.sell_through };
}

export async function getDailySalesFeed() {
  const feed = await held();
  return { generated: feed.generated, rows: feed.daily_sales };
}

export async function getBestSellersFeed() {
  const feed = await held();
  return { generated: feed.generated, rows: feed.best_sellers };
}
