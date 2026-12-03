import { getPool, gtechBatch } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";

/**
 * Planning production plan - the [phase3] slice of finance-dashboard/tools/refresh_planning.ps1,
 * which wrote in_line_production, production_plan, dead_stock and core_lines into
 * data/planning_bootstrap.json and the size x colour make-list into data/cutting_sheet.json.
 *
 * The demand model is the script's: sales are capped by stock, so raw 90-day velocity understates
 * demand for anything that ran out. True demand = the sell rate in the months the design was actually
 * in stock, over 24 months, recency-weighted, peak month dropped. Families (year / -B re-makes) share
 * one history, and the order quantity follows the tiered cover policy (CORE 3.5 / STABLE 3.0 /
 * VOLATILE 2.0 / NEW-TEST 2.0 capped at 300) with the best-quarter sanity cap.
 *
 * Carries cost. Planning only.
 */

const FRESH_MS = 10 * 60_000;
const WINDOW_DAYS = 180;
const ANALYSIS_MONTHS = 24;
const LEAD_MONTHS = 3.5;
const TARGET_COVER_LEGACY = 5.0;
const ST_TARGET_COVER = 3.0;

const SALES =
  "(SELECT BillDate, Location, Barcode, Qty, NetSale, 'retail' AS SaleChannel FROM SalesBI WHERE BillDate <= CAST(GETDATE() AS DATE) UNION ALL SELECT BookingDate AS BillDate, '00100010019' AS Location, SKU AS Barcode, Qty, ISNULL(ItemNetSale,0) AS NetSale, 'ecom' AS SaleChannel FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate <= CAST(GETDATE() AS DATE))";

const MEND =
  "ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.NotForSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags') AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND ISNULL(m.DesignNo,'')<>''";

type Raw = Record<string, unknown>;

export type InLineLine = {
  po_no: string;
  po_date: string;
  age_days: number;
  supplier: string;
  design_no: string;
  design_desc: string;
  cobrand: string;
  category: string;
  colors: number;
  pcs: number;
  received: number;
  remaining: number;
  amount_pkr: number;
};

export type PlanRow = {
  design_no: string;
  design_desc: string;
  family_key: string;
  merged_codes: number;
  cobrand: string;
  category: string;
  peak_month: number;
  demand_monthly: number;
  monthly_velocity: number;
  raw_90d_monthly: number;
  trend_pct: number | null;
  months_in_stock: number;
  on_hand: number;
  on_order: number;
  cover_months: number;
  target_cover_months: number;
  order_tier: string;
  demand_cv: number;
  months_in_stock_12: number;
  qty_capped: boolean;
  cap_best_quarter: number;
  suggested_flat_5mo: number;
  suggested_produce: number;
  asp_pkr: number;
  lost_units_12: number;
  lost_sales_pkr_12: number;
  margin_pct: number;
  gross_profit_potential_pkr: number;
};

export type CuttingDesign = {
  design_desc: string;
  family_key: string;
  merged_codes: number;
  cobrand: string;
  category: string;
  demand_monthly: number;
  suggested_produce: number;
  skus: { color: string; size: string; units_24mo: number; share_pct: number; qty: number }[];
};

export type PlanPack = {
  generated: string;
  window_days: number;
  in_line_production: InLineLine[];
  lost: { months: Record<string, { units: number; by_cat: { cat: string; units: number }[] }>; fixable_share_pct: number | null };
  production_plan: PlanRow[];
  cutting: { refreshed_at: string; source: string; designs: Record<string, CuttingDesign> };
  dead_stock: { design_no: string; design_desc: string; cobrand: string; category: string; units: number; value_pkr: number; dead_skus: number }[];
  dead_value_pkr: number;
  dead_units: number;
  dead_floor_pkr: number;
  dead_off_floor_pkr: number;
  core_lines: { family: string; design_desc: string; category: string; cobrand: string; designs: number; on_hand: number; sold_90d: number; per_mo: number; cover_months: number }[];
  supplier_categories: { supplier: string; category: string; qty: number; last_receipt: string }[];
};

type Pack = { at: number; data: PlanPack };
let cache: Pack | null = null;

