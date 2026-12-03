import { getPool, gtechBatch } from "@/lib/api/gtech";

/**
 * Stock explorer - the port of finance-dashboard/tools/refresh_stock_explorer.ps1, which wrote
 * data/stock_explorer.json: "what do we own, everywhere", per (location, barcode) with the FIFO age
 * of the oldest unit still held, 30/90-day velocity at that location, cost, retail and inbound.
 *
 * SCOPE: ALL locations and Mendeez brands only. Non-sellables (packaging, hangers, bags, NotforSale)
 * are INCLUDED but flagged sellable=0 so the UI hides them rather than dropping them. The defect,
 * sampling and consignment holdings are deliberately visible here.
 *
 * CARRIES COST AND PRICE - planning/admin only, never a manager payload.
 *
 * Dictionary-encoded and columnar on purpose: ~20k rows filter client-side far faster than any
 * server round-trip would answer.
 */

const FRESH_MS = 10 * 60_000;
const ECOM = "00100010019";
const FOREIGN = "LTRIM(RTRIM(ISNULL(BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')";

const RETAIL = ["00100010001", "00100010002", "00100010003", "00100010004", "00100010008", "00100010009", "00100010017", "00100010018", "00100010023"];
const CENTRAL = ["00100020001"];
const DEFECT = ["00100020005"];
const ALLOC = ["00100010006", "00100010007"];
const THIRD = ["00100010012", "00100010014"];

export const EXPLORER_COLS = ["loc", "design", "cat", "dept", "cobrand", "colour", "size", "item", "season", "qty", "age", "s30", "s90", "cost", "price", "transit", "bgrade", "sellable", "barcode"] as const;

export type StockExplorer = {
  generated: string;
  scope: string;
  note: string;
  cols: readonly string[];
  dims: {
    loc_code: string[];
    loc_name: string[];
    loc_type: string[];
    loc_city: string[];
    design: string[];
    design_desc: string[];
    cat: string[];
    dept: string[];
    cobrand: string[];
    colour: string[];
    size: string[];
    item: string[];
    season: string[];
  };
  totals: { rows: number; units: number; value_cost: number; value_retail: number; locations: number; designs: number; skipped_no_master: number; skipped_units: number; unnamed_locations: string[] };
  rows: (string | number)[][];
};

type Raw = Record<string, unknown>;

