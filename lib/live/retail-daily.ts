import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";

/**
 * Live retail daily feed - the date-range picker data that used to ship as retail_daily.json (2 MB).
 *
 * Only the parts the app reads are built: per day x store and per day x salesperson x store, plus
 * the salesman name map. The loyalty/redeem columns (rv, rb) stay in the shape at zero so the old
 * consumers keep type-checking, but nothing on the live side asks for them.
 *
 * Carried over from finance-dashboard/tools/refresh_retail.ps1:
 *  - window 540 days (~18 months) so the month/week pickers and the YoY comparison have history;
 *  - retail locations only, minus the non-retail branches (factory, sampling, e-comm...) and gift-card
 *    redemption bills - the same retailExclusion() the reports module already uses;
 *  - s = gross positive net sale, ret = returns rung as Qty<0, net = s - ret (the consumers net it);
 *  - disc = TotalDiscount over sold units, u = SUM(Qty) so free B2G1 units count;
 *  - nc/rc = bills whose captured phone is seen for the first time that day / seen earlier;
 *  - today is INCLUDED and partial, so "Today" works in the picker.
 */

const RD_DAYS = 540;
/**
 * Five minutes, not sixty seconds. This feed is 540 days of per-day x shop and per-day x staff plus a
 * full-history first-seen-phones pass for the new/repeat split, so a cold build costs ~7s. Nothing that
 * reads it (the shop board, the team list, the outlet reports) needs second-level freshness on history
 * that old, and the module cache is shared by every page in the process, so five minutes means at most
 * one slow request in fifty rather than one a minute.
 */
const FRESH_MS = 5 * 60_000;

/** the placeholder names the tills capture instead of a real customer (canonical list). */
const JUNK_SQL =
  "LOWER(cust) NOT IN ('no','na','n/a','n0','nil','000','0','00','xxx','cash','-','.','x','walk','walkin','customer','guest','abc','test') AND LEN(cust)>=3";

export type DailyShopRow = {
  d: string;
  loc: string;
  b: number;
  u: number;
  s: number;
  disc: number;
  ret: number;
  rtb: number;
  rtu: number;
  cap: number;
  rv: number;
  rb: number;
  nc: number;
  rc: number;
};

export type DailyStaffRow = {
  d: string;
  sp: string;
  loc: string;
  b: number;
  u: number;
  s: number;
  disc: number;
  ret: number;
  cap: number;
  rv: number;
  rb: number;
};

export type RetailDaily = {
  generated: string;
  max_date: string;
  shop_day: DailyShopRow[];
  staff_day: DailyStaffRow[];
  staff_names: Record<string, string>;
  note: string;
};

type Raw = Record<string, unknown>;
let namesCache: { at: number; data: Record<string, string> } | null = null;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function int(value: unknown) {
  return Math.round(num(value));
}

function dateStr(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return text(value, 10);
}

function pktStamp() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

async function shopNames(): Promise<Record<string, string>> {
  if (namesCache && Date.now() - namesCache.at < 10 * 60_000) return namesCache.data;
  const names = await loadShopNames(await getPool());
  namesCache = { at: Date.now(), data: names };
  return names;
}

