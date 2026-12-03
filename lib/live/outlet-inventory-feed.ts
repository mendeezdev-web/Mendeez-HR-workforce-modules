import { getPool, gtechBatch } from "@/lib/api/gtech";
import { sqlText } from "@/lib/services/sql";

/**
 * Live per-outlet inventory - the port of finance-dashboard/tools/refresh_outlets.ps1, which used to
 * write the 1 MB data/outlets.json the Outlet Manager pages read.
 *
 * Same rules as the script:
 *  - retail outlets only: the non-retail names (factory, sampling...) plus modern-trade partners
 *    (Spar, Hyderi Super, kiosks...) are excluded, because they are not staffed Mendeez outlets;
 *  - non-sellable rows (hangers, fixtures, packaging, mannequins) are dropped by category and name;
 *  - oh = OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold on FinishGoodsStockBalance;
 *  - s30/s90 = units sold at THAT outlet in 30/90 days, from a 120-day pull so last/first sale can
 *    still reach back; arr = days since the FIRST transfer receipt here (true arrival age);
 *  - stage: new (arrived <=45d) beats dead (no sale in 90d) beats fast (>=8/30d) beats medium
 *    (3-7/30d) beats slow. Designs sold in 30d with no stock left become 'restock';
 *  - disc/off/now come LIVE from the till's own promotion tables for THAT store, active today:
 *    a percentage shelf promo ('sale', deepest %) beats 'Buy 2 Get 1 Free' beats 'full price'.
 *    The same failsafe as the script applies - an active promo header with an empty design list is a
 *    query fault, so it throws instead of silently publishing everything as full price.
 * No cost, no margin: managers must not see it.
 */

const FRESH_MS = 10 * 60_000;
const NON_RETAIL = ["TWH INVENTORY", "SAMPLING", "PHOTOSHOOT", "EXHIBITION", "FACTORY", "DEFECT STOCK", "E-COMMERCE"];
const MODERN_TRADE = ["SPAR", "HYDERI SUPER", "KIOSK", "PANDA", "BAGALLERY", "CLICKY", "GIFTKARTE", "BUYZILLA", "SUPER MARKET", "SUPERMARKET"];
const NON_RETAIL_CODES = ["00100010019"];
const NOT_SELLABLE =
  " AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'" +
  " AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery')" +
  " AND m.DesignDesc NOT LIKE '%Hanger%' AND m.DesignDesc NOT LIKE '%Mannequin%' AND m.DesignDesc NOT LIKE '%Fixture%'";
const OH = "f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold";
const SIZE_RANK: Record<string, number> = { XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, XXXL: 7, "2XL": 6, "3XL": 7, "4XL": 8, FREE: 50, F: 50 };

export type InventorySize = { s: string; q: number };
export type InventoryRow = {
  d: string;
  nm: string;
  cat: string;
  bc: string;
  price: number | null;
  now: number | null;
  off: number;
  disc: "sale" | "b2g1" | "full";
  oh: number;
  s30: number;
  s90: number;
  dss: number | null;
  dis: number | null;
  arr: number | null;
  larr: number | null;
  stage: string;
  sz: InventorySize[];
  csz: { c: string; sz: InventorySize[] }[];
};

export type OutletInventoryFeed = {
  generated: string;
  source: string;
  outlets: { code: string; name: string; designs: number; units_on_hand: number; fast: number; slow: number; dead: number; restock: number }[];
  items: Record<string, InventoryRow[]>;
};

type Raw = Record<string, unknown>;
let cache: { at: number; data: OutletInventoryFeed } | null = null;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function pktStamp() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

function sizeKey(size: string) {
  const up = size.trim().toUpperCase();
  if (SIZE_RANK[up]) return SIZE_RANK[up];
  const digits = up.match(/^\d+/);
  return digits ? 100 + Number(digits[0]) : 900;
}

function sizeList(sizes: Map<string, number>): InventorySize[] {
  return [...sizes.entries()]
    .sort((a, b) => sizeKey(a[0]) - sizeKey(b[0]))
    .map(([s, q]) => ({ s, q }));
}

