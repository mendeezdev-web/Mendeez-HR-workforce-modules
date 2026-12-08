import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { DATA_FROM, PACK } from "@/lib/live/retail-reports";
import { sqlText } from "@/lib/services/sql";
import { addDays, pktToday } from "@/lib/services/dates";
import { joinSets, pastDays } from "@/lib/services/history";

/**
 * Per-shop feed for the outlet reports page - the live replacement for the parts of
 * retail_reports.json that page read (hourly, units, categories).
 *
 * The nightly script built all three arrays for every shop at once; a shop page only ever
 * looks at one shop, so each query is filtered to that location and the answers are cached
 * per shop. Same basis as the script (finance-dashboard/tools/refresh_retail_reports.ps1):
 *  - hourly  : by the BILL's tblPosMst.EntryDatetime hour, last 70 days. Not SalesBI.EntryDateTime,
 *              which is a 12-hour clock with no AM/PM (1 = 1 PM, checked 2026-11-07).
 *  - days    : gross positive NetSale and the Qty<0 return value, so the caller can net them;
 *              b = sale bills, disc = TotalDiscount over sold units.
 *  - units   : paid = lines over Rs 1, free = Rs 0-1 lines on units, minus packaging (PACK).
 *  - category: paid qty and NetSale per MasterData category, first non-empty CoBrandName as group.
 *  - billers : distinct salespeople with at least one sale, per month - the staff-count denominator.
 */

const HIST_START = DATA_FROM;
const HOURLY_DAYS = 70;
/**
 * Five minutes, matching the retail daily feed: the history half walks ~18 months of one shop's
 * sale lines, so a cold build costs seconds and the page is read by one manager at a time.
 */
const FRESH_MS = 5 * 60_000;

export type FeedDay = { d: string; s: number; ret: number; b: number; disc: number; pu: number; fu: number };
export type FeedHour = { d: string; h: number; s: number; b: number; pu: number };
export type FeedCat = { d: string; cat: number; qty: number; sales: number };

export type OutletReportFeed = {
  generated: string;
  as_of: string;
  days: FeedDay[];
  hours: FeedHour[];
  cats: FeedCat[];
  categories: string[];
  groups: Record<string, string>;
  billers: Record<string, number>;
  staff_names: Record<string, string>;
};

type Raw = Record<string, unknown>;

function text(value: unknown, max = 120) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function int(value: unknown) {
  return Math.round(num(value));
}

function day(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return text(value, 10).slice(0, 10);
}

