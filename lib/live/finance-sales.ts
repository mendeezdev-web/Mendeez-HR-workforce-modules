import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { periodRange, type PeriodKey } from "@/lib/finance/periods";
import { ECOM_LOCATION, shapeCategories, shapeStores, type CategoryRaw, type CategoryRow, type SalesTotals, type StoreRaw, type StoreRow } from "@/lib/finance/sales-shape";

/**
 * Finance sales by store and by category, with cost and ex-GST margin. Finance module only (carries cost).
 *
 * Port of the stores and categories part of finance-dashboard/tools/refresh_extended.ps1:
 *  - sales = SalesBI (retail, net of returns and discounts, GST included) + tbl_oe_orders (e-commerce, actual paid,
 *    by BookingDate, booked to the e-commerce location);
 *  - cost = Qty x MasterData.PrimeCost;
 *  - internal locations excluded by name (TWH Inventory, Sampling, Photoshoot, Exhibition, Factory, Defect Stock);
 *  - GiftKarte bills are included: finance counts them as sales (Ata, 2026-08-11).
 * Changed from the old feed: margin is on ex-GST sales (SalesBI.ExclusiveGst), shops only. See lib/finance/sales-shape.ts.
 */

const FRESH_S = 10 * 60;
export const INTERNAL = "('TWH INVENTORY','SAMPLING','PHOTOSHOOT','EXHIBITION','FACTORY','DEFECT STOCK')";

export const XSALES = `(
  SELECT CAST(BillNo AS varchar(60)) AS BillNo, BillDate, Location, Barcode, Qty, NetSale, ExclusiveGst AS Ex, 1 AS retail
  FROM SalesBI
  UNION ALL
  SELECT 'E' + CAST(order_id AS varchar(58)) AS BillNo, BookingDate AS BillDate, '${ECOM_LOCATION}' AS Location, SKU AS Barcode, Qty,
    ISNULL(ItemNetSale, 0) AS NetSale, CAST(NULL AS float) AS Ex, 0 AS retail
  FROM tbl_oe_orders WHERE BookingDate IS NOT NULL
)`;

export type FinanceSales = {
  generated: string;
  period: { key: PeriodKey; label: string; start: string; end: string };
  totals: SalesTotals;
  stores: StoreRow[];
  categories: CategoryRow[];
};

function sqlDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("bad date");
  return `'${day}'`;
}

async function build(key: PeriodKey): Promise<FinanceSales> {
  const p = periodRange(key);
  const where = `s.BillDate >= ${sqlDate(p.start)} AND s.BillDate < DATEADD(DAY, 1, ${sqlDate(p.end)})
  AND s.Location NOT IN (SELECT LocationCode FROM LocationBI WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName,'')))) IN ${INTERNAL})`;
  await getPool();
  const [stores, cats] = await gtechBatch(
    `SELECT s.Location AS location, MAX(LTRIM(RTRIM(ISNULL(l.BranchName,'')))) AS name,
  COUNT(DISTINCT s.BillNo) AS bills,
  CAST(SUM(s.Qty) AS float) AS units,
  CAST(SUM(s.NetSale) AS float) AS sales,
  CAST(SUM(s.Ex) AS float) AS ex_gst,
  CAST(SUM(s.Qty * ISNULL(m.PrimeCost, 0)) AS float) AS cogs,
  CAST(SUM(CASE WHEN m.Barcode IS NULL THEN s.Qty ELSE 0 END) AS float) AS units_unmatched
FROM ${XSALES} s
LEFT JOIN MasterData m ON s.Barcode = m.Barcode
LEFT JOIN LocationBI l ON l.LocationCode = s.Location
WHERE ${where}
GROUP BY s.Location;

SELECT ISNULL(m.CategoryName, '(unmapped)') AS category,
  COUNT(DISTINCT s.BillNo) AS bills,
  CAST(SUM(s.Qty) AS float) AS units,
  CAST(SUM(s.NetSale) AS float) AS sales,
  CAST(SUM(CASE WHEN s.retail = 1 THEN s.NetSale ELSE 0 END) AS float) AS retail_sales,
  CAST(SUM(CASE WHEN s.retail = 1 THEN s.Ex ELSE 0 END) AS float) AS retail_ex_gst,
  CAST(SUM(CASE WHEN s.retail = 1 THEN s.Qty * ISNULL(m.PrimeCost, 0) ELSE 0 END) AS float) AS retail_cogs
FROM ${XSALES} s
LEFT JOIN MasterData m ON s.Barcode = m.Barcode
WHERE ${where}
GROUP BY ISNULL(m.CategoryName, '(unmapped)');`,
    180_000,
  );
  const shaped = shapeStores((stores || []) as StoreRaw[]);
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    period: { key: p.key, label: p.label, start: p.start, end: p.end },
    totals: shaped.totals,
    stores: shaped.stores,
    categories: shapeCategories((cats || []) as CategoryRaw[]),
  };
}

/** Throws when GTech cannot be read. The cache key carries the period's dates, so a new day starts a new entry. */
export async function getFinanceSales(key: PeriodKey): Promise<FinanceSales> {
  const p = periodRange(key);
  return cached(`feed:finance-sales:${key}:${p.start}:${p.end}`, FRESH_S, () => build(key), SERVE_STALE);
}
