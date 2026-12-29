// Online orders per day as entered in GTech. Retail month reads them inside the sale board's batch; Today reads them here,
// with the same statement, so both show the same online figure for the month.
import { FRESH_MS_1_MIN, SERVE_STALE } from "@/lib/constants";
import type { OnlineDaySales } from "@/lib/types";
import { getPool } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { addDays, monthStart, pktToday } from "@/lib/services/dates";
import { sqlText } from "@/lib/services/sql";

/** From `start` up to (not including) `end`. `extra` is a further condition written in the code, never typed text. */
export function onlineDaysSql(start: string, end: string, extra = "") {
  return `SELECT CONVERT(char(10), BookingDate, 126) d, COUNT(DISTINCT order_id) orders, CAST(SUM(ISNULL(ItemNetSale,0)) AS bigint) net
    FROM tbl_oe_orders
    WHERE BookingDate>=${sqlText(start)} AND BookingDate<${sqlText(end)} ${extra}
    GROUP BY CONVERT(char(10), BookingDate, 126)`;
}

/** This month's online orders by day, today included. */
export async function getOnlineMonth(): Promise<OnlineDaySales[]> {
  const today = pktToday();
  return cached(
    `online-month:${today}`,
    FRESH_MS_1_MIN / 1000,
    async () => {
      const db = await getPool();
      const got = await db.request().query(onlineDaysSql(monthStart(today, 0), addDays(today, 1)));
      return ((got.recordset || []) as Record<string, unknown>[]).map((row) => ({ day: String(row.d).slice(0, 10), orders: Number(row.orders) || 0, net: Number(row.net) || 0 }));
    },
    SERVE_STALE,
  );
}
