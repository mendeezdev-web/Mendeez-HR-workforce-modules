import { getPool } from "@/lib/api/gtech";
import { shopTarget, type StaffTarget } from "@/lib/records/outlet-targets";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { shopByCode } from "@/lib/shops";
import { cached, invalidate, SERVE_STALE, TTL } from "@/lib/services/cache";
const GIFT =
  " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%'
  AND m.DesignNo NOT LIKE '%[0-9]B'
  AND ISNULL(m.DesignDesc,'') NOT LIKE '%reject%'
  AND ISNULL(m.DesignDesc,'') NOT LIKE '%-B'
  AND ISNULL(m.DesignDesc,'') NOT LIKE '% B'`;

export type OutletStock = {
  design: string;
  name: string;
  category: string;
  units: number;
  price: number;
  barcode: string;
  image: string | null;
};

export type OutletPerson = {
  code: string;
  name: string;
  bills: number;
  units: number;
  returns: number;
  net: number;
  target: number | null;
};

export type OutletView = {
  code: string;
  name: string;
  month: string;
  through: string;
  generated: string;
  todayNet: number;
  todayBills: number;
  monthNet: number;
  monthBills: number;
  monthUnits: number;
  monthReturns: number;
  target: number | null;
  targetSource: string;
  staffTargets: StaffTarget[];
  team: OutletPerson[];
  stockUnits: number;
  stockDesigns: number;
  stock: OutletStock[];
};

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function dayStr(v: unknown) {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function sameCode(a: string, b: string) {
  return a.replace(/^0+/, "") === b.replace(/^0+/, "");
}

async function photos(barcodes: string[]) {
  const out = new Map<string, string>();
  if (!shopifyConfigured() || !barcodes.length) return out;
  const q = barcodes.map((b) => `barcode:${b}`).join(" OR ");
  try {
    const data = await shopifyGraph<{
      productVariants: { nodes: { barcode?: string | null; product?: { featuredImage?: { url?: string | null } | null } | null }[] };
    }>(
      `query($q: String!) { productVariants(first: 40, query: $q) { nodes { barcode product { featuredImage { url } } } } }`,
      { q },
    );
    for (const node of data.productVariants?.nodes || []) {
      const barcode = String(node.barcode || "").trim();
      const url = node.product?.featuredImage?.url || "";
      if (barcode && url) out.set(barcode, url);
    }
  } catch {
    return out;
  }
  return out;
}

/** One shop's outlet view. Cached for `TTL.stock` (5 min) under `outlet:<code>`, so saves clear it via invalidatePrefix("outlet:"). */
export async function getOutlet(code: string): Promise<OutletView> {
  const shop = shopByCode(code);
  if (!shop) throw new Error("unknown-shop");
  return cached(`outlet:${shop.code}`, TTL.stock, () => loadOutlet(shop.code), SERVE_STALE);
}

async function loadOutlet(code: string): Promise<OutletView> {
  const shop = shopByCode(code);
  if (!shop) throw new Error("unknown-shop");

  const db = await getPool();
  const loc = shop.code;
  const batch = await db.request().query(`
    SELECT CONVERT(char(7), CAST(GETDATE() AS DATE), 126) AS m,
           CONVERT(char(10), CAST(GETDATE() AS DATE), 126) AS d;
    SELECT
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet
    FROM SalesBI s
    WHERE s.Location='${loc}'
      AND s.BillDate>=CAST(GETDATE() AS DATE) AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT};
    SELECT CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Location='${loc}' AND s.Qty<0
      AND s.BillDate>=CAST(GETDATE() AS DATE) AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT};
    SELECT
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet
    FROM SalesBI s
    WHERE s.Location='${loc}'
      AND s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT};
    SELECT CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Location='${loc}' AND s.Qty<0
      AND s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT};
    SELECT s.SalesPerson sp,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) b,
      CAST(SUM(s.Qty) AS int) u,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) snet
    FROM SalesBI s
    WHERE s.Location='${loc}' AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>''
      AND s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT}
    GROUP BY s.SalesPerson;
    SELECT s.SalesPerson sp, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Location='${loc}' AND s.Qty<0 AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson))<>''
      AND s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))${GIFT}
    GROUP BY s.SalesPerson;
    SELECT Code, Name FROM tblSalesman WHERE ISNULL(Code,'')<>'';
    SELECT m.DesignNo design, MAX(LTRIM(RTRIM(m.DesignDesc))) nm, MAX(LTRIM(RTRIM(m.CategoryName))) cat,
      CAST(SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) AS int) oh,
      MAX(f.Barcode) bc, CAST(MAX(TRY_CONVERT(decimal(18,2), m.Price)) AS int) price
    FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE f.Location='${loc}' AND ISNULL(m.DesignNo,'')<>''${SELL}
    GROUP BY m.DesignNo
    HAVING SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) > 0
    ORDER BY oh DESC;
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const month = dayStr(sets[0]?.[0]?.m).slice(0, 7);
  const through = dayStr(sets[0]?.[0]?.d);
  const todayGross = n(sets[1]?.[0]?.snet);
  const todayRet = n(sets[2]?.[0]?.ret);
  const monthGross = n(sets[3]?.[0]?.snet);
  const monthRet = n(sets[4]?.[0]?.ret);
  const names: Record<string, string> = {};
  for (const r of sets[7] || []) {
    const c = String(r.Code || "").trim();
    if (c) names[c] = String(r.Name || "").trim();
  }
  const returns = new Map<string, number>();
  for (const r of sets[6] || []) returns.set(String(r.sp).trim(), n(r.ret));
  const targets = await shopTarget(month, loc);
  const team = (sets[5] || [])
    .map((r) => {
      const code = String(r.sp).trim();
      const roster = targets.staff.find((s) => sameCode(s.code, code));
      return {
        code,
        name: roster?.name || names[code] || code,
        bills: n(r.b),
        units: n(r.u),
        returns: returns.get(code) || 0,
        net: n(r.snet) - (returns.get(code) || 0),
        target: roster?.target || null,
      };
    })
    .sort((a, b) => b.net - a.net);

  const stockRows = (sets[8] || []).map((r) => ({
    design: String(r.design || "").trim(),
    name: String(r.nm || "").trim(),
    category: String(r.cat || "").trim(),
    units: n(r.oh),
    price: n(r.price),
    barcode: String(r.bc || "").trim(),
    image: null as string | null,
  }));
  const pics = await photos(stockRows.slice(0, 24).map((r) => r.barcode).filter(Boolean));
  for (const row of stockRows) row.image = pics.get(row.barcode) || null;

  const data: OutletView = {
    code: loc,
    name: shop.name,
    month,
    through,
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    todayNet: todayGross - todayRet,
    todayBills: n(sets[1]?.[0]?.b),
    monthNet: monthGross - monthRet,
    monthBills: n(sets[3]?.[0]?.b),
    monthUnits: n(sets[3]?.[0]?.u),
    monthReturns: monthRet,
    target: targets.target,
    targetSource: targets.source,
    staffTargets: targets.staff,
    team,
    stockUnits: stockRows.reduce((s, r) => s + r.units, 0),
    stockDesigns: stockRows.length,
    stock: stockRows.slice(0, 60),
  };
  return data;
}

export function clearOutlet(code: string) {
  invalidate(`outlet:${code}`);
}
