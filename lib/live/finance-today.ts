import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { ECOM_LOCATION } from "@/lib/finance/sales-shape";
import { pktToday } from "@/lib/finance/periods";
import { todayDates, type DailyRow } from "@/lib/finance/today";
import { INTERNAL, XSALES } from "@/lib/live/finance-sales";

/**
 * Data for the finance Today screen, read from GTech in one batch:
 *  - sales per day and channel from the 1st of last month to yesterday (shops from SalesBI, e-commerce from
 *    tbl_oe_orders; GST included, returns netted, GiftKarte bills included; internal locations excluded), the same
 *    basis as /finance/sales;
 *  - cash on delivery with the couriers: port of finance-dashboard/tools/refresh_ecom.ps1. In transit = COD orders
 *    marked Dispatched, booked in the last 21 days (the remittance window). Couriers = dispatched COD, 30 days.
 */

export const COD_WINDOW_DAYS = 21;
const FRESH_S = 5 * 60;

export type FinanceToday = {
  generated: string;
  daily: DailyRow[];
  cod: { in_transit_pkr: number; in_transit_orders: number; last_30d_pkr: number; last_30d_orders: number; prepaid_orders_30d: number; cod_share_pct: number | null };
  couriers: { courier: string; parcels: number; cod_value: number }[];
};

function num(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

const COD_ORDERS = `(payment_method LIKE '%Delivery%' OR CodAmount>0)`;

async function build(): Promise<FinanceToday> {
  const d = todayDates(pktToday());
  await getPool();
  const [daily, codFloat, cod30, prepaid30, couriers] = await gtechBatch(
    `SELECT CONVERT(char(10), s.BillDate, 120) AS d, CASE WHEN s.Location='${ECOM_LOCATION}' THEN 'ecom' ELSE 'retail' END AS ch,
  COUNT(DISTINCT s.BillNo) AS bills, CAST(SUM(s.NetSale) AS float) AS sales
FROM ${XSALES} s
WHERE s.BillDate >= '${d.lmFrom}' AND s.BillDate < '${d.today}'
  AND s.Location NOT IN (SELECT LocationCode FROM LocationBI WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName,'')))) IN ${INTERNAL})
GROUP BY CONVERT(char(10), s.BillDate, 120), CASE WHEN s.Location='${ECOM_LOCATION}' THEN 'ecom' ELSE 'retail' END;

SELECT CAST(SUM(cod) AS float) AS v, COUNT(*) AS n FROM (SELECT order_id, MAX(ISNULL(CodAmount,0)) AS cod FROM tbl_oe_orders
  WHERE status='Dispatched' AND BookingDate >= DATEADD(DAY,-${COD_WINDOW_DAYS},CAST(GETDATE() AS DATE)) AND ${COD_ORDERS} GROUP BY order_id) h WHERE cod>0;

SELECT CAST(SUM(cod) AS float) AS v, COUNT(*) AS n FROM (SELECT order_id, MAX(ISNULL(CodAmount,0)) AS cod FROM tbl_oe_orders
  WHERE BookingDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND ${COD_ORDERS} GROUP BY order_id) h WHERE cod>0;

SELECT COUNT(*) AS n FROM (SELECT order_id FROM tbl_oe_orders
  WHERE BookingDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND NOT (payment_method LIKE '%Delivery%') AND ISNULL(CodAmount,0)=0 GROUP BY order_id) h;

SELECT CourierCompany AS courier, COUNT(*) AS parcels, CAST(SUM(cod) AS float) AS cod_value FROM (SELECT order_id, MAX(CourierCompany) AS CourierCompany, MAX(ISNULL(CodAmount,0)) AS cod
  FROM tbl_oe_orders WHERE status='Dispatched' AND BookingDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND ${COD_ORDERS} GROUP BY order_id) h
GROUP BY CourierCompany;`,
    120_000,
  );
  const c30 = num(cod30?.[0]?.n);
  const pre = num(prepaid30?.[0]?.n);
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    daily: (daily || []).map((r) => ({ d: String(r.d).slice(0, 10), ch: r.ch === "ecom" ? "ecom" : "retail", bills: Math.round(num(r.bills)), sales: num(r.sales) })),
    cod: {
      in_transit_pkr: Math.round(num(codFloat?.[0]?.v)),
      in_transit_orders: Math.round(num(codFloat?.[0]?.n)),
      last_30d_pkr: Math.round(num(cod30?.[0]?.v)),
      last_30d_orders: c30,
      prepaid_orders_30d: pre,
      cod_share_pct: c30 + pre > 0 ? Math.round((1000 * c30) / (c30 + pre)) / 10 : null,
    },
    couriers: (couriers || [])
      .map((r) => ({ courier: String(r.courier ?? "").trim() || "(unmarked)", parcels: Math.round(num(r.parcels)), cod_value: Math.round(num(r.cod_value)) }))
      .sort((a, b) => b.cod_value - a.cod_value),
  };
}

/** Throws when GTech cannot be read. The cache key carries the date, so a new day starts a new entry. */
export async function getFinanceToday(): Promise<FinanceToday> {
  return cached(`feed:finance-today:${pktToday()}`, FRESH_S, build, SERVE_STALE);
}