function shopList(names: Record<string, string>) {
  const exclude = new Set(NON_RETAIL_CODES);
  for (const [code, name] of Object.entries(names)) {
    const up = name.trim().toUpperCase();
    if (NON_RETAIL.includes(up) || MODERN_TRADE.some((pattern) => up.includes(pattern))) exclude.add(code);
  }
  return exclude;
}

async function build(): Promise<OutletInventoryFeed> {
  const db = await getPool();
  const locs = await db.request().query("SELECT LocationCode code, BranchName name FROM LocationBI");
  const names: Record<string, string> = {};
  for (const row of (locs.recordset || []) as Raw[]) {
    const code = text(row.code, 40);
    if (code) names[code] = text(row.name, 80);
  }
  const exclude = [...shopList(names)].map((code) => sqlText(code)).join(",");

  const stockSql = `
SELECT f.Location loc, m.DesignNo design, MAX(LTRIM(RTRIM(m.DesignDesc))) nm, MAX(LTRIM(RTRIM(m.CategoryName))) cat,
  CAST(SUM(${OH}) AS int) oh, MAX(f.Barcode) bc, CAST(MAX(TRY_CONVERT(decimal(18,2), m.Price)) AS int) price
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
WHERE f.Location NOT IN (${exclude}) AND ISNULL(m.DesignNo,'')<>''${NOT_SELLABLE}
GROUP BY f.Location, m.DesignNo
HAVING SUM(${OH}) <> 0`;

  const sizeSql = `
SELECT f.Location loc, m.DesignNo design, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-') col, ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'-') sz,
  CAST(SUM(${OH}) AS int) qty
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
WHERE f.Location NOT IN (${exclude}) AND ISNULL(m.DesignNo,'')<>''${NOT_SELLABLE}
GROUP BY f.Location, m.DesignNo, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-'), ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'-')
HAVING SUM(${OH}) > 0`;

  const salesSql = `
SELECT s.Location loc, m.DesignNo design, MAX(LTRIM(RTRIM(m.DesignDesc))) nm,
  CAST(SUM(CASE WHEN s.BillDate>=DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND s.Qty>0 THEN s.Qty ELSE 0 END) AS int) s30,
  CAST(SUM(CASE WHEN s.BillDate>=DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND s.Qty>0 THEN s.Qty ELSE 0 END) AS int) s90,
  CONVERT(char(10),MAX(CASE WHEN s.BillDate<=CAST(GETDATE() AS DATE) THEN s.BillDate END),126) last_sale,
  CONVERT(char(10),MIN(s.BillDate),126) first_sale
FROM SalesBI s JOIN MasterData m ON m.Barcode=s.Barcode
WHERE s.Location NOT IN (${exclude}) AND ISNULL(m.DesignNo,'')<>''
  AND s.BillDate>=DATEADD(DAY,-120,CAST(GETDATE() AS DATE)) AND s.BillDate<=CAST(GETDATE() AS DATE) AND s.Qty>0${NOT_SELLABLE}
GROUP BY s.Location, m.DesignNo`;

  const recvSql = `
SELECT m.LocationTo loc, d.DesignNo design,
  DATEDIFF(DAY, MIN(m.ReceiveDate), CAST(GETDATE() AS DATE)) first_recv_age,
  DATEDIFF(DAY, MAX(m.ReceiveDate), CAST(GETDATE() AS DATE)) last_recv_age
FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo=m.ReceiveNo
WHERE m.LocationTo NOT IN (${exclude}) AND ISNULL(d.DesignNo,'')<>''
GROUP BY m.LocationTo, d.DesignNo`;

  const b2HeaderSql = `
SELECT COUNT(*) n FROM tblPromotionMst m
WHERE m.PromotionType LIKE '%Buy 2 Get 1%'
  AND CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)`;

  const b2DesignSql = `
SELECT DISTINCT LTRIM(RTRIM(l.Location)) loc, LTRIM(RTRIM(d.DesignNo)) dn
FROM tblPromotionMst m
JOIN tblPromotionDesign d ON d.EntryNo=m.EntryNo
JOIN tblPromotionLocation l ON l.EntryNo=m.EntryNo
WHERE m.PromotionType LIKE '%Buy 2 Get 1%'
  AND CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
  AND ISNULL(d.DesignNo,'')<>''`;

  const saleHeaderSql = `
SELECT COUNT(*) n FROM tblPromotionMst m
WHERE m.PromotionType NOT LIKE '%Buy 2 Get 1%'
  AND m.PromotionType NOT LIKE '%Card%' AND m.PromotionType NOT LIKE '%Voucher%' AND m.PromotionType NOT LIKE '%Coupon%' AND m.PromotionType NOT LIKE '%Slip%'
  AND CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
  AND EXISTS (SELECT 1 FROM tblPromotionDesign d WHERE d.EntryNo=m.EntryNo AND TRY_CONVERT(decimal(9,2), d.DiscPer)>0)`;

  const saleDesignSql = `
SELECT LTRIM(RTRIM(l.Location)) loc, LTRIM(RTRIM(d.DesignNo)) dn, MAX(TRY_CONVERT(decimal(9,2), d.DiscPer)) pct
FROM tblPromotionMst m
JOIN tblPromotionDesign d ON d.EntryNo=m.EntryNo
JOIN tblPromotionLocation l ON l.EntryNo=m.EntryNo
WHERE m.PromotionType NOT LIKE '%Buy 2 Get 1%'
  AND m.PromotionType NOT LIKE '%Card%' AND m.PromotionType NOT LIKE '%Voucher%' AND m.PromotionType NOT LIKE '%Coupon%' AND m.PromotionType NOT LIKE '%Slip%'
  AND CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
  AND ISNULL(d.DesignNo,'')<>'' AND TRY_CONVERT(decimal(9,2), d.DiscPer)>0
GROUP BY LTRIM(RTRIM(l.Location)), LTRIM(RTRIM(d.DesignNo))`;

  const sets = await gtechBatch(
    [stockSql, sizeSql, salesSql, recvSql, b2HeaderSql, b2DesignSql, saleHeaderSql, saleDesignSql].join(";\n"),
    240_000,
  );
  const [stockRows, sizeRows, saleRows, recvRows, b2Head, b2Rows, saleHead, pctRows] = sets;

  const activeB2 = num(((b2Head || [])[0] as Raw | undefined)?.n);
  const b2 = new Map<string, Set<string>>();
  for (const raw of (b2Rows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const dn = text(raw.dn, 60).toUpperCase();
    if (!loc || !dn) continue;
    const set = b2.get(loc) || new Set<string>();
    set.add(dn);
    b2.set(loc, set);
  }
  if (activeB2 > 0 && !(b2Rows || []).length) {
    throw new Error("GTech has an active Buy 2 Get 1 promo but returned no designs - not publishing an all-full-price shelf.");
  }

  const activeSale = num(((saleHead || [])[0] as Raw | undefined)?.n);
  const salePct = new Map<string, number>();
  for (const raw of (pctRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const dn = text(raw.dn, 60).toUpperCase();
    if (!loc || !dn) continue;
    const pct = num(raw.pct);
    const key = `${loc}|${dn}`;
    if (pct > (salePct.get(key) || 0)) salePct.set(key, pct);
  }
  if (activeSale > 0 && !(pctRows || []).length) {
    throw new Error("GTech has an active percentage sale but returned no designs - not publishing a shelf that hides it.");
  }

  const sizes = new Map<string, Map<string, number>>();
  const colours = new Map<string, Map<string, Map<string, number>>>();
  for (const raw of (sizeRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    const colour = text(raw.col, 60) || "-";
    const size = text(raw.sz, 20) || "-";
    const qty = Math.round(num(raw.qty));
    if (!loc || !design) continue;
    const key = `${loc}|${design}`;
    const all = sizes.get(key) || new Map<string, number>();
    all.set(size, (all.get(size) || 0) + qty);
    sizes.set(key, all);
    const byColour = colours.get(key) || new Map<string, Map<string, number>>();
    const one = byColour.get(colour) || new Map<string, number>();
    one.set(size, (one.get(size) || 0) + qty);
    byColour.set(colour, one);
    colours.set(key, byColour);
  }

  const sold = new Map<string, Raw>();
  for (const raw of (saleRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    if (loc && design) sold.set(`${loc}|${design}`, raw);
  }

  const receipts = new Map<string, Raw>();
  for (const raw of (recvRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    if (loc && design) receipts.set(`${loc}|${design}`, raw);
  }

  const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const daysSince = (day: string) => {
    if (!day) return null;
    const gap = Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / 86400000);
    return Number.isFinite(gap) ? gap : null;
  };

  const items: Record<string, InventoryRow[]> = {};
  const stocked = new Set<string>();
  for (const raw of (stockRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    if (!loc || !design || !names[loc]) continue;
    const key = `${loc}|${design}`;
    stocked.add(key);
    const hit = sold.get(key);
    const recv = receipts.get(key);
    const s30 = Math.round(num(hit?.s30));
    const s90 = Math.round(num(hit?.s90));
    const arr = recv?.first_recv_age == null ? null : Math.round(num(recv.first_recv_age));
    const price = Math.round(num(raw.price));
    const off = Math.round(salePct.get(`${loc}|${design.toUpperCase()}`) || 0);
    const stage = arr != null && arr <= 45 ? "new" : s90 <= 0 ? "dead" : s30 >= 8 ? "fast" : s30 >= 3 ? "medium" : "slow";
    const byColour = colours.get(key);
    (items[loc] ||= []).push({
      d: design,
      nm: text(raw.nm, 120) || design,
      cat: text(raw.cat, 60),
      bc: text(raw.bc, 40),
      price: price > 0 ? price : null,
      now: price > 0 && off > 0 ? Math.round((price * (100 - off)) / 100) : null,
      off,
      disc: off > 0 ? "sale" : b2.get(loc)?.has(design.toUpperCase()) ? "b2g1" : "full",
      oh: Math.round(num(raw.oh)),
      s30,
      s90,
      dss: hit ? daysSince(text(hit.last_sale, 10)) : null,
      dis: hit ? daysSince(text(hit.first_sale, 10)) : null,
      arr,
      larr: recv?.last_recv_age == null ? null : Math.round(num(recv.last_recv_age)),
      stage,
      sz: sizes.has(key) ? sizeList(sizes.get(key)!) : [],
      csz: byColour && byColour.size > 1 ? [...byColour.entries()].map(([c, list]) => ({ c, sz: sizeList(list) })) : [],
    });
  }

  // designs that sold in the last 30 days and are gone from the shelf - the restock list
  for (const raw of (saleRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    if (!loc || !design || !names[loc]) continue;
    const key = `${loc}|${design}`;
    if (stocked.has(key)) continue;
    const s30 = Math.round(num(raw.s30));
    if (s30 <= 0) continue;
    const recv = receipts.get(key);
    const off = Math.round(salePct.get(`${loc}|${design.toUpperCase()}`) || 0);
    (items[loc] ||= []).push({
      d: design,
      nm: text(raw.nm, 120) || design,
      cat: "",
      bc: "",
      price: null,
      now: null,
      off,
      disc: off > 0 ? "sale" : b2.get(loc)?.has(design.toUpperCase()) ? "b2g1" : "full",
      oh: 0,
      s30,
      s90: Math.round(num(raw.s90)),
      dss: daysSince(text(raw.last_sale, 10)),
      dis: daysSince(text(raw.first_sale, 10)),
      arr: recv?.first_recv_age == null ? null : Math.round(num(recv.first_recv_age)),
      larr: recv?.last_recv_age == null ? null : Math.round(num(recv.last_recv_age)),
      stage: "restock",
      sz: [],
      csz: [],
    });
  }

  const outlets = Object.entries(items)
    .map(([code, rows]) => ({
      code,
      name: names[code] || code,
      designs: rows.length,
      units_on_hand: rows.reduce((sum, row) => sum + row.oh, 0),
      fast: rows.filter((row) => row.stage === "fast").length,
      slow: rows.filter((row) => row.stage === "slow").length,
      dead: rows.filter((row) => row.stage === "dead").length,
      restock: rows.filter((row) => row.stage === "restock").length,
    }))
    .sort((a, b) => b.units_on_hand - a.units_on_hand);

  return {
    generated: pktStamp(),
    source: "GTech FinishGoodsStockBalance + SalesBI (120d) + MasterData + tblPromotionMst",
    outlets,
    items,
  };
}

export async function getOutletInventoryFeed(): Promise<OutletInventoryFeed> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await build();
  cache = { at: Date.now(), data };
  return data;
}
