import { getPool } from "@/lib/api/gtech";
import { SHOPS, shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;
const SHOP_IN = SHOPS.map((shop) => `'${shop.code}'`).join(",");
function junk(column: string) {
  return `LOWER(${column}) NOT IN ('no','na','n/a','n0','nil','000','0','00','xxx','cash','-','.','x','walk','walkin','customer','guest','abc','test') AND LEN(${column})>=3`;
}
const GIFT = "BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";

export const CUSTOMER_PERIODS = ["today", "yest", "7d", "30d", "60d", "90d", "mtd", "lm", "custom"] as const;
export type CustomerPeriod = (typeof CUSTOMER_PERIODS)[number];

export const CUSTOMER_LABEL: Record<CustomerPeriod, string> = {
  today: "Today",
  yest: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "60d": "Last 60 days",
  "90d": "Last 90 days",
  mtd: "This month",
  lm: "Last month",
  custom: "Custom dates",
};

export type CustomerShop = {
  loc: string;
  name: string;
  bills: number;
  captured: number;
  sales: number;
  redeem: number;
  redeemBills: number;
  fresh: number;
  returning: number;
};

export type CustomerPerson = {
  loc: string;
  shop: string;
  code: string;
  name: string;
  bills: number;
  captured: number;
  redeem: number;
  redeemBills: number;
};

export type RetailCustomers = {
  from: string;
  to: string;
  members: number;
  rupeesPerPoint: number;
  shops: CustomerShop[];
  people: CustomerPerson[];
};

const cache = new Map<string, { at: number; data: RetailCustomers }>();

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthStart(iso: string, shift: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + shift, 1);
  return date.toISOString().slice(0, 10);
}