async function build(days: number = RD_DAYS): Promise<RetailDaily> {
  const names = await shopNames();
  const ex = retailExclusion(names);
  const day = `s.BillDate>=DATEADD(DAY,-${days},CAST(GETDATE() AS DATE)) AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))`;

  const shopSales = `
SELECT CONVERT(char(10),s.BillDate,126) d, s.Location loc,
  COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b, CAST(SUM(s.Qty) AS int) u,
  CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
  CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
FROM SalesBI s WHERE ${day}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), s.Location`;

  const shopReturns = `
SELECT CONVERT(char(10),s.BillDate,126) d, s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret,
  COUNT(DISTINCT s.BillNo) rtb, CAST(SUM(ABS(s.Qty)) AS int) rtu
FROM SalesBI s WHERE s.Qty<0 AND ${day}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), s.Location`;

  const shopCustomers = `
WITH norm AS (
  SELECT s.BillNo, s.Location loc, CONVERT(date,s.BillDate) d,
    CASE WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=11 AND LEFT(LTRIM(RTRIM(s.ContactNo)),2)='03' THEN LTRIM(RTRIM(s.ContactNo))
         WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=10 AND LEFT(LTRIM(RTRIM(s.ContactNo)),1)='3'  THEN '0'+LTRIM(RTRIM(s.ContactNo))
         WHEN LEN(LTRIM(RTRIM(s.ContactNo)))=12 AND LEFT(LTRIM(RTRIM(s.ContactNo)),3)='923' THEN '0'+RIGHT(LTRIM(RTRIM(s.ContactNo)),10)
         ELSE NULL END ph
  FROM SalesBI s WHERE s.NetSale>0${ex}
),
firstseen AS ( SELECT ph, MIN(d) fd FROM norm WHERE ph IS NOT NULL GROUP BY ph ),
bills AS ( SELECT n.BillNo, MAX(n.loc) loc, MAX(n.d) d, MAX(n.ph) ph FROM norm n
  WHERE n.d >= DATEADD(DAY,-${days},CAST(GETDATE() AS DATE)) AND n.d < DATEADD(DAY,1,CAST(GETDATE() AS DATE))
  GROUP BY n.BillNo )
SELECT CONVERT(char(10),b.d,126) d, b.loc loc,
  SUM(CASE WHEN b.ph IS NOT NULL AND b.d=fs.fd THEN 1 ELSE 0 END) nc,
  SUM(CASE WHEN b.ph IS NOT NULL AND b.d>fs.fd THEN 1 ELSE 0 END) rc
FROM bills b LEFT JOIN firstseen fs ON fs.ph=b.ph
GROUP BY CONVERT(char(10),b.d,126), b.loc`;

  const staffSales = `
SELECT CONVERT(char(10),s.BillDate,126) d, s.SalesPerson sp, s.Location loc,
  COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b, CAST(SUM(s.Qty) AS int) u,
  CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
  CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
FROM SalesBI s
WHERE s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${day}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), s.SalesPerson, s.Location`;

  const staffReturns = `
SELECT CONVERT(char(10),s.BillDate,126) d, s.SalesPerson sp, s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
FROM SalesBI s
WHERE s.Qty<0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${day}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), s.SalesPerson, s.Location`;

  const staffCapture = `
WITH bl AS (SELECT s.BillNo, MAX(s.Location) loc, MAX(s.SalesPerson) sp,
    CONVERT(char(10),MAX(CASE WHEN s.BillDate<=CAST(GETDATE() AS DATE) THEN s.BillDate END),126) d, LTRIM(RTRIM(MAX(s.Customer))) cust
  FROM SalesBI s
  WHERE s.NetSale>0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${day}${ex}
  GROUP BY s.BillNo)
SELECT d, sp, loc, SUM(CASE WHEN ${JUNK_SQL} THEN 1 ELSE 0 END) cap FROM bl GROUP BY d, sp, loc`;

  // Bills with the customer's name captured, per shop and day: the same rule as staffCapture, but every bill counts,
  // with or without a salesperson (as the old feed did).
  const shopCapture = `
WITH bl AS (SELECT s.BillNo, MAX(s.Location) loc,
    CONVERT(char(10),MAX(CASE WHEN s.BillDate<=CAST(GETDATE() AS DATE) THEN s.BillDate END),126) d, LTRIM(RTRIM(MAX(s.Customer))) cust
  FROM SalesBI s
  WHERE s.NetSale>0 AND ${day}${ex}
  GROUP BY s.BillNo)
SELECT d, loc, SUM(CASE WHEN ${JUNK_SQL} THEN 1 ELSE 0 END) cap FROM bl GROUP BY d, loc`;

  const staffNamesSql = "SELECT Code, Name FROM tblSalesman WHERE ISNULL(Code,'')<>''";

  const sets = await gtechBatch(
    `${shopSales};\n${shopReturns};\n${shopCustomers};\n${staffSales};\n${staffReturns};\n${staffCapture};\n${staffNamesSql};\n${shopCapture}`,
    240_000,
  );
  const [salesRows, returnRows, customerRows, staffRows, staffReturnRows, captureRows, nameRows, shopCaptureRows] = sets;

  const shop = new Map<string, DailyShopRow>();
  const blank = (d: string, loc: string): DailyShopRow => ({
    d, loc, b: 0, u: 0, s: 0, disc: 0, ret: 0, rtb: 0, rtu: 0, cap: 0, rv: 0, rb: 0, nc: 0, rc: 0,
  });
  const shopKey = (d: string, loc: string) => `${d}|${loc}`;

  for (const raw of (salesRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    shop.set(shopKey(d, loc), { ...blank(d, loc), b: int(raw.b), u: int(raw.u), s: int(raw.snet), disc: int(raw.disc) });
  }
  for (const raw of (returnRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    const row = shop.get(shopKey(d, loc)) || blank(d, loc);
    row.ret = int(raw.ret);
    row.rtb = int(raw.rtb);
    row.rtu = int(raw.rtu);
    shop.set(shopKey(d, loc), row);
  }
  for (const raw of (customerRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    const row = shop.get(shopKey(d, loc)) || blank(d, loc);
    row.nc = int(raw.nc);
    row.rc = int(raw.rc);
    shop.set(shopKey(d, loc), row);
  }

  for (const raw of (shopCaptureRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    const row = shop.get(shopKey(d, loc)) || blank(d, loc);
    row.cap = int(raw.cap);
    shop.set(shopKey(d, loc), row);
  }

  const staff = new Map<string, DailyStaffRow>();
  const blankStaff = (d: string, sp: string, loc: string): DailyStaffRow => ({
    d, sp, loc, b: 0, u: 0, s: 0, disc: 0, ret: 0, cap: 0, rv: 0, rb: 0,
  });
  const staffKey = (d: string, sp: string, loc: string) => `${d}|${sp}|${loc}`;

  for (const raw of (staffRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const sp = text(raw.sp, 40);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    staff.set(staffKey(d, sp, loc), { ...blankStaff(d, sp, loc), b: int(raw.b), u: int(raw.u), s: int(raw.snet), disc: int(raw.disc) });
  }
  for (const raw of (staffReturnRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const sp = text(raw.sp, 40);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    const row = staff.get(staffKey(d, sp, loc)) || blankStaff(d, sp, loc);
    row.ret = int(raw.ret);
    staff.set(staffKey(d, sp, loc), row);
  }
  for (const raw of (captureRows || []) as Raw[]) {
    const d = dateStr(raw.d);
    const sp = text(raw.sp, 40);
    const loc = text(raw.loc, 40);
    if (!d || !loc) continue;
    const row = staff.get(staffKey(d, sp, loc)) || blankStaff(d, sp, loc);
    row.cap = int(raw.cap);
    staff.set(staffKey(d, sp, loc), row);
  }

  const staffNames: Record<string, string> = {};
  for (const raw of (nameRows || []) as Raw[]) {
    const code = text(raw.Code, 40);
    if (code) staffNames[code] = text(raw.Name, 80);
  }

  const shopDay = [...shop.values()].sort((a, b) => a.d.localeCompare(b.d) || a.loc.localeCompare(b.loc));
  const staffDay = [...staff.values()].sort(
    (a, b) => a.d.localeCompare(b.d) || a.sp.localeCompare(b.sp) || a.loc.localeCompare(b.loc),
  );

  return {
    generated: pktStamp(),
    max_date: shopDay.length ? shopDay[shopDay.length - 1].d : "",
    shop_day: shopDay,
    staff_day: staffDay,
    staff_names: staffNames,
    note: "Per-day retail feed. shop_day: b bills, u units, s gross positive sales, ret returns, nc new-customer bills, rc repeat-customer bills (walk-in = b-nc-rc). staff_day: b, u, s, ret rung under that code, cap captured bills. Retail locations only, gift-card redemptions excluded. Today is partial.",
  };
}

export async function getRetailDaily(): Promise<RetailDaily> {
  return cached("feed:retail-daily", FRESH_MS / 1000, () => build(RD_DAYS), SERVE_STALE);
}

/**
 * The same feed over a longer window, for the projection engine. It needs back to April 2025 so that the Eid windows
 * of 2025 are measured (the 540-day window above does not reach them). Cached for an hour: it is read once a night.
 */
export async function getRetailDailyWindow(days: number): Promise<RetailDaily> {
  return cached(`feed:retail-daily:${days}`, 3600, () => build(days), SERVE_STALE);
}
