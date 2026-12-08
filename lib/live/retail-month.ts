import { pktToday } from "@/lib/services/dates";
import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";

const FRESH_MS = 60_000;
const MONTH =
  "s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1) AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))";

export type MonthShop = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  discount: number;
  barcode: number;
  till: number;
  returns: number;
  net: number;
};

export type MonthStaff = {
  code: string;
  name: string;
  loc: string;
  shop: string;
  bills: number;
  units: number;
  discount: number;
  returns: number;
  net: number;
};

export type RetailMonth = {
  month: string;
  through: string;
  generated: string;
  shops: MonthShop[];
  staff: MonthStaff[];
  net: number;
  bills: number;
  units: number;
  discount: number;
  till: number;
  returns: number;
};

type ShopRaw = { loc: string; b: number; u: number; s: number; disc: number; bcd: number; ret: number };
type StaffRaw = { sp: string; loc: string; b: number; u: number; s: number; disc: number; ret: number };

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function dayStr(v: unknown) {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function pktStamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function getRetailMonth(): Promise<RetailMonth> {
  return cached(`retail-month:${pktToday()}`, FRESH_MS / 1000, buildMonth, SERVE_STALE);
}

async function buildMonth(): Promise<RetailMonth> {

  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);

  const batch = await db.request().query(`
    SELECT CONVERT(char(7), CAST(GETDATE() AS DATE), 126) AS m,
           CONVERT(char(10), CAST(GETDATE() AS DATE), 126) AS d;
    SELECT s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.BarcodeDiscount,0) ELSE 0 END) AS bigint) bcd
    FROM SalesBI s WHERE ${MONTH}${ex}
    GROUP BY s.Location;
    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s WHERE s.Qty<0 AND ${MONTH}${ex}
    GROUP BY s.Location;
    SELECT s.SalesPerson sp, s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
    FROM SalesBI s
    WHERE s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${MONTH}${ex}
    GROUP BY s.SalesPerson, s.Location;
    SELECT s.SalesPerson sp, s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Qty<0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>'' AND ${MONTH}${ex}
    GROUP BY s.SalesPerson, s.Location;
    SELECT Code, Name FROM tblSalesman WHERE ISNULL(Code, '')<>'';
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const month = dayStr(sets[0]?.[0]?.m).slice(0, 7);
  const through = dayStr(sets[0]?.[0]?.d);

  const byLoc = new Map<string, ShopRaw>();
  const shop = (loc: string) => {
    if (!byLoc.has(loc)) byLoc.set(loc, { loc, b: 0, u: 0, s: 0, disc: 0, bcd: 0, ret: 0 });
    return byLoc.get(loc)!;
  };
  for (const r of sets[1] || []) {
    const row = shop(String(r.loc));
    row.b = n(r.b);
    row.u = n(r.u);
    row.s = n(r.snet);
    row.disc = n(r.disc);
    row.bcd = n(r.bcd);
  }
  for (const r of sets[2] || []) shop(String(r.loc)).ret = n(r.ret);

  const staffNames: Record<string, string> = {};
  for (const r of sets[5] || []) {
    const code = String(r.Code || "").trim();
    if (code) staffNames[code] = String(r.Name || "").trim();
  }

  const byStaff = new Map<string, StaffRaw>();
  const person = (sp: string, loc: string) => {
    const key = sp + "|" + loc;
    if (!byStaff.has(key)) byStaff.set(key, { sp, loc, b: 0, u: 0, s: 0, disc: 0, ret: 0 });
    return byStaff.get(key)!;
  };
  for (const r of sets[3] || []) {
    const row = person(String(r.sp).trim(), String(r.loc));
    row.b = n(r.b);
    row.u = n(r.u);
    row.s = n(r.snet);
    row.disc = n(r.disc);
  }
  for (const r of sets[4] || []) person(String(r.sp).trim(), String(r.loc)).ret = n(r.ret);

  const shops = [...byLoc.values()]
    .map((r) => ({
      loc: r.loc,
      name: names[r.loc] || r.loc,
      bills: r.b,
      units: r.u,
      gross: r.s,
      discount: r.disc,
      barcode: r.bcd,
      till: Math.max(0, r.disc - r.bcd),
      returns: r.ret,
      net: r.s - r.ret,
    }))
    .sort((a, b) => b.net - a.net);

  const staff = [...byStaff.values()]
    .map((r) => ({
      code: r.sp,
      name: staffNames[r.sp] || r.sp,
      loc: r.loc,
      shop: names[r.loc] || r.loc,
      bills: r.b,
      units: r.u,
      discount: r.disc,
      returns: r.ret,
      net: r.s - r.ret,
    }))
    .sort((a, b) => b.net - a.net);

  const data: RetailMonth = {
    month,
    through,
    generated: pktStamp(),
    shops,
    staff,
    net: shops.reduce((s, r) => s + r.net, 0),
    bills: shops.reduce((s, r) => s + r.bills, 0),
    units: shops.reduce((s, r) => s + r.units, 0),
    discount: shops.reduce((s, r) => s + r.discount, 0),
    till: shops.reduce((s, r) => s + r.till, 0),
    returns: shops.reduce((s, r) => s + r.returns, 0),
  };
  return data;
}
