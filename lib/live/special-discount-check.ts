// The special discount log against GTech (rules in lib/special-discount-check.ts). Read-only on GTech. Server-only.
import { SHOPS } from "@/lib/constants";
import { getPool } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";
import { sqlText } from "@/lib/services/sql";
import { readLog } from "@/lib/live/special-discount";
import { CHECK_DAYS, STANDARD_DISCOUNT_TYPES, crossCheck, normBill, type CheckResult, type GBill } from "@/lib/special-discount-check";

type Raw = Record<string, unknown>;

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function toBill(r: Raw): GBill {
  return {
    bill: text(r.bill, 40),
    shop: text(r.loc, 20),
    date: text(r.d, 10),
    gross: num(r.gross),
    disc: num(r.disc),
    manual: num(r.manual),
    customer: text(r.customer, 80),
    phone: text(r.phone, 30),
    dtype: text(r.dtype, 60) || "No Discount",
  };
}

// one row per bill: the sale lines summed, the header's customer and discount type beside them
const BILL_COLUMNS = `
  s.BillNo bill, s.Location loc, CONVERT(char(10), MIN(s.BillDate), 126) d,
  CAST(SUM(CASE WHEN s.Qty>0 THEN s.ActPrice*s.Qty ELSE 0 END) AS bigint) gross,
  CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc,
  CAST(MAX(ISNULL(s.ManualDiscPer,0)) AS float) manual,
  MAX(LTRIM(RTRIM(m.Customer))) customer, MAX(LTRIM(RTRIM(m.ContactNo))) phone,
  MAX(ISNULL(NULLIF(LTRIM(RTRIM(m.DiscountType)),''),'No Discount')) dtype`;

/**
 * The check for the shops given (every shop when `codes` is undefined): the last 35 days of GTech bills with an unusual
 * discount type against the log. Kept five minutes; a stale copy is served while one rebuild runs. Throws when GTech does not answer.
 */
export function getSpecialDiscountCheck(codes: string[] | undefined): Promise<CheckResult> {
  const key = `special-discount-check:v1:${codes ? [...codes].sort().join(",") : "all"}:${pktToday()}`;
  return cached(key, 300, () => build(codes), { staleSeconds: 3600 });
}

async function build(codes: string[] | undefined): Promise<CheckResult> {
  const today = pktToday();
  const since = addDays(today, -CHECK_DAYS);
  const shopCodes = (codes ?? SHOPS.map((s) => s.code)).filter((c) => /^\d{11}$/.test(c));
  const { doc } = await readLog();
  const entries = doc.entries.filter((e) => e.date >= since && (!codes || codes.includes(e.shop)));
  if (!shopCodes.length) return { unlogged: [], logged: crossCheck(entries, [], [], today).logged };

  const shopIn = shopCodes.map((c) => sqlText(c)).join(",");
  const types = STANDARD_DISCOUNT_TYPES.map((t) => sqlText(t)).join(",");
  const numbers = [...new Set(entries.map((e) => normBill(e.bill)).filter(Boolean))].slice(0, 300);
  const db = await getPool();
  const request = db.request();
  request.timeout = 60000;
  const batch = await request.query(`
    SELECT ${BILL_COLUMNS}
    FROM SalesBI s JOIN tblPosMst m ON m.BillNo=s.BillNo
    WHERE s.BillDate>=${sqlText(since)} AND s.Location IN (${shopIn})
    GROUP BY s.BillNo, s.Location
    HAVING MAX(ISNULL(NULLIF(LTRIM(RTRIM(m.DiscountType)),''),'No Discount')) NOT IN (${types}) OR MAX(ISNULL(s.ManualDiscPer,0))>0;

    ${
      numbers.length
        ? `SELECT ${BILL_COLUMNS}
    FROM SalesBI s JOIN tblPosMst m ON m.BillNo=s.BillNo
    WHERE UPPER(REPLACE(s.BillNo,' ','')) IN (${numbers.map((n) => sqlText(n)).join(",")})
    GROUP BY s.BillNo, s.Location;`
        : "SELECT 1 AS none WHERE 1=0;"
    }
  `);
  const sets = (batch.recordsets || []) as Raw[][];
  const suspects = (sets[0] || []).map(toBill);
  const lookups = numbers.length ? (sets[1] || []).map(toBill) : [];
  return crossCheck(entries, suspects, lookups, today);
}
