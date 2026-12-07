import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { shapeInventory, type InvCategoryRaw, type InvCogsRaw, type InvLocationRaw, type Inventory } from "@/lib/finance/inventory";
import { INTERNAL, XSALES } from "@/lib/live/finance-sales";

/**
 * Inventory at cost and months of cover for finance. Finance module only (carries cost).
 * Stock: StockBarcodeSummary (by category, company total) and FinishGoodsStockBalance (by location), x PrimeCost,
 * as finance-dashboard/tools/refresh_extended.ps1 read them. Cost of goods sold: the same sales basis as
 * /finance/sales (shops + e-commerce, internal locations excluded), Qty x PrimeCost, last 30 and 90 days.
 * Rules in lib/finance/inventory.ts.
 */

const FRESH_S = 30 * 60;
const CAT = "ISNULL(m.CategoryName, '(unmapped)')";

export type FinanceInventory = Inventory & { generated: string };

async function build(): Promise<FinanceInventory> {
  await getPool();
  const [total, cats, cogs, locs] = await gtechBatch(
    `SELECT COUNT(DISTINCT s.Barcode) AS skus
FROM StockBarcodeSummary s WHERE s.BalanceStock > 0;

SELECT ${CAT} AS category, COUNT(DISTINCT s.Barcode) AS skus,
  CAST(SUM(s.BalanceStock) AS float) AS units, CAST(SUM(s.BalanceStock * ISNULL(m.PrimeCost, 0)) AS float) AS value
FROM StockBarcodeSummary s LEFT JOIN MasterData m ON s.Barcode = m.Barcode
WHERE s.BalanceStock > 0
GROUP BY ${CAT};

SELECT ${CAT} AS category,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN s.Qty * ISNULL(m.PrimeCost, 0) ELSE 0 END) AS float) AS cogs30,
  CAST(SUM(s.Qty * ISNULL(m.PrimeCost, 0)) AS float) AS cogs90
FROM ${XSALES} s LEFT JOIN MasterData m ON s.Barcode = m.Barcode
WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND s.BillDate < CAST(GETDATE() AS DATE)
  AND s.Location NOT IN (SELECT LocationCode FROM LocationBI WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName,'')))) IN ${INTERNAL})
GROUP BY ${CAT};

SELECT s.Location AS code, MAX(LTRIM(RTRIM(ISNULL(l.BranchName,'')))) AS name, COUNT(DISTINCT s.Barcode) AS skus,
  CAST(SUM(s.OpQty + s.PurQty + s.StockIn + s.Adjustment - s.NetSales - s.StockOut - s.Hold) AS float) AS units,
  CAST(SUM((s.OpQty + s.PurQty + s.StockIn + s.Adjustment - s.NetSales - s.StockOut - s.Hold) * ISNULL(m.PrimeCost, 0)) AS float) AS value
FROM FinishGoodsStockBalance s
LEFT JOIN MasterData m ON s.Barcode = m.Barcode
LEFT JOIN LocationBI l ON l.LocationCode = s.Location
WHERE (s.OpQty + s.PurQty + s.StockIn + s.Adjustment - s.NetSales - s.StockOut - s.Hold) > 0
GROUP BY s.Location;`,
    180_000,
  );
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    ...shapeInventory((cats || []) as InvCategoryRaw[], (cogs || []) as InvCogsRaw[], (locs || []) as InvLocationRaw[], Math.round(Number(total?.[0]?.skus) || 0)),
  };
}

/** Throws when GTech cannot be read. */
export async function getFinanceInventory(): Promise<FinanceInventory> {
  return cached("feed:finance-inventory", FRESH_S, build, SERVE_STALE);
}
