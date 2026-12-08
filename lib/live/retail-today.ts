import { pktToday } from "@/lib/services/dates";
import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";

const FRESH_MS = 60_000;
const DAY = "s.BillDate>=CAST(GETDATE() AS DATE) AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))";

export type ShopRow = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  returns: number;
  net: number;
};

export type RetailToday = {
  day: string;
  generated: string;
  shops: ShopRow[];
  net: number;
  bills: number;
  units: number;
  returns: number;
};

type Raw = { d: string; loc: string; b: number; u: number; s: number; ret: number };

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

export async function getRetailToday(): Promise<RetailToday> {
  return cached(`retail-today:${pktToday()}`, FRESH_MS / 1000, buildToday, SERVE_STALE);
}

async function buildToday(): Promise<RetailToday> {

  const db = await getPool();
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);

  const batch = await db.request().query(`
    SELECT CONVERT(char(10), CAST(GETDATE() AS DATE), 126) AS d;
    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet
    FROM SalesBI s WHERE ${DAY}${ex}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location;
    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s WHERE s.Qty<0 AND ${DAY}${ex}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location;
  `);

  const sets = batch.recordsets || [];
  const day = dayStr(sets[0]?.[0]?.d);
  const byLoc = new Map<string, Raw>();
  const rowFor = (loc: string) => {
    const key = String(loc);
    if (!byLoc.has(key)) byLoc.set(key, { d: day, loc: key, b: 0, u: 0, s: 0, ret: 0 });
    return byLoc.get(key)!;
  };
  for (const r of sets[1] || []) {
    const row = rowFor(r.loc);
    row.b = n(r.b);
    row.u = n(r.u);
    row.s = n(r.snet);
  }
  for (const r of sets[2] || []) rowFor(r.loc).ret = n(r.ret);

  const shops = [...byLoc.values()]
    .map((r) => ({
      loc: r.loc,
      name: names[r.loc] || r.loc,
      bills: r.b,
      units: r.u,
      gross: r.s,
      returns: r.ret,
      net: r.s - r.ret,
    }))
    .sort((a, b) => b.net - a.net);

  const data: RetailToday = {
    day,
    generated: pktStamp(),
    shops,
    net: shops.reduce((s, r) => s + r.net, 0),
    bills: shops.reduce((s, r) => s + r.bills, 0),
    units: shops.reduce((s, r) => s + r.units, 0),
    returns: shops.reduce((s, r) => s + r.returns, 0),
  };
  return data;
}
