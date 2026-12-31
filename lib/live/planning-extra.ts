import { CAT_SALES_FEED_SHOPS, EXCL, FRESH_S_30_MIN, PAIR_MIN_BILLS, SERVE_STALE } from "@/lib/constants";
import type { PlanningExtra } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { shapeCorrections, shapePairs } from "@/lib/planning-extra";
import { cached } from "@/lib/services/cache";

/**
 * Two parts of the old Stock Intelligence tab that no other page has: categories on the same shop bill (90 days), and the
 * stock corrections GTech posted at each place (365 days, at selling price without GST). No cost. About a second together.
 */
async function build(): Promise<PlanningExtra> {
  const [pairs, corrections] = await gtechBatch(
    `WITH bills AS (
  SELECT DISTINCT s.Location loc, s.BillNo bill, LTRIM(RTRIM(m.CategoryName)) cat
  FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
  WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND s.Qty > 0 AND s.Location IN ${CAT_SALES_FEED_SHOPS}
    AND ${EXCL} AND ISNULL(m.CategoryName,'') <> ''
)
SELECT x.cat a, y.cat b, COUNT(*) n
FROM bills x JOIN bills y ON y.loc = x.loc AND y.bill = x.bill AND x.cat <= y.cat
GROUP BY x.cat, y.cat HAVING COUNT(*) >= ${PAIR_MIN_BILLS};

SELECT a.Location loc, MAX(LTRIM(RTRIM(ISNULL(l.BranchName,'')))) name,
  SUM(ISNULL(a.ShortQty,0)) short_qty, CAST(SUM(ISNULL(a.ShortAmount,0)) AS float) short_value,
  SUM(ISNULL(a.ExcessQty,0)) over_qty, CAST(SUM(ISNULL(a.ExcessAmount,0)) AS float) over_value,
  CONVERT(char(10), MAX(a.AdjustmentDate), 126) last_date
FROM AdjustmentBi a LEFT JOIN LocationBI l ON l.LocationCode = a.Location
WHERE a.AdjustmentDate >= DATEADD(DAY,-365,CAST(GETDATE() AS DATE))
GROUP BY a.Location;`,
  );
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    pairs: shapePairs(pairs || []),
    corrections: shapeCorrections(corrections || []),
  };
}

/** Throws when GTech cannot be read. */
export async function getPlanningExtra(): Promise<PlanningExtra> {
  return cached("feed:planning-extra", FRESH_S_30_MIN, build, SERVE_STALE);
}
