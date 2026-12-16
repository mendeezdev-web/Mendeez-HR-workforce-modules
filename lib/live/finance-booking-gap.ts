import { sqlText } from "@/lib/services/sql";
import { BOOKING_GAP_DAYS, BOOKING_GAP_MONTHS, ECOM_LOCATION, FRESH_S_10_MIN, SERVE_STALE } from "@/lib/constants";
import type { BookingGap, BookingGapRow } from "@/lib/types";
import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

/**
 * The e-commerce booking gap in GTech: what online customers were actually charged (tbl_oe_orders, ItemNetSale, by
 * BookingDate) against what GTech's daily e-commerce entry records (WholeSale at the e-commerce location, which books
 * list price with no discount). Port of the `recon` block of finance-dashboard/tools/refresh_ecom.ps1, plus the same
 * two sums per month. Both sides exclude today, which is partial.
 */

function num(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function row(real: Record<string, unknown> | undefined, rec: Record<string, unknown> | undefined): BookingGapRow {
  const r = Math.round(num(real?.revenue));
  const w = Math.round(num(rec?.v));
  return {
    real: r,
    orders: Math.round(num(real?.orders)),
    discount: Math.round(num(real?.discount)),
    recorded: w,
    bills: Math.round(num(rec?.n)),
    gap: w - r,
    gap_pct: r > 0 ? Math.round((1000 * (w - r)) / r) / 10 : null,
  };
}

async function build(): Promise<BookingGap> {
  await getPool();
  const monthFrom = `DATEADD(MONTH, -${BOOKING_GAP_MONTHS - 1}, DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS DATE)))`;
  const [real30, rec30, realM, recM] = await gtechBatch(
    `SELECT COUNT(DISTINCT order_id) AS orders, CAST(SUM(ISNULL(ItemNetSale,0)) AS float) AS revenue, CAST(SUM(ISNULL(ItemDiscount,0)) AS float) AS discount
FROM tbl_oe_orders WHERE BookingDate >= DATEADD(DAY,-${BOOKING_GAP_DAYS},CAST(GETDATE() AS DATE)) AND BookingDate < CAST(GETDATE() AS DATE);

SELECT CAST(SUM(NetSale) AS float) AS v, COUNT(DISTINCT Bill) AS n
FROM WholeSale WHERE BillDate >= DATEADD(DAY,-${BOOKING_GAP_DAYS},CAST(GETDATE() AS DATE)) AND BillDate < CAST(GETDATE() AS DATE) AND Location=${sqlText(ECOM_LOCATION)};

SELECT CONVERT(char(7), BookingDate, 120) AS m, COUNT(DISTINCT order_id) AS orders, CAST(SUM(ISNULL(ItemNetSale,0)) AS float) AS revenue, CAST(SUM(ISNULL(ItemDiscount,0)) AS float) AS discount
FROM tbl_oe_orders WHERE BookingDate >= ${monthFrom} AND BookingDate < CAST(GETDATE() AS DATE)
GROUP BY CONVERT(char(7), BookingDate, 120);

SELECT CONVERT(char(7), BillDate, 120) AS m, CAST(SUM(NetSale) AS float) AS v, COUNT(DISTINCT Bill) AS n
FROM WholeSale WHERE BillDate >= ${monthFrom} AND BillDate < CAST(GETDATE() AS DATE) AND Location=${sqlText(ECOM_LOCATION)}
GROUP BY CONVERT(char(7), BillDate, 120);`,
    90_000,
  );
  const realBy = new Map((realM || []).map((r) => [String(r.m), r]));
  const recBy = new Map((recM || []).map((r) => [String(r.m), r]));
  const months = [...new Set([...realBy.keys(), ...recBy.keys()])].sort().reverse();
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    window_days: BOOKING_GAP_DAYS,
    last_30d: row(real30?.[0], rec30?.[0]),
    months: months.map((month) => ({ month, ...row(realBy.get(month), recBy.get(month)) })),
  };
}

/** Throws when GTech cannot be read. */
export async function getBookingGap(): Promise<BookingGap> {
  return cached("feed:finance-booking-gap", FRESH_S_10_MIN, build, SERVE_STALE);
}