function text(value: unknown, max = 120) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function dec1(value: unknown) {
  return Math.round(num(value) * 10) / 10;
}

function dateStr(value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function pktStamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

function monthKeys() {
  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const keys: string[] = [];
  for (let i = ANALYSIS_MONTHS - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys;
}

type Reference = { families: Record<string, string>; discontinue: string[]; nos: string[] };

async function reference(): Promise<Reference> {
  const raw = await readAppConfig<Raw>("planning_reference");
  if (!raw) return { families: {}, discontinue: [], nos: [] };
  return {
    families: raw.families && typeof raw.families === "object" ? raw.families as Record<string, string> : {},
    discontinue: Array.isArray(raw.discontinue) ? (raw.discontinue as unknown[]).map((x) => String(x)) : [],
    nos: Array.isArray(raw.nos) ? (raw.nos as unknown[]).map((x) => String(x)) : [],
  };
}

function familyKey(desc: string, ref: Reference) {
  let name = desc;
  if (ref.families[desc]) name = ref.families[desc];
  let key = name.toLowerCase().trim();
  key = key.replace(/\s*-\s*b$/, "");
  key = key.replace(/\s*-?\s*(20)?2[0-9][a-z]?$/, "");
  key = key.replace(/\s+/g, " ").trim();
  return key || name.toLowerCase().trim();
}

type Demand = {
  demand_monthly: number;
  months_in_stock: number;
  trend_pct: number | null;
  recent_demand: number | null;
  prior_demand: number | null;
  stockout_months_12: number;
  lost_units_12: number;
  lost_by_month: Map<string, number>;
};

function designDemand(sold: Map<string, number> | undefined, recv: Map<string, number> | undefined, onHand: number, keys: string[]): Demand | null {
  if (!sold || sold.size === 0) return null;
  let stock = Math.max(0, onHand);
  const startStock: Record<string, number> = {};
  for (let k = keys.length - 1; k >= 0; k -= 1) {
    const ym = keys[k];
    const s = sold.get(ym) || 0;
    const rc = recv?.get(ym) || 0;
    const prev = Math.max(0, stock + s - rc);
    startStock[ym] = prev;
    stock = prev;
  }
  let first = -1;
  for (let k = 0; k < keys.length; k += 1) {
    const ym = keys[k];
    if ((sold.get(ym) || 0) > 0 || (recv?.get(ym) || 0) > 0) {
      first = k;
      break;
    }
  }
  if (first < 0) return null;
  const svals: number[] = [];
  const wvals: number[] = [];
  const recent: number[] = [];
  const prior: number[] = [];
  const lostByMonth = new Map<string, number>();
  const outMonths: string[] = [];
  let stockouts = 0;
  for (let k = first; k < keys.length; k += 1) {
    const ym = keys[k];
    const s = sold.get(ym) || 0;
    const rc = recv?.get(ym) || 0;
    const monthsAgo = keys.length - 1 - k;
    if (startStock[ym] + rc <= 0) {
      if (monthsAgo < 12) {
        stockouts += 1;
        outMonths.push(ym);
      }
      continue;
    }
    svals.push(s);
    wvals.push(monthsAgo < 12 ? 2 : 1);
    if (monthsAgo < 6) recent.push(s);
    else if (monthsAgo < 12) prior.push(s);
  }
  if (!svals.length) return null;
  if (svals.length >= 4) {
    let peak = 0;
    for (let i = 1; i < svals.length; i += 1) if (svals[i] > svals[peak]) peak = i;
    svals.splice(peak, 1);
    wvals.splice(peak, 1);
  }
  let top = 0;
  let bottom = 0;
  for (let i = 0; i < svals.length; i += 1) {
    top += svals[i] * wvals[i];
    bottom += wvals[i];
  }
  const demand = bottom > 0 ? top / bottom : 0;
  for (const ym of outMonths) lostByMonth.set(ym, demand);
  const avg = (list: number[]) => (list.length ? list.reduce((sum, v) => sum + v, 0) / list.length : null);
  const recentAvg = avg(recent);
  const priorAvg = avg(prior);
  const trend = priorAvg != null && priorAvg > 0 && recentAvg != null
    ? Math.round(((recentAvg - priorAvg) / priorAvg) * 100)
    : null;
  return {
    demand_monthly: demand,
    months_in_stock: svals.length,
    trend_pct: trend,
    recent_demand: recentAvg,
    prior_demand: priorAvg,
    stockout_months_12: stockouts,
    lost_units_12: Math.round(demand * stockouts),
    lost_by_month: lostByMonth,
  };
}

function stdDev(values: number[]) {
  if (values.length < 4) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  if (mean <= 0) return 0;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.round((Math.sqrt(variance) / mean) * 100) / 100;
}

async function build(): Promise<PlanPack> {
  const ref = await reference();
  const keys = monthKeys();
  await getPool();

  const sets = await gtechBatch(
    `SELECT DesignNo, MAX(CoBrandName) cobrand, MAX(CategoryName) category, MAX(DesignDesc) design_desc
FROM MasterData m
WHERE ${MEND}
GROUP BY DesignNo;

WITH ord AS (
  SELECT m.PoNo, m.PoDate, m.Supplier, d.DesignNo, MAX(d.DesignDesc) design_desc, COUNT(DISTINCT d.Color) colors,
         SUM(d.TotalPcs) pcs, SUM(d.NetAmount) amount
  FROM tblPurOrdDesignMst m JOIN tblPurOrdDesignDtl d ON d.PoNo = m.PoNo
  WHERE ISNULL(m.Closed,0)=0 AND ISNULL(m.Cancel,0)=0
    AND m.PoDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE))
  GROUP BY m.PoNo, m.PoDate, m.Supplier, d.DesignNo
),
recvDesign AS (
  SELECT rm.PoNo, rd.DesignNo, SUM(rd.Qty) received
  FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' GROUP BY rm.PoNo, rd.DesignNo
),
recvPo AS (
  SELECT rm.PoNo, SUM(rd.Qty) received
  FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' GROUP BY rm.PoNo
),
ordPo AS ( SELECT PoNo, SUM(pcs) ordered FROM ord GROUP BY PoNo ),
openPo AS ( SELECT op.PoNo FROM ordPo op LEFT JOIN recvPo rp ON rp.PoNo = op.PoNo WHERE ISNULL(rp.received,0) < op.ordered )
SELECT o.PoNo, CONVERT(char(10), o.PoDate, 120) po_date, ISNULL(s.Name,'') supplier_name, o.DesignNo, o.design_desc, o.colors,
       o.pcs, o.amount, ISNULL(rd.received,0) received,
       CASE WHEN o.pcs - ISNULL(rd.received,0) > 0 THEN o.pcs - ISNULL(rd.received,0) ELSE 0 END remaining,
       DATEDIFF(DAY, o.PoDate, CAST(GETDATE() AS DATE)) age_days
FROM ord o
JOIN openPo ON openPo.PoNo = o.PoNo
LEFT JOIN recvDesign rd ON rd.PoNo = o.PoNo AND rd.DesignNo = o.DesignNo
LEFT JOIN tblSupplier s ON s.Code = o.Supplier
ORDER BY o.PoDate DESC, o.PoNo;

SELECT m.DesignNo dn, CONVERT(char(7), s.BillDate, 126) ym, CAST(SUM(s.Qty) AS float) q
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-${ANALYSIS_MONTHS},CAST(GETDATE() AS DATE)) AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.DesignNo,'')<>''
GROUP BY m.DesignNo, CONVERT(char(7), s.BillDate, 126);

SELECT rd.DesignNo dn, CONVERT(char(7), rm.RecDate, 126) ym, CAST(SUM(rd.Qty) AS float) q
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
WHERE rm.ReceiveType = 'Receive' AND rm.RecDate >= DATEADD(MONTH,-${ANALYSIS_MONTHS},CAST(GETDATE() AS DATE)) AND ISNULL(rd.DesignNo,'')<>''
GROUP BY rd.DesignNo, CONVERT(char(7), rm.RecDate, 126);

SELECT m.DesignNo dn, SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) on_hand
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode = f.Barcode
WHERE ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.DesignNo,'') <> ''
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) central
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode = f.Barcode
WHERE f.Location = '00100020001' AND ISNULL(m.DesignNo,'') <> ''
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, SUM(s.Qty) sold_90d
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.DesignNo,'') <> ''
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, SUM(s.Qty) sold_30d
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.DesignNo,'') <> ''
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, CAST(SUM(s.NetSale) AS float) ns, CAST(SUM(s.Qty) AS float) q
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-${ANALYSIS_MONTHS},CAST(GETDATE() AS DATE)) AND ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND ISNULL(m.DesignNo,'') <> '' AND s.Qty > 0
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, CAST(SUM(s.NetSale) AS float) revenue, CAST(SUM(s.Qty*ISNULL(m.PrimeCost,0)) AS float) cost, CAST(SUM(s.Qty) AS float) units
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND s.Qty > 0 AND ${MEND}
GROUP BY m.DesignNo;

SELECT DesignNo dn, AVG(CAST(PrimeCost AS float)) pc FROM MasterData WHERE ISNULL(DesignNo,'')<>'' AND ISNULL(PrimeCost,0)>0 GROUP BY DesignNo;

WITH cm AS (
  SELECT m.CoBrandName cb, MONTH(s.BillDate) mon, SUM(s.Qty) u
  FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
  WHERE s.BillDate >= DATEADD(MONTH,-36,CAST(GETDATE() AS DATE)) AND ISNULL(m.CoBrandName,'') <> 'Shopping Bags' AND s.Qty > 0
  GROUP BY m.CoBrandName, MONTH(s.BillDate)
)
SELECT cb, mon FROM cm c WHERE c.u = (SELECT MAX(u) FROM cm c2 WHERE c2.cb = c.cb);

WITH bal AS (SELECT Barcode, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) b FROM FinishGoodsStockBalance GROUP BY Barcode),
s12 AS (SELECT DISTINCT s.Barcode FROM ${SALES} s WHERE s.BillDate>=DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND s.Qty>0)
SELECT m.DesignNo dn, MAX(m.DesignDesc) design_desc, MAX(m.CoBrandName) cobrand, MAX(m.CategoryName) category,
  CAST(SUM(bal.b) AS int) units, CAST(SUM(bal.b*ISNULL(m.PrimeCost,0)) AS bigint) value_pkr, COUNT(*) dead_skus
FROM bal JOIN MasterData m ON m.Barcode = bal.Barcode
WHERE bal.b > 0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND NOT EXISTS (SELECT 1 FROM s12 WHERE s12.Barcode = bal.Barcode)
GROUP BY m.DesignNo ORDER BY value_pkr DESC;

WITH bal AS (SELECT f.Barcode, f.Location, SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) b FROM FinishGoodsStockBalance f GROUP BY f.Barcode, f.Location),
s12 AS (SELECT DISTINCT s.Barcode FROM ${SALES} s WHERE s.BillDate>=DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND s.Qty>0),
b AS (
  SELECT CASE WHEN UPPER(ISNULL(l.BranchName,''))='FACTORY' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%DEFECT%' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%WAREHOUSE%' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%TWH%' OR UPPER(ISNULL(l.BranchName,'')) IN ('SAMPLING','PHOTOSHOOT','EXHIBITION') THEN 'OFF' ELSE 'FLOOR' END bucket,
    SUM(bal.b*ISNULL(m.PrimeCost,0)) val
  FROM bal JOIN MasterData m ON m.Barcode = bal.Barcode LEFT JOIN LocationBI l ON l.LocationCode = bal.Location
  WHERE bal.b > 0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags')
    AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND NOT EXISTS (SELECT 1 FROM s12 WHERE s12.Barcode = bal.Barcode)
  GROUP BY CASE WHEN UPPER(ISNULL(l.BranchName,''))='FACTORY' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%DEFECT%' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%WAREHOUSE%' OR UPPER(ISNULL(l.BranchName,'')) LIKE '%TWH%' OR UPPER(ISNULL(l.BranchName,'')) IN ('SAMPLING','PHOTOSHOOT','EXHIBITION') THEN 'OFF' ELSE 'FLOOR' END
)
SELECT bucket, CAST(SUM(val) AS bigint) val FROM b GROUP BY bucket;

SELECT ISNULL(s.Name,'?') supplier, ISNULL(md.cat,'?') category, CAST(SUM(rd.Qty) AS int) qty, CONVERT(char(10),MAX(rm.RecDate),120) last_receipt
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
LEFT JOIN tblSupplier s ON s.Code = rm.Supplier
LEFT JOIN (SELECT DesignNo, MAX(CategoryName) cat FROM MasterData GROUP BY DesignNo) md ON md.DesignNo = rd.DesignNo
WHERE rm.ReceiveType = 'Receive' AND rm.RecDate >= DATEADD(DAY, -365, CAST(GETDATE() AS DATE))
GROUP BY ISNULL(s.Name,'?'), ISNULL(md.cat,'?');`,
    300_000,
  );

  const [metaRows, lineRows, soldRows, recvRows, handRows, centralRows, raw90Rows, raw30Rows, nsRows, marginRows, costRows, peakRows, deadRows, deadSplitRows, supplierRows] = sets;

  type Meta = { cobrand: string; category: string; design_desc: string };
  const meta = new Map<string, Meta>();
  for (const raw of (metaRows || []) as Raw[]) {
    const dn = text(raw.DesignNo, 40);
    if (!dn) continue;
    meta.set(dn, { cobrand: text(raw.cobrand, 60), category: text(raw.category, 60), design_desc: text(raw.design_desc, 120) });
  }

  const inLine: InLineLine[] = [];
  const onOrder = new Map<string, number>();
  for (const raw of (lineRows || []) as Raw[]) {
    const dn = text(raw.DesignNo, 40);
    if (!dn) continue;
    const info = meta.get(dn);
    const desc = info?.design_desc || text(raw.design_desc, 120);
    if (/-B\s*$/i.test(desc)) continue; // B-grade: factory outlet only, never produced
    const line: InLineLine = {
      po_no: text(raw.PoNo, 30),
      po_date: dateStr(raw.po_date),
      age_days: whole(raw.age_days),
      supplier: text(raw.supplier_name, 120),
      design_no: dn,
      design_desc: desc,
      cobrand: info?.cobrand || "",
      category: info?.category || "",
      colors: whole(raw.colors),
      pcs: whole(raw.pcs),
      received: whole(raw.received),
      remaining: whole(raw.remaining),
      amount_pkr: whole(raw.amount),
    };
    inLine.push(line);
    onOrder.set(dn, (onOrder.get(dn) || 0) + line.remaining);
  }

  const monthly = (rows: Raw[] | undefined) => {
    const out = new Map<string, Map<string, number>>();
    for (const raw of rows || []) {
      const dn = text(raw.dn, 40);
      if (!dn) continue;
      const found = out.get(dn) || new Map<string, number>();
      const ym = text(raw.ym, 7);
      found.set(ym, (found.get(ym) || 0) + num(raw.q));
      out.set(dn, found);
    }
    return out;
  };
  const soldM = monthly(soldRows as Raw[]);
  const recvM = monthly(recvRows as Raw[]);

  const onHand = new Map<string, number>();
  for (const raw of (handRows || []) as Raw[]) onHand.set(text(raw.dn, 40), num(raw.on_hand));
  const central = new Map<string, number>();
  for (const raw of (centralRows || []) as Raw[]) central.set(text(raw.dn, 40), num(raw.central));
  const raw90 = new Map<string, number>();
  for (const raw of (raw90Rows || []) as Raw[]) raw90.set(text(raw.dn, 40), num(raw.sold_90d));
  const raw30 = new Map<string, number>();
  for (const raw of (raw30Rows || []) as Raw[]) raw30.set(text(raw.dn, 40), num(raw.sold_30d));
  const netSales = new Map<string, { ns: number; q: number }>();
  for (const raw of (nsRows || []) as Raw[]) netSales.set(text(raw.dn, 40), { ns: num(raw.ns), q: num(raw.q) });
  const margin = new Map<string, { revenue: number; cost: number; units: number }>();
  for (const raw of (marginRows || []) as Raw[]) {
    margin.set(text(raw.dn, 40), { revenue: num(raw.revenue), cost: num(raw.cost), units: num(raw.units) });
  }
  const unitCost = new Map<string, number>();
  for (const raw of (costRows || []) as Raw[]) unitCost.set(text(raw.dn, 40), num(raw.pc));
  const peakByCobrand = new Map<string, number>();
  for (const raw of (peakRows || []) as Raw[]) {
    const cb = text(raw.cb, 60);
    if (cb && !peakByCobrand.has(cb)) peakByCobrand.set(cb, whole(raw.mon));
  }

  // ---- families
  const familyOf = new Map<string, string>();
  const members = new Map<string, string[]>();
  for (const [dn, info] of meta) {
    const fk = familyKey(info.design_desc, ref);
    familyOf.set(dn, fk);
    const list = members.get(fk) || [];
    list.push(dn);
    members.set(fk, list);
  }
  const discontinue = new Set(ref.discontinue);
  const nosKeys = new Set(ref.nos.map((desc) => familyKey(desc, ref)));

  const plan: PlanRow[] = [];
  const lostByMonth = new Map<string, Map<string, number>>();
  let lostUnits = 0;
  let lostFixable = 0;
  for (const [fk, list] of members) {
    const fsold = new Map<string, number>();
    const frecv = new Map<string, number>();
    let foh = 0;
    let foo = 0;
    let fraw = 0;
    let bestDn = "";
    let bestRaw = -1;
    for (const dn of list) {
      for (const [ym, q] of soldM.get(dn) || []) fsold.set(ym, (fsold.get(ym) || 0) + q);
      for (const [ym, q] of recvM.get(dn) || []) frecv.set(ym, (frecv.get(ym) || 0) + q);
      foh += onHand.get(dn) || 0;
      foo += onOrder.get(dn) || 0;
      const r90 = raw90.get(dn) || 0;
      fraw += r90;
      if (r90 > bestRaw) {
        bestRaw = r90;
        bestDn = dn;
      }
    }
    if (!fsold.size) continue;
    if (!bestDn) bestDn = list[0];
    const info = meta.get(bestDn);
    const desc = info?.design_desc || bestDn;
    if (discontinue.has(desc)) continue;
    if (/-B\s*$/i.test(desc)) continue;
    const demand = designDemand(fsold, frecv, foh, keys);
    if (!demand || demand.demand_monthly < 5) continue;
    foh = Math.max(0, foh);

    // sales lost to being out of stock, by month and category (the headline the planning page shows)
    const cat = info?.category || "?";
    const anyCentral = list.some((dn) => (central.get(dn) || 0) > 0);
    for (const [ym, units] of demand.lost_by_month) {
      const bucket = lostByMonth.get(ym) || new Map<string, number>();
      bucket.set(cat, (bucket.get(cat) || 0) + units);
      lostByMonth.set(ym, bucket);
      lostUnits += units;
      if (anyCentral) lostFixable += units;
    }

    let ns = 0;
    let qty = 0;
    let rev = 0;
    let cost = 0;
    let units = 0;
    for (const dn of list) {
      ns += netSales.get(dn)?.ns || 0;
      qty += netSales.get(dn)?.q || 0;
      rev += margin.get(dn)?.revenue || 0;
      cost += margin.get(dn)?.cost || 0;
      units += margin.get(dn)?.units || 0;
    }
    const asp = qty > 0 ? ns / qty : 0;
    const lostSales = Math.round(demand.lost_units_12 * asp);

    // tiered cover by track record
    const monthlyValues: number[] = [];
    for (let k = Math.max(0, keys.length - 13); k < keys.length - 1; k += 1) {
      const v = fsold.get(keys[k]) || 0;
      if (v > 0) monthlyValues.push(v);
    }
    const cv = stdDev(monthlyValues);
    const mis = demand.months_in_stock;
    let tier = "STABLE";
    let coverMo = 3.0;
    if (nosKeys.has(fk)) {
      tier = "CORE";
      coverMo = 3.5;
    } else if (mis < 6) {
      tier = "NEW-TEST";
      coverMo = 2.0;
    } else if (cv > 0.5) {
      tier = "VOLATILE";
      coverMo = 2.0;
    }
    let suggest = tier === "NEW-TEST"
      ? Math.ceil(Math.min(demand.demand_monthly * coverMo, 300) - foh - foo)
      : Math.ceil(demand.demand_monthly * (LEAD_MONTHS + coverMo) - foh - foo);
    let best3 = 0;
    for (let k = 0; k <= keys.length - 3; k += 1) {
      let quarter = 0;
      for (let j = k; j < k + 3; j += 1) quarter += fsold.get(keys[j]) || 0;
      if (quarter > best3) best3 = quarter;
    }
    const capQ = Math.ceil(1.25 * best3);
    let capped = false;
    if (tier !== "NEW-TEST" && capQ > 0 && suggest > capQ) {
      suggest = capQ;
      capped = true;
    }
    const flat5 = Math.ceil(demand.demand_monthly * (LEAD_MONTHS + TARGET_COVER_LEGACY) - foh - foo);
    if (suggest < 1) continue;

    const cover = demand.demand_monthly > 0 ? Math.round(((foh + foo) / demand.demand_monthly) * 10) / 10 : 999;
    const marginPct = rev > 0 ? Math.round(((rev - cost) / rev) * 1000) / 10 : 0;
    const unitMargin = units > 0 ? (rev - cost) / units : 0;
    plan.push({
      design_no: bestDn,
      design_desc: desc,
      family_key: fk,
      merged_codes: list.length,
      cobrand: info?.cobrand || "",
      category: info?.category || "",
      peak_month: peakByCobrand.get(info?.cobrand || "") || 0,
      demand_monthly: dec1(demand.demand_monthly),
      monthly_velocity: dec1(demand.demand_monthly),
      raw_90d_monthly: dec1(fraw / 3),
      trend_pct: demand.trend_pct,
      months_in_stock: demand.months_in_stock,
      on_hand: whole(foh),
      on_order: whole(foo),
      cover_months: cover,
      target_cover_months: coverMo,
      order_tier: tier,
      demand_cv: cv,
      months_in_stock_12: Math.min(demand.months_in_stock, 12),
      qty_capped: capped,
      cap_best_quarter: capQ,
      suggested_flat_5mo: Math.max(0, flat5),
      suggested_produce: suggest,
      asp_pkr: whole(asp),
      lost_units_12: demand.lost_units_12,
      lost_sales_pkr_12: lostSales,
      margin_pct: marginPct,
      gross_profit_potential_pkr: Math.round(unitMargin * suggest),
    });
  }
  plan.sort((a, b) => b.suggested_produce - a.suggested_produce || a.design_no.localeCompare(b.design_no));
  const top = plan.slice(0, 150);

  // ---- cutting sheet: split each planned family's quantity by its 24-month size x colour mix
  const planDesigns: string[] = [];
  for (const row of top) for (const dn of members.get(row.family_key) || []) planDesigns.push(dn);
  const uniqueDesigns = [...new Set(planDesigns)];
  const mixRows = uniqueDesigns.length
    ? (await gtechBatch(
      `SELECT m.DesignNo dn, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'(none)') color, ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'(none)') sz, CAST(SUM(s.Qty) AS float) u
FROM ${SALES} s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-${ANALYSIS_MONTHS},CAST(GETDATE() AS DATE)) AND m.DesignNo IN (${uniqueDesigns.map((dn) => `'${dn.replace(/'/g, "''")}'`).join(",")})
GROUP BY m.DesignNo, m.ColorName, m.Sizes;`,
      180_000,
    ))[0] || []
    : [];
  const mix = new Map<string, { color: string; size: string; u: number }[]>();
  for (const raw of mixRows as Raw[]) {
    const dn = text(raw.dn, 40);
    const list = mix.get(dn) || [];
    list.push({ color: text(raw.color, 40), size: text(raw.sz, 16), u: num(raw.u) });
    mix.set(dn, list);
  }
  const cutting: Record<string, CuttingDesign> = {};
  for (const row of top) {
    const agg = new Map<string, number>();
    for (const dn of members.get(row.family_key) || []) {
      for (const item of mix.get(dn) || []) {
        const key = `${item.color}||${item.size}`;
        agg.set(key, (agg.get(key) || 0) + item.u);
      }
    }
    let total = 0;
    for (const value of agg.values()) total += value;
    if (total <= 0) continue;
    const skus = [...agg.entries()].map(([key, units]) => {
      const [color, size] = key.split("||");
      const share = units / total;
      return {
        color,
        size,
        units_24mo: Math.round(units),
        share_pct: Math.round(share * 1000) / 10,
        qty: Math.round(row.suggested_produce * share),
      };
    }).sort((a, b) => b.qty - a.qty);
    cutting[row.design_no] = {
      design_desc: row.design_desc,
      family_key: row.family_key,
      merged_codes: row.merged_codes,
      cobrand: row.cobrand,
      category: row.category,
      demand_monthly: row.demand_monthly,
      suggested_produce: row.suggested_produce,
      skus,
    };
  }

  // ---- dead stock, split into clearable floor vs off-floor
  const dead = ((deadRows || []) as Raw[]).map((raw) => ({
    design_no: text(raw.dn, 40),
    design_desc: text(raw.design_desc, 120),
    cobrand: text(raw.cobrand, 60),
    category: text(raw.category, 60),
    units: whole(raw.units),
    value_pkr: whole(raw.value_pkr),
    dead_skus: whole(raw.dead_skus),
  }));
  const deadValue = dead.reduce((sum, row) => sum + row.value_pkr, 0);
  const deadUnits = dead.reduce((sum, row) => sum + row.units, 0);
  let floor = 0;
  let off = 0;
  for (const raw of (deadSplitRows || []) as Raw[]) {
    if (text(raw.bucket, 8) === "FLOOR") floor = whole(raw.val);
    else off = whole(raw.val);
  }

  // ---- core lines (protected NOS families)
  const core = new Map<string, { designs: number; oh: number; s90: number; desc: string; cat: string; cb: string; top: number }>();
  for (const fk of nosKeys) core.set(fk, { designs: 0, oh: 0, s90: 0, desc: "", cat: "", cb: "", top: -1 });
  for (const [dn, info] of meta) {
    const fk = familyOf.get(dn) || "";
    const found = core.get(fk);
    if (!found) continue;
    const oh = onHand.get(dn) || 0;
    const s90 = raw90.get(dn) || 0;
    if (oh <= 0 && s90 <= 0) continue;
    found.designs += 1;
    found.oh += oh;
    found.s90 += s90;
    if (s90 >= found.top) {
      found.top = s90;
      found.desc = info.design_desc;
      found.cat = info.category;
      found.cb = info.cobrand;
    }
  }
  const coreLines = [...core.entries()].map(([fk, row]) => {
    const vel = row.s90 / 3;
    return {
      family: fk,
      design_desc: row.desc || fk,
      category: row.cat,
      cobrand: row.cb,
      designs: row.designs,
      on_hand: whole(row.oh),
      sold_90d: whole(row.s90),
      per_mo: dec1(vel),
      cover_months: vel > 0 ? Math.round((row.oh / vel) * 10) / 10 : 999,
    };
  }).sort((a, b) => b.sold_90d - a.sold_90d);

  const supplierCategories = ((supplierRows || []) as Raw[]).map((raw) => ({
    supplier: text(raw.supplier, 120),
    category: text(raw.category, 80),
    qty: whole(raw.qty),
    last_receipt: dateStr(raw.last_receipt),
  }));

  return {
    generated: pktStamp(),
    window_days: WINDOW_DAYS,
    in_line_production: inLine,
    lost: {
      months: Object.fromEntries(
        [...lostByMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([ym, bucket]) => [
          ym,
          { units: Math.round([...bucket.values()].reduce((sum, v) => sum + v, 0)), by_cat: [...bucket.entries()].map(([cat, units]) => ({ cat, units: Math.round(units) })) },
        ]),
      ),
      fixable_share_pct: lostUnits > 0 ? Math.round((lostFixable / lostUnits) * 1000) / 10 : null,
    },
    production_plan: top,
    cutting: { refreshed_at: pktStamp(), source: "Size x color mix (24mo sales) x suggested produce", designs: cutting },
    dead_stock: dead.slice(0, 60),
    dead_value_pkr: deadValue,
    dead_units: deadUnits,
    dead_floor_pkr: floor,
    dead_off_floor_pkr: off,
    core_lines: coreLines,
    supplier_categories: supplierCategories,
  };
}

export async function getPlanningPlan(): Promise<PlanPack> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), data: await build() };
  return cache.data;
}