function isDay(value?: string) {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function readCustomerPeriod(value?: string): CustomerPeriod {
  return (CUSTOMER_PERIODS as readonly string[]).includes(value || "") ? (value as CustomerPeriod) : "30d";
}

export function customerWindow(period: CustomerPeriod, from?: string, to?: string, today = pktToday()) {
  const tomorrow = addDays(today, 1);
  if (period === "today") return { from: today, to: today, end: tomorrow, label: CUSTOMER_LABEL.today };
  if (period === "yest") {
    const day = addDays(today, -1);
    return { from: day, to: day, end: today, label: CUSTOMER_LABEL.yest };
  }
  if (period === "7d") return { from: addDays(today, -6), to: today, end: tomorrow, label: CUSTOMER_LABEL["7d"] };
  if (period === "30d") return { from: addDays(today, -29), to: today, end: tomorrow, label: CUSTOMER_LABEL["30d"] };
  if (period === "60d") return { from: addDays(today, -59), to: today, end: tomorrow, label: CUSTOMER_LABEL["60d"] };
  if (period === "90d") return { from: addDays(today, -89), to: today, end: tomorrow, label: CUSTOMER_LABEL["90d"] };
  if (period === "lm") {
    const start = monthStart(today, -1);
    const end = monthStart(today, 0);
    return { from: start, to: addDays(end, -1), end, label: CUSTOMER_LABEL.lm };
  }
  if (period === "mtd") return { from: monthStart(today, 0), to: today, end: tomorrow, label: CUSTOMER_LABEL.mtd };
  if (!isDay(from) || !isDay(to)) return { error: "Pick a start and an end date." };
  if (from! > to!) return { error: "The end date is before the start." };
  const span = (Date.parse(to! + "T00:00:00Z") - Date.parse(from! + "T00:00:00Z")) / 86400000 + 1;
  if (span > 366) return { error: "Pick a year or less." };
  return { from: from!, to: to!, end: addDays(to!, 1), label: CUSTOMER_LABEL.custom };
}

export async function getRetailCustomers(from: string, end: string): Promise<RetailCustomers> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new Error("bad-range");
  const key = `${from}|${end}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data;

  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    WITH bl AS (
      SELECT s.BillNo,
        MAX(s.Location) loc,
        LTRIM(RTRIM(MAX(ISNULL(s.Customer,'')))) cust,
        SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) net,
        MAX(ISNULL(s.AmountRedeem,0)) rv
      FROM SalesBI s
      WHERE s.BillDate>='${from}' AND s.BillDate<'${end}' AND s.Location IN (${SHOP_IN}) AND s.${GIFT}
      GROUP BY s.BillNo
    )
    SELECT loc,
      SUM(CASE WHEN net>0 THEN 1 ELSE 0 END) bills,
      SUM(CASE WHEN net>0 AND ${junk("cust")} THEN 1 ELSE 0 END) captured,
      CAST(SUM(CASE WHEN net>0 THEN net ELSE 0 END) AS bigint) sales,
      CAST(SUM(rv) AS bigint) redeem,
      SUM(CASE WHEN rv>0 THEN 1 ELSE 0 END) redeemBills
    FROM bl GROUP BY loc;

    WITH bl AS (
      SELECT s.BillNo,
        MAX(s.Location) loc,
        LTRIM(RTRIM(MAX(s.SalesPerson))) sp,
        LTRIM(RTRIM(MAX(ISNULL(s.Customer,'')))) cust,
        SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) net,
        MAX(ISNULL(s.AmountRedeem,0)) rv
      FROM SalesBI s
      WHERE s.BillDate>='${from}' AND s.BillDate<'${end}' AND s.Location IN (${SHOP_IN}) AND s.${GIFT}
        AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>''
      GROUP BY s.BillNo
    )
    SELECT bl.loc, bl.sp, MAX(sm.Name) name,
      SUM(CASE WHEN bl.net>0 THEN 1 ELSE 0 END) bills,
      SUM(CASE WHEN bl.net>0 AND ${junk("bl.cust")} THEN 1 ELSE 0 END) captured,
      CAST(SUM(bl.rv) AS bigint) redeem,
      SUM(CASE WHEN bl.rv>0 THEN 1 ELSE 0 END) redeemBills
    FROM bl
    LEFT JOIN tblSalesman sm ON LTRIM(RTRIM(bl.sp))=LTRIM(RTRIM(sm.Code))
    GROUP BY bl.loc, bl.sp;

    WITH norm AS (
      SELECT s.BillNo, s.Location loc, CONVERT(date, s.BillDate) d,
        CASE
          WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=11 AND LEFT(LTRIM(RTRIM(s.ContactNo)),2)='03' THEN LTRIM(RTRIM(s.ContactNo))
          WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=10 AND LEFT(LTRIM(RTRIM(s.ContactNo)),1)='3' THEN '0'+LTRIM(RTRIM(s.ContactNo))
          WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=12 AND LEFT(LTRIM(RTRIM(s.ContactNo)),3)='923' THEN '0'+RIGHT(LTRIM(RTRIM(s.ContactNo)),10)
          ELSE NULL
        END ph
      FROM SalesBI s
      WHERE s.NetSale>0 AND s.Location IN (${SHOP_IN}) AND s.${GIFT}
    ),
    firstseen AS (SELECT ph, MIN(d) fd FROM norm WHERE ph IS NOT NULL GROUP BY ph),
    bills AS (
      SELECT n.BillNo, MAX(n.loc) loc, MAX(n.d) d, MAX(n.ph) ph
      FROM norm n
      WHERE n.d>='${from}' AND n.d<'${end}'
      GROUP BY n.BillNo
    )
    SELECT b.loc,
      SUM(CASE WHEN b.ph IS NOT NULL AND b.d=fs.fd THEN 1 ELSE 0 END) fresh,
      SUM(CASE WHEN b.ph IS NOT NULL AND b.d>fs.fd THEN 1 ELSE 0 END) returning
    FROM bills b
    LEFT JOIN firstseen fs ON fs.ph=b.ph
    GROUP BY b.loc;

    SELECT COUNT(*) members FROM CustomerLoyaltyWeb WHERE NULLIF(LTRIM(RTRIM(Mobile)),'') IS NOT NULL;
    SELECT TOP 1 ISNULL(RupeesPerPoint,0) rate FROM tblDefaults;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const shops = new Map<string, CustomerShop>();
  for (const row of sets[0] || []) {
    const loc = String(row.loc || "");
    if (!shopByCode(loc)) continue;
    shops.set(loc, {
      loc,
      name: shopByCode(loc)?.name || loc,
      bills: n(row.bills),
      captured: n(row.captured),
      sales: n(row.sales),
      redeem: n(row.redeem),
      redeemBills: n(row.redeemBills),
      fresh: 0,
      returning: 0,
    });
  }
  for (const row of sets[2] || []) {
    const loc = String(row.loc || "");
    if (!shopByCode(loc)) continue;
    const shop = shops.get(loc) || {
      loc,
      name: shopByCode(loc)?.name || loc,
      bills: 0,
      captured: 0,
      sales: 0,
      redeem: 0,
      redeemBills: 0,
      fresh: 0,
      returning: 0,
    };
    shop.fresh = n(row.fresh);
    shop.returning = n(row.returning);
    shops.set(loc, shop);
  }
  const people: CustomerPerson[] = [];
  for (const row of sets[1] || []) {
    const loc = String(row.loc || "");
    const code = String(row.sp || "").trim();
    if (!shopByCode(loc) || !code) continue;
    const bills = n(row.bills);
    const redeem = n(row.redeem);
    if (bills <= 0 && redeem <= 0) continue;
    people.push({
      loc,
      shop: shopByCode(loc)?.name || loc,
      code,
      name: String(row.name || "").trim() || code,
      bills,
      captured: n(row.captured),
      redeem,
      redeemBills: n(row.redeemBills),
    });
  }
  const data: RetailCustomers = {
    from,
    to: addDays(end, -1),
    members: n(sets[3]?.[0]?.members),
    rupeesPerPoint: n(sets[4]?.[0]?.rate),
    shops: [...shops.values()].sort((a, b) => b.bills - a.bills),
    people,
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}