let cache: { at: number; feed: StockExplorer } | null = null;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function raw(value: unknown) {
  return String(value ?? "").trim();
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** GTech yes/no columns arrive as 'Yes'/'No', '1'/'0' or a bit - accept anything that means true */
function flag(value: unknown) {
  return /^(1|y|yes|true|t)$/i.test(String(value ?? "").trim());
}

function locType(code: string) {
  if (RETAIL.includes(code)) return "retail";
  if (CENTRAL.includes(code)) return "central";
  if (code === ECOM) return "ecom";
  if (DEFECT.includes(code)) return "defect";
  if (ALLOC.includes(code)) return "allocated";
  if (THIRD.includes(code)) return "consignment";
  return "other";
}

function dict() {
  const list: string[] = [];
  const index = new Map<string, number>();
  return {
    list,
    idx(value: unknown) {
      const key = String(value ?? "");
      const found = index.get(key);
      if (found != null) return found;
      const next = list.length;
      list.push(key);
      index.set(key, next);
      return next;
    },
  };
}

async function build(): Promise<StockExplorer> {
  await getPool();
  const [balRows, mdRows, locRows, ageRows, velRows, transitRows] = await gtechBatch(
    `SELECT Location loc, Barcode bc, CAST(SUM(OpQty + PurQty + StockIn + Adjustment - NetSales - StockOut - Hold) AS int) qty
FROM FinishGoodsStockBalance
GROUP BY Location, Barcode
HAVING SUM(OpQty + PurQty + StockIn + Adjustment - NetSales - StockOut - Hold) > 0;

SELECT Barcode bc, ISNULL(DesignNo,'') dn, ISNULL(DesignDesc,'') dd, ISNULL(CategoryName,'') cat,
  ISNULL(DepartmentName,'') dept, ISNULL(CoBrandName,'') cb, ISNULL(ColorName,'') col, ISNULL(Sizes,'') sz,
  ISNULL(ItemName,'') itm, ISNULL(SeasonName,'') season,
  CAST(ISNULL(PrimeCost,0) AS float) cost, CAST(ISNULL(Price,0) AS float) price,
  LTRIM(RTRIM(ISNULL(CAST(NotforSale AS varchar(12)),''))) nfs,
  LTRIM(RTRIM(ISNULL(CAST(Rejection  AS varchar(12)),''))) rej
FROM MasterData WHERE ${FOREIGN};

SELECT LocationCode code, ISNULL(BranchName,'') nm, ISNULL(BranchType,'') btype, ISNULL(Shop_City,'') city
FROM LocationBI;

;WITH recv AS (
  SELECT m.LocationTo loc, d.Barcode bc, CAST(m.ReceiveDate AS date) dt, SUM(ISNULL(d.Qty,0)) qty
  FROM tblTransferReceiveDesignMst m
  JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo = m.ReceiveNo
  WHERE ISNULL(d.Barcode,'') <> '' AND m.ReceiveDate IS NOT NULL
  GROUP BY m.LocationTo, d.Barcode, CAST(m.ReceiveDate AS date)
  UNION ALL
  SELECT rm.Location loc, rd.Barcode bc, CAST(rm.RecDate AS date) dt, SUM(ISNULL(rd.Qty,0)) qty
  FROM tblReceiveFinishMst rm
  JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' AND ISNULL(rd.Barcode,'') <> ''
    AND ISNULL(rm.Location,'') <> '' AND rm.RecDate IS NOT NULL
  GROUP BY rm.Location, rd.Barcode, CAST(rm.RecDate AS date)
),
agg AS ( SELECT loc, bc, dt, SUM(qty) qty FROM recv GROUP BY loc, bc, dt ),
oh AS (
  SELECT Location loc, Barcode bc,
         SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) u
  FROM FinishGoodsStockBalance GROUP BY Location, Barcode
  HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) > 0
),
ranked AS (
  SELECT a.loc, a.bc, a.dt, a.qty, o.u,
         SUM(a.qty) OVER (PARTITION BY a.loc, a.bc ORDER BY a.dt DESC ROWS UNBOUNDED PRECEDING) cum
  FROM agg a JOIN oh o ON o.loc = a.loc AND o.bc = a.bc
)
SELECT loc, bc, DATEDIFF(DAY, MIN(dt), CAST(GETDATE() AS DATE)) days_here
FROM ranked
WHERE (cum - qty) < u
GROUP BY loc, bc;

WITH s AS (
  SELECT Location loc, Barcode bc, BillDate dt, Qty q FROM SalesBI
  WHERE BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND Qty > 0
  UNION ALL
  SELECT '${ECOM}' loc, SKU bc, BookingDate dt, Qty q FROM tbl_oe_orders
  WHERE BookingDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE))
    AND BookingDate IS NOT NULL AND Qty > 0
)
SELECT loc, bc,
  CAST(SUM(CASE WHEN dt >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN q ELSE 0 END) AS int) s30,
  CAST(SUM(q) AS int) s90
FROM s GROUP BY loc, bc;

SELECT m.LocationTo loc, d.Barcode bc, CAST(SUM(ISNULL(d.Qty,0)) AS int) q
FROM tblTransferIssueDesignMst m
JOIN tblTransferIssueDesignDtl d ON d.IssueNo = m.IssueNo
LEFT JOIN tblTransferReceiveDesignMst r ON r.RefIssueNo = m.IssueNo
WHERE ISNULL(m.Cancel,0) = 0 AND r.ReceiveNo IS NULL
  AND m.IssueDate >= DATEADD(DAY,-180,CAST(GETDATE() AS DATE))
  AND ISNULL(d.Barcode,'') <> ''
GROUP BY m.LocationTo, d.Barcode`,
    300_000,
  );

  const master = new Map<string, Raw>();
  for (const row of (mdRows || []) as Raw[]) master.set(raw(row.bc), row);

  const locs = new Map<string, Raw>();
  for (const row of (locRows || []) as Raw[]) locs.set(raw(row.code), row);

  const age = new Map<string, number>();
  for (const row of (ageRows || []) as Raw[]) age.set(`${raw(row.loc)}|${raw(row.bc)}`, num(row.days_here));

  const velocity = new Map<string, [number, number]>();
  for (const row of (velRows || []) as Raw[]) velocity.set(`${raw(row.loc)}|${raw(row.bc)}`, [num(row.s30), num(row.s90)]);

  const transit = new Map<string, number>();
  for (const row of (transitRows || []) as Raw[]) transit.set(`${raw(row.loc)}|${raw(row.bc)}`, num(row.q));

  const dLoc = dict();
  const dDn = dict();
  const dCat = dict();
  const dDept = dict();
  const dCb = dict();
  const dCol = dict();
  const dSz = dict();
  const dItm = dict();
  const dSea = dict();

  const rows: (string | number)[][] = [];
  const descByDn = new Map<string, string>();
  let skipNoMaster = 0;
  let skipUnits = 0;
  let totUnits = 0;
  let totCost = 0;
  let totRetail = 0;

  for (const b of (balRows || []) as Raw[]) {
    const loc = raw(b.loc);
    const bc = raw(b.bc);
    const qty = num(b.qty);
    const m = master.get(bc);
    if (!m) {
      skipNoMaster += 1;
      skipUnits += qty;
      continue;
    }
    const key = `${loc}|${bc}`;
    const vel = velocity.get(key) || [0, 0];
    const daysHere = age.get(key) ?? -1; // -1 = unknown, never 0
    const inbound = transit.get(key) || 0;

    const cost = Number(m.cost) || 0;
    const price = Number(m.price) || 0;
    const dn = raw(m.dn);
    const itemName = raw(m.itm);
    const catName = raw(m.cat);
    if (dn && !descByDn.has(dn)) descByDn.set(dn, raw(m.dd));

    /* B-grade: GTech's Rejection flag is authoritative, the trailing-B convention is the fallback */
    let bgrade = 0;
    if (flag(m.rej)) bgrade = 1;
    else if (/B\s*$/.test(dn) || /B\s*$/.test(itemName)) bgrade = 1;

    /* non-sellable: packaging, hangers, bags, or explicitly NotforSale */
    let sellable = 1;
    if (flag(m.nfs)) sellable = 0;
    else if (catName === "Hanger" || catName === "Papper Bags") sellable = 0;
    else if (raw(m.cb) === "Shopping Bags") sellable = 0;
    else if (/hanger|pap+er bag|poly bag/i.test(itemName)) sellable = 0;
    else if (/packag/i.test(catName)) sellable = 0;

    rows.push([
      dLoc.idx(loc),
      dDn.idx(dn),
      dCat.idx(catName),
      dDept.idx(raw(m.dept)),
      dCb.idx(raw(m.cb)),
      dCol.idx(raw(m.col)),
      dSz.idx(raw(m.sz)),
      dItm.idx(itemName),
      dSea.idx(raw(m.season)),
      qty,
      daysHere,
      vel[0],
      vel[1],
      Math.round(cost * 100) / 100,
      Math.round(price * 100) / 100,
      inbound,
      bgrade,
      sellable,
      bc,
    ]);
    totUnits += qty;
    totCost += qty * cost;
    totRetail += qty * price;
  }

  const locName: string[] = [];
  const locTypeList: string[] = [];
  const locCity: string[] = [];
  const unnamed: string[] = [];
  for (const code of dLoc.list) {
    const row = locs.get(code);
    let name = raw(row?.nm);
    const city = raw(row?.city);
    if (!name) {
      name = `UNNAMED (${code})`;
      unnamed.push(code);
    }
    locName.push(name);
    locCity.push(city);
    locTypeList.push(locType(code));
  }

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    generated: iso.toISOString().slice(0, 16).replace("T", " "),
    scope: "ALL locations, Mendeez brands only. Non-sellables (packaging/hangers/bags/NotforSale) INCLUDED but flagged sellable=0 so the UI hides them by default.",
    note: "Raw stock at (location,barcode). qty = OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold (same basis as every other tab). age = FIFO days the OLDEST unit STILL HELD has been at THIS location (-1 = unknown). s30/s90 = gross units sold AT THIS LOCATION. transit = inbound units issued but not yet received. CONTAINS COST AND PRICE - planning/admin only.",
    cols: EXPLORER_COLS,
    dims: {
      loc_code: dLoc.list,
      loc_name: locName,
      loc_type: locTypeList,
      loc_city: locCity,
      design: dDn.list,
      design_desc: dDn.list.map((dn) => descByDn.get(dn) || ""),
      cat: dCat.list,
      dept: dDept.list,
      cobrand: dCb.list,
      colour: dCol.list,
      size: dSz.list,
      item: dItm.list,
      season: dSea.list,
    },
    totals: {
      rows: rows.length,
      units: totUnits,
      value_cost: Math.round(totCost),
      value_retail: Math.round(totRetail),
      locations: dLoc.list.length,
      designs: dDn.list.length,
      skipped_no_master: skipNoMaster,
      skipped_units: skipUnits,
      unnamed_locations: unnamed,
    },
    rows,
  };
}

export async function getStockExplorer(): Promise<StockExplorer> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
