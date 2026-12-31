import { CAT_SALES_FEED_SHOPS, EXCL, FRESH_S_30_MIN, NO_CATEGORY, SERVE_STALE } from "@/lib/constants";
import type { MonthSalesFeed, MonthSalesRow, OnlineHistory } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { sqlText } from "@/lib/services/sql";

/**
 * Sales by category and month, from January two years ago to today: the port of the old tools/refresh_month_to_month.ps1.
 * The nine shops from SalesBI and online orders from tbl_oe_orders, returns taken off, GST included, packaging and the
 * outside brands left out by the planning desk's own rule (EXCL). A sale whose barcode is not in the item list stays in,
 * under its own name, so the total is the whole total. No cost. The two queries take about a second together.
 */
async function build(): Promise<MonthSalesFeed> {
  const today = pktToday();
  const from = sqlText(`${Number(today.slice(0, 4)) - 2}-01-01`);
  const cat = `ISNULL(NULLIF(LTRIM(RTRIM(m.CategoryName)),''),${sqlText(NO_CATEGORY)})`;
  const [shops, online, orders] = await gtechBatch(
    `SELECT CONVERT(char(7), s.BillDate, 126) ym, ${cat} cat, CAST(SUM(s.NetSale) AS float) net, CAST(SUM(s.Qty) AS float) units
FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= ${from} AND s.BillDate < DATEADD(DAY, 1, ${sqlText(today)}) AND s.Location IN ${CAT_SALES_FEED_SHOPS} AND ${EXCL}
GROUP BY CONVERT(char(7), s.BillDate, 126), ${cat};

SELECT CONVERT(char(7), o.BookingDate, 126) ym, ${cat} cat, CAST(SUM(ISNULL(o.ItemNetSale,0)) AS float) net, CAST(SUM(ISNULL(o.Qty,0)) AS float) units
FROM tbl_oe_orders o LEFT JOIN MasterData m ON m.Barcode = o.SKU
WHERE o.BookingDate >= ${from} AND o.BookingDate < DATEADD(DAY, 1, ${sqlText(today)}) AND ${EXCL}
GROUP BY CONVERT(char(7), o.BookingDate, 126), ${cat};

SELECT CONVERT(char(7), BookingDate, 126) ym, COUNT(DISTINCT order_id) orders
FROM tbl_oe_orders WHERE BookingDate >= ${from} AND BookingDate < DATEADD(DAY, 1, ${sqlText(today)})
GROUP BY CONVERT(char(7), BookingDate, 126);`,
  );

  const rows = new Map<string, MonthSalesRow>();
  const names = new Map<string, string>();
  const row = (raw: Record<string, unknown>) => {
    const ym = String(raw.ym);
    // GTech groups without regard to capitals, so one category can come back as "Beanie" in one month and "beanie" in another
    const low = String(raw.cat).toLowerCase();
    const name = names.get(low) ?? String(raw.cat);
    names.set(low, name);
    const id = `${ym}|${name}`;
    let found = rows.get(id);
    if (!found) rows.set(id, (found = { ym, cat: name, shopNet: 0, shopUnits: 0, onlineNet: 0, onlineUnits: 0 }));
    return found;
  };
  for (const raw of shops || []) Object.assign(row(raw), { shopNet: Number(raw.net) || 0, shopUnits: Number(raw.units) || 0 });
  for (const raw of online || []) Object.assign(row(raw), { onlineNet: Number(raw.net) || 0, onlineUnits: Number(raw.units) || 0 });
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    today,
    rows: [...rows.values()],
    shopMonths: [...new Set((shops || []).map((raw) => String(raw.ym)))].sort(),
    onlineOrders: Object.fromEntries((orders || []).map((raw) => [String(raw.ym), Number(raw.orders) || 0])),
  };
}

/** Throws when GTech cannot be read. `history` is null when Shopify's months could not be read. */
export async function getMonthSales(): Promise<{ feed: MonthSalesFeed; history: OnlineHistory | null }> {
  const [feed, history] = await Promise.all([
    cached("feed:month-to-month", FRESH_S_30_MIN, build, SERVE_STALE),
    readAppConfig<OnlineHistory>("ecom_monthly_history"),
  ]);
  return { feed, history };
}