function pktStamp() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** tblPosMst.EntryDatetime is stored as the shop's PKT wall clock and the driver reads it as UTC: keep it as stored, no shift */
function edge(value: unknown) {
  if (value instanceof Date) {
    const iso = value.toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return text(value, 20);
}

async function build(shop: string): Promise<OutletReportFeed> {
  const names = await loadShopNames(await getPool());
  const ex = retailExclusion(names);
  const today = pktToday();
  const end = addDays(today, 1);
  const monthStart = `${today.slice(0, 8)}01`;
  const mine = `s.Location=${sqlText(shop)}`;
  // the bills of one shop from `from` up to (not including) `to`
  const span = (from: string, to: string) => `${mine} AND s.BillDate>='${from}' AND s.BillDate<'${to}'`;

  const daysSql = (hist: string) => `
SELECT CONVERT(char(10),s.BillDate,126) d,
  CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
  CAST(SUM(CASE WHEN s.Qty<0 THEN -s.NetSale ELSE 0 END) AS bigint) ret,
  COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
  CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
FROM SalesBI s WHERE ${hist}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126)`;

  const unitsSql = (hist: string) => `
SELECT CONVERT(char(10),s.BillDate,126) d,
  CAST(SUM(CASE WHEN s.NetSale>1 THEN s.Qty ELSE 0 END) AS bigint) pu,
  CAST(SUM(CASE WHEN s.NetSale>=0 AND s.NetSale<=1 AND s.Qty>0 THEN s.Qty ELSE 0 END) AS bigint) fu
FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode=s.Barcode
WHERE ${hist}${ex} AND ${PACK}
GROUP BY CONVERT(char(10),s.BillDate,126)`;

  const hourlySql = (hist: string) => `
SELECT CONVERT(char(10),s.BillDate,126) d, DATEPART(hour,p.EntryDatetime) h,
  CAST(SUM(s.NetSale) AS float) sales,
  COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
  CAST(SUM(CASE WHEN s.NetSale>1 THEN s.Qty ELSE 0 END) AS float) pu
FROM SalesBI s JOIN tblPosMst p ON p.BillNo=s.BillNo
WHERE ${hist} AND p.EntryDatetime IS NOT NULL${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), DATEPART(hour,p.EntryDatetime)`;

  const catSql = (hist: string) => `
SELECT CONVERT(char(10),s.BillDate,126) d, ISNULL(m.CategoryName,'(no category)') cat,
  MIN(ISNULL(m.CoBrandName,'')) grp,
  CAST(SUM(CASE WHEN s.NetSale>1 THEN s.Qty ELSE 0 END) AS float) q,
  CAST(SUM(s.NetSale) AS float) sales
FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode=s.Barcode
WHERE ${hist}${ex}
GROUP BY CONVERT(char(10),s.BillDate,126), ISNULL(m.CategoryName,'(no category)')`;

  const billersSql = (hist: string) => `
SELECT LEFT(CONVERT(char(10),s.BillDate,126),7) m, COUNT(DISTINCT s.SalesPerson) n
FROM SalesBI s
WHERE ${hist} AND s.NetSale>0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>''${ex}
GROUP BY LEFT(CONVERT(char(10),s.BillDate,126),7)`;

  // the data stamp: the last bill rung at ANY retail shop (as the old script did), so a quiet shop's
  // hourly slots are not held as pending just because it has not rung a bill since
  const asOfSql = `
SELECT MAX(p.EntryDatetime) t FROM SalesBI s JOIN tblPosMst p ON p.BillNo=s.BillNo
WHERE s.BillDate>=DATEADD(day,-1,CAST(GETDATE() AS date))${ex}`;

  const namesSql = "SELECT Code, Name FROM tblSalesman WHERE ISNULL(Code,'')<>''";

  // Finished days are read once a day and saved (lib/services/history.ts); each rebuild reads only today. The staff count
  // is distinct per month, so the current month is always read whole on the live side.
  const past = await pastDays(`outlet-report-feed:${shop}`, today, () =>
    gtechBatch(
      [
        daysSql(span(HIST_START, today)),
        unitsSql(span(HIST_START, today)),
        hourlySql(span(addDays(today, -HOURLY_DAYS), today)),
        catSql(span(HIST_START, today)),
        billersSql(span(HIST_START, monthStart)),
      ].join(";\n"),
      240_000,
    ),
  );
  const live = await gtechBatch(
    [
      daysSql(span(today, end)),
      unitsSql(span(today, end)),
      hourlySql(span(today, end)),
      catSql(span(today, end)),
      billersSql(span(monthStart, end)),
      asOfSql,
      namesSql,
    ].join(";\n"),
    120_000,
  );
  const [dayRows, unitRows, hourRows, catRows, billerRows] = joinSets(past, live.slice(0, 5), 5);
  const [asOfRows, nameRows] = [live[5], live[6]];

  const days = new Map<string, FeedDay>();
  for (const raw of (dayRows || []) as Raw[]) {
    const d = day(raw.d);
    if (!d) continue;
    days.set(d, { d, s: int(raw.snet), ret: int(raw.ret), b: int(raw.b), disc: int(raw.disc), pu: 0, fu: 0 });
  }
  for (const raw of (unitRows || []) as Raw[]) {
    const d = day(raw.d);
    if (!d) continue;
    const row = days.get(d) || { d, s: 0, ret: 0, b: 0, disc: 0, pu: 0, fu: 0 };
    row.pu = int(raw.pu);
    row.fu = int(raw.fu);
    days.set(d, row);
  }

  const hours: FeedHour[] = [];
  for (const raw of (hourRows || []) as Raw[]) {
    const d = day(raw.d);
    if (!d) continue;
    hours.push({ d, h: int(raw.h), s: int(raw.sales), b: int(raw.b), pu: int(raw.pu) });
  }
  hours.sort((a, b) => a.d.localeCompare(b.d) || a.h - b.h);

  const labels: string[] = [];
  const index = new Map<string, number>();
  const groups: Record<string, string> = {};
  const cats: FeedCat[] = [];
  for (const raw of (catRows || []) as Raw[]) {
    const d = day(raw.d);
    if (!d) continue;
    const cat = text(raw.cat, 80) || "(no category)";
    let at = index.get(cat);
    if (at == null) {
      at = labels.length;
      index.set(cat, at);
      labels.push(cat);
    }
    const group = text(raw.grp, 60);
    if (group && !groups[cat]) groups[cat] = group;
    const qty = int(raw.q);
    const sales = int(raw.sales);
    if (qty === 0 && sales === 0) continue;
    cats.push({ d, cat: at, qty, sales });
  }

  const billers: Record<string, number> = {};
  for (const raw of (billerRows || []) as Raw[]) {
    const month = text(raw.m, 7);
    if (month) billers[month] = int(raw.n);
  }

  const staffNames: Record<string, string> = {};
  for (const raw of (nameRows || []) as Raw[]) {
    const code = text(raw.Code, 40);
    if (code) staffNames[code] = text(raw.Name, 80);
  }

  const first = (asOfRows || [])[0] as Raw | undefined;

  return {
    generated: pktStamp(),
    as_of: edge(first?.t),
    days: [...days.values()].sort((a, b) => a.d.localeCompare(b.d)),
    hours,
    cats,
    categories: labels,
    groups,
    billers,
    staff_names: staffNames,
  };
}

export async function getOutletReportFeed(shop: string): Promise<OutletReportFeed> {
  return cached(`outlet-report-feed:${shop}`, FRESH_MS / 1000, () => build(shop), SERVE_STALE);
}
