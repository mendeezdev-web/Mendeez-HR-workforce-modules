import { sqlText } from "@/lib/services/sql";
import { DESTOCK_AGE_DAYS, DESTOCK_MIN_12MO, ECOM, EXCL, FACTORY, FILL_MONTHS, FRESH_MS_10_MIN, LANDING, LAUNCH_UNITS, MOVE_CAP, PLAN_RULES, PULL_MIN_AGE_DAYS, PUSH_KEY, REPLENISH_DOS_DAYS, SERVE_STALE, SHOPS, STAGE_ORDER } from "@/lib/constants";
import type { GapRow, MoveFeed, MoveLine, PushDoc, RawRecord, ShopOvercap, ShopRefill, TransferRec } from "@/lib/types";
import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";
import { PLAN_CHECKS, auditPlanLines, formatIssue } from "@/lib/plan-audit";
import { shopByCode } from "@/lib/shops";

/**
 * The movement engine - the port of the distribution half of finance-dashboard/tools/refresh_planning.ps1.
 * Every stage of that script is here, with the same rules and the same numbers:
 *
 *   1 pull-back   a colourway that sold nothing in 90 days at a shop leaves the floor, every size together
 *   2 basics      pajamas, boxer packs and plain tees, per colour and size, from the rate they sell at when stocked
 *   3 shortfall   a proven seller is short, the warehouses are out, another shop holds spare
 *   4 replenish   a selling shop under a month of cover is topped up from the warehouses
 *   5 push        a locked push plan reserves its pieces at the factory
 *   6 refill      deepen an under-stocked seller, broken down to sizes (empty sizes first)
 *   7 launch      a design no shop sells yet goes out as a one-per-size test
 *   8 destock     stuck central stock goes to a shop that sells the product and the size
 *   9 rebalance   a colour dead at one shop goes to a shop that sells the design
 *
 * The stages are worked out in the script's order (replenish, destock, pull-back, refill, basics, rebalance,
 * shortfall, push, sizes, launch) because each one draws on what the earlier ones left: one warehouse ledger, one
 * shop-floor ledger and one room ledger, so no piece is promised twice. At the end identical lines are merged, a shop
 * that would end over its ceiling has its lowest-priority inbound lines held back, and the floors are measured before
 * and after.
 *
 * Pieces and rupees. Planning and warehouse only.
 */

const SHOP_CODES: string[] = SHOPS.map((shop) => shop.code);
const SHOP_SET = new Set(SHOP_CODES);

const IN_LOCS = [...SHOP_CODES, FACTORY, ECOM].map((code) => sqlText(code)).join(",");
const IN_SHOPS = SHOP_CODES.map((code) => sqlText(code)).join(",");

const NONSELL_CAT = /hanger|packag|fixture|mannequin|display|carry bag|stationery|shopping bag|papper|paper bag/i;
const NONSELL_NAME = /papper|paper bag|poly bag|shopping bag|carry bag|hanger|mannequin|fixture|packag/i;
const REJECT = /reject|-rej|\brej\b/i;
const SIZE_ORDER: Record<string, number> = { XXS: 1, XS: 2, S: 3, M: 4, L: 5, XL: 6, XXL: 7, "2XL": 7, XXXL: 8, "3XL": 8, "4XL": 9, "5XL": 10 };
const BASICS_LIKE = "m.ItemName LIKE 'Jersey Pajama%' OR m.ItemName LIKE 'J-Pajama%' OR m.ItemName LIKE 'Jersey Boxer Short%' OR m.ItemName LIKE '%Crew Neck%' OR m.ItemName LIKE '%Henley%' OR m.ItemName LIKE '%V Neck%' OR m.ItemName LIKE '%V-Neck%'";
const SELL_FLAG = `MAX(CASE WHEN m.Barcode IS NOT NULL AND ${EXCL} THEN 1 ELSE 0 END)`;

type Meta = { bc: string; dn: string; desc: string; item: string; cat: string; col: string; size: string; prime: number; sell: boolean };
type Row = Meta & { loc: string; oh: number; u30: number; u45: number; u60: number; u90: number; u365: number; rev30: number };
type Entry = { loc: string; bc: string; onhand: number; taken: number };
type SizeLine = { barcode: string; size: string; colour: string; units: number; from_loc: string; was_gap: boolean; shop_stock: number; floor: boolean };
type RefillItem = ShopRefill["items"][number] & { need_units: number; floor: boolean; lines: SizeLine[] };
type Refill = Omit<ShopRefill, "items"> & { items: RefillItem[]; capacity: number; on_hand: number; pull_back_units: number; opportunity_units: number };
type PullItem = { row: Row; take: number; cwSizes: number; cwOh: number; disposition: string; destName: string };

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function text(value: unknown, max = 80) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function stamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

function placeName(code: string) {
  if (code === FACTORY) return "Central warehouse";
  if (code === ECOM) return "E-commerce";
  return shopByCode(code)?.name || code;
}

function bump(map: Map<string, number>, key: string, by: number) {
  map.set(key, (map.get(key) || 0) + by);
}

function sizeRank(size: string) {
  const key = size.trim().toUpperCase();
  if (SIZE_ORDER[key]) return SIZE_ORDER[key];
  const n = Number.parseInt(key, 10);
  return Number.isFinite(n) ? 100 + n : 900;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

/** The core basics by item name. A variant (printed, ribbed, oversize...), a second or a multi-pack of tees is not one. */
function basicsFamily(item: string) {
  const t = item.trim().toLowerCase();
  if (/reject|printed|\byd\b|ribbed|pocket|mesh|flat knit|f\.knit|mndz|\blt\.|matrix|nordstorm|waffle|distressed|oversize|drop shoulder/.test(t)) return "";
  if (/-b(\s*\(|\s*$)/.test(t)) return "";
  if (/^(jersey pajama|j-pajama)/.test(t)) return "jersey pajama";
  if (/^jersey boxer shorts?/.test(t)) {
    const pack = t.match(/po\d/);
    return pack ? `jersey boxer ${pack[0]}` : "jersey boxer";
  }
  if (/po\d/.test(t)) return "";
  if (/^(t-shirt )?crew neck/.test(t)) return "crew neck tee";
  if (/^(t-shirt )?henley/.test(t)) return "henley tee";
  if (/^(t-shirt )?v[ -]?neck/.test(t)) return "v-neck tee";
  return "";
}

function basicsColour(colour: string) {
  return colour.trim().toLowerCase().replace(/\s+/g, " ").replace(/gray/g, "grey");
}

function isBGrade(meta: Meta | undefined) {
  if (!meta) return false;
  return /\d+B$/.test(meta.dn) || /-B$/i.test(meta.item) || /-B$/i.test(meta.desc) || /-B$/i.test(meta.bc);
}

/** Whole pieces shared pro-rata, the leftovers going to the largest remainders. */
function shareOut<T>(rows: T[], total: number, weight: (row: T) => number) {
  const sum = rows.reduce((acc, row) => acc + weight(row), 0);
  const out = new Map<T, number>();
  const rest: { row: T; frac: number }[] = [];
  let given = 0;
  for (const row of rows) {
    const exact = sum > 0 ? (total * weight(row)) / sum : 0;
    const base = Math.floor(exact);
    out.set(row, base);
    given += base;
    rest.push({ row, frac: exact - base });
  }
  rest.sort((a, b) => b.frac - a.frac);
  for (const entry of rest) {
    if (given >= total) break;
    out.set(entry.row, (out.get(entry.row) || 0) + 1);
    given += 1;
  }
  return out;
}

async function build(): Promise<MoveFeed> {
  const R = PLAN_RULES;
  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const capacityDoc = await readAppConfig<RawRecord>("shop_capacity");
  const capacityFile = capacityDoc || {};
  const capacity = (capacityFile.capacity_units as Record<string, number>) || {};
  const capOf = (code: string) => num(capacity[code]);
  const pushDoc = await readAppConfig<PushDoc>(PUSH_KEY).catch(() => null);
  // Red Table designs (zone R of the sale setup) are the e-commerce channel: the plan never sends them to a shop. A dead
  // Red Table colour is still pulled back off a floor, and a locked push plan is a person's own decision and stands.
  const saleSetup = await readAppConfig<{ zones?: Record<string, unknown> }>("red_november").catch(() => null);
  const redDesigns = new Set(Object.entries(saleSetup?.zones || {}).filter(([, zone]) => zone === "R").map(([design]) => design.trim().toUpperCase()));
  const isRed = (design: string | undefined) => redDesigns.has(String(design || "").trim().toUpperCase());

  const plan = await getPlanningPlan();
  await getPool();
  const [stateRows, salesRows, itemRows, sizeRows, designRows, onlineRows, metaRows, arrivalRows, ageRows, transitRows, basicsRows] = await gtechBatch(
    `SELECT f.Location loc, LTRIM(RTRIM(f.Barcode)) bc,
  CAST(SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) AS int) oh,
  MAX(ISNULL(m.DesignNo,'')) dn, MAX(ISNULL(m.DesignDesc,'')) ddesc, MAX(ISNULL(m.ItemName,'')) item,
  MAX(ISNULL(m.CategoryName,'')) cat, MAX(ISNULL(m.ColorName,'')) col, MAX(ISNULL(m.Sizes,'')) sz,
  MAX(ISNULL(m.PrimeCost,0)) prime, ${SELL_FLAG} sell
FROM FinishGoodsStockBalance f LEFT JOIN MasterData m ON m.Barcode = f.Barcode
WHERE f.Location IN (${IN_LOCS})
GROUP BY f.Location, LTRIM(RTRIM(f.Barcode))
HAVING SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) > 0;

SELECT Location loc, LTRIM(RTRIM(Barcode)) bc,
  CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN ISNULL(Qty,0) ELSE 0 END) AS int) u30,
  CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-45,CAST(GETDATE() AS DATE)) THEN ISNULL(Qty,0) ELSE 0 END) AS int) u45,
  CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-60,CAST(GETDATE() AS DATE)) THEN ISNULL(Qty,0) ELSE 0 END) AS int) u60,
  CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) THEN ISNULL(Qty,0) ELSE 0 END) AS int) u90,
  CAST(SUM(ISNULL(Qty,0)) AS int) u365,
  CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN ISNULL(NetSale,0) ELSE 0 END) AS int) rev30
FROM SalesBI WHERE Location IN (${IN_SHOPS}) AND BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE))
GROUP BY Location, LTRIM(RTRIM(Barcode));

SELECT LTRIM(RTRIM(m.ItemName)) item, s.Location loc, CAST(SUM(CAST(ISNULL(s.Qty,0) AS float)) AS int) u
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.Location IN (${IN_SHOPS}) AND s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND ISNULL(m.ItemName,'')<>''
GROUP BY LTRIM(RTRIM(m.ItemName)), s.Location;

SELECT LTRIM(RTRIM(m.ItemName)) item, LTRIM(RTRIM(ISNULL(m.Sizes,''))) sz, s.Location loc, CAST(SUM(CAST(ISNULL(s.Qty,0) AS float)) AS int) u
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.Location IN (${IN_SHOPS}) AND s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND ISNULL(m.ItemName,'')<>''
GROUP BY LTRIM(RTRIM(m.ItemName)), LTRIM(RTRIM(ISNULL(m.Sizes,''))), s.Location;

SELECT LTRIM(RTRIM(m.DesignNo)) dn,
  DATEDIFF(DAY, MIN(CASE WHEN s.Qty > 0 THEN s.BillDate END), CAST(GETDATE() AS DATE)) age,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN ISNULL(s.Qty,0) ELSE 0 END) AS int) n30,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) THEN ISNULL(s.Qty,0) ELSE 0 END) AS int) n90
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE ISNULL(m.DesignNo,'')<>''
GROUP BY LTRIM(RTRIM(m.DesignNo));

SELECT LTRIM(RTRIM(SKU)) bc,
  CAST(SUM(CASE WHEN BookingDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN ISNULL(Qty,0) ELSE 0 END) AS int) u30,
  CAST(SUM(CAST(ISNULL(Qty,0) AS float)) AS int) u90
FROM tbl_oe_orders WHERE BookingDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND BookingDate IS NOT NULL AND SKU IS NOT NULL
GROUP BY LTRIM(RTRIM(SKU));

SELECT LTRIM(RTRIM(m.Barcode)) bc, MAX(ISNULL(m.DesignNo,'')) dn, MAX(ISNULL(m.DesignDesc,'')) ddesc, MAX(ISNULL(m.ItemName,'')) item,
  MAX(ISNULL(m.CategoryName,'')) cat, MAX(ISNULL(m.ColorName,'')) col, MAX(ISNULL(m.Sizes,'')) sz,
  MAX(ISNULL(m.PrimeCost,0)) prime, ${SELL_FLAG} sell
FROM MasterData m
WHERE m.Barcode IN (SELECT DISTINCT Barcode FROM SalesBI WHERE Location IN (${IN_SHOPS}) AND BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)))
GROUP BY LTRIM(RTRIM(m.Barcode));

SELECT m.LocationTo loc, LTRIM(RTRIM(d.DesignNo)) dn, DATEDIFF(DAY, MIN(m.ReceiveDate), CAST(GETDATE() AS DATE)) age
FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo = m.ReceiveNo
WHERE m.LocationTo IN (${IN_SHOPS}) AND ISNULL(d.DesignNo,'')<>''
GROUP BY m.LocationTo, LTRIM(RTRIM(d.DesignNo));

WITH recv AS (
  SELECT m.LocationTo loc, LTRIM(RTRIM(d.Barcode)) bc, CAST(m.ReceiveDate AS date) dt, SUM(ISNULL(d.Qty,0)) qty
  FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo = m.ReceiveNo
  WHERE ISNULL(d.Barcode,'')<>'' AND m.ReceiveDate IS NOT NULL AND m.LocationTo IN (${IN_LOCS})
  GROUP BY m.LocationTo, LTRIM(RTRIM(d.Barcode)), CAST(m.ReceiveDate AS date)
  UNION ALL
  SELECT rm.Location loc, LTRIM(RTRIM(rd.Barcode)) bc, CAST(rm.RecDate AS date) dt, SUM(ISNULL(rd.Qty,0)) qty
  FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' AND ISNULL(rd.Barcode,'')<>'' AND rm.Location IN (${IN_LOCS}) AND rm.RecDate IS NOT NULL
  GROUP BY rm.Location, LTRIM(RTRIM(rd.Barcode)), CAST(rm.RecDate AS date)
),
agg AS (SELECT loc, bc, dt, SUM(qty) qty FROM recv GROUP BY loc, bc, dt),
oh AS (
  SELECT Location loc, LTRIM(RTRIM(Barcode)) bc, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) u
  FROM FinishGoodsStockBalance WHERE Location IN (${IN_LOCS}) GROUP BY Location, LTRIM(RTRIM(Barcode))
  HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) > 0
),
ranked AS (
  SELECT a.loc, a.bc, a.dt, a.qty, o.u,
    SUM(a.qty) OVER (PARTITION BY a.loc, a.bc ORDER BY a.dt DESC ROWS UNBOUNDED PRECEDING) cum
  FROM agg a JOIN oh o ON o.loc = a.loc AND o.bc = a.bc
)
SELECT r.loc, r.bc, DATEDIFF(DAY, MIN(r.dt), CAST(GETDATE() AS DATE)) days_here
FROM ranked r WHERE (r.cum - r.qty) < r.u
GROUP BY r.loc, r.bc;

WITH recv AS (SELECT DISTINCT RefIssueNo FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL)
SELECT m.LocationTo loc, LTRIM(RTRIM(d.Barcode)) bc, MAX(LTRIM(RTRIM(ISNULL(d.DesignNo,'')))) dn, CAST(SUM(ISNULL(d.Qty,0)) AS int) u
FROM tblTransferIssueDesignMst m JOIN tblTransferIssueDesignDtl d ON d.IssueNo = m.IssueNo
LEFT JOIN recv r ON r.RefIssueNo = m.IssueNo
WHERE ISNULL(m.Cancel,0)<>1 AND r.RefIssueNo IS NULL AND m.IssueDate >= DATEADD(DAY,-365,CAST(GETDATE() AS DATE))
  AND m.LocationTo IN (${IN_SHOPS}) AND ISNULL(d.Barcode,'')<>''
GROUP BY m.LocationTo, LTRIM(RTRIM(d.Barcode)) HAVING SUM(ISNULL(d.Qty,0)) > 0;

SELECT s.Location loc, ISNULL(m.ItemName,'') itm, ISNULL(m.ColorName,'') col, CONVERT(char(7), s.BillDate, 126) ym, CAST(SUM(s.Qty) AS float) u
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-${R.basicsLookbackMonths},CAST(GETDATE() AS DATE)) AND s.Location IN (${IN_SHOPS}) AND (${BASICS_LIKE})
  AND ISNULL(m.NotforSale,0)=0
GROUP BY s.Location, ISNULL(m.ItemName,''), ISNULL(m.ColorName,''), CONVERT(char(7), s.BillDate, 126);`,
    300_000,
  );

  // ------------------------------------------------------------------------------------------------ inputs
  const metaOf = new Map<string, Meta>();
  const readMeta = (raw: RawRecord): Meta => ({
    bc: text(raw.bc, 40),
    dn: text(raw.dn, 40),
    desc: text(raw.ddesc, 80),
    item: String(raw.item ?? "").trim(),
    cat: String(raw.cat ?? "").trim(),
    col: String(raw.col ?? "").trim(),
    size: String(raw.sz ?? "").trim(),
    prime: num(raw.prime),
    sell: num(raw.sell) > 0,
  });

  // one row per place and barcode: everything in stock, plus everything a shop sold in the year and has run out of
  const rowAt = new Map<string, Row>();
  const state: Row[] = [];
  const putRow = (loc: string, meta: Meta, oh: number) => {
    const row: Row = { ...meta, loc, oh, u30: 0, u45: 0, u60: 0, u90: 0, u365: 0, rev30: 0 };
    rowAt.set(`${loc}|${meta.bc}`, row);
    state.push(row);
    return row;
  };
  for (const raw of (stateRows || []) as RawRecord[]) {
    const meta = readMeta(raw);
    const loc = text(raw.loc, 20);
    const oh = whole(raw.oh);
    if (!loc || !meta.bc || oh <= 0) continue;
    if (!metaOf.has(meta.bc)) metaOf.set(meta.bc, meta);
    putRow(loc, metaOf.get(meta.bc) as Meta, oh);
  }
  for (const raw of (metaRows || []) as RawRecord[]) {
    const meta = readMeta(raw);
    if (meta.bc && !metaOf.has(meta.bc)) metaOf.set(meta.bc, meta);
  }
  for (const raw of (salesRows || []) as RawRecord[]) {
    const loc = text(raw.loc, 20);
    const bc = text(raw.bc, 40);
    const meta = metaOf.get(bc);
    if (!SHOP_SET.has(loc) || !meta) continue;
    const row = rowAt.get(`${loc}|${bc}`) || putRow(loc, meta, 0);
    row.u30 += whole(raw.u30);
    row.u45 += whole(raw.u45);
    row.u60 += whole(raw.u60);
    row.u90 += whole(raw.u90);
    row.u365 += whole(raw.u365);
    row.rev30 += whole(raw.rev30);
  }
  state.sort((a, b) => a.bc.localeCompare(b.bc) || a.loc.localeCompare(b.loc));

  const byBarcode = new Map<string, Row[]>();
  const byDesign = new Map<string, Row[]>();
  const byItem = new Map<string, Row[]>();
  const shopRows = new Map<string, Row[]>();
  const group = (map: Map<string, Row[]>, key: string, row: Row) => {
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  };
  for (const row of state) {
    group(byBarcode, row.bc, row);
    if (row.dn) group(byDesign, row.dn, row);
    if (row.item) group(byItem, row.item, row);
    if (SHOP_SET.has(row.loc)) group(shopRows, row.loc, row);
  }

  const itemLoc12 = new Map<string, number>();
  for (const raw of (itemRows || []) as RawRecord[]) itemLoc12.set(`${String(raw.item ?? "").trim()}|${text(raw.loc, 20)}`, whole(raw.u));
  const itemSizeLoc12 = new Map<string, number>();
  for (const raw of (sizeRows || []) as RawRecord[]) itemSizeLoc12.set(`${String(raw.item ?? "").trim()}|${String(raw.sz ?? "").trim()}|${text(raw.loc, 20)}`, whole(raw.u));

  const designAge = new Map<string, number>();   // days since the design first sold anywhere
  const designNet30 = new Map<string, number>();
  const designNet90 = new Map<string, number>();
  for (const raw of (designRows || []) as RawRecord[]) {
    const dn = text(raw.dn, 40);
    if (raw.age !== null && raw.age !== undefined) designAge.set(dn, whole(raw.age));
    designNet30.set(dn, whole(raw.n30));
    designNet90.set(dn, whole(raw.n90));
  }
  const online30 = new Map<string, number>();
  const online90 = new Map<string, number>();
  for (const raw of (onlineRows || []) as RawRecord[]) {
    online30.set(text(raw.bc, 40), whole(raw.u30));
    online90.set(text(raw.bc, 40), whole(raw.u90));
  }
  const arrivalAge = new Map<string, number>();   // shop|design -> days since the design first arrived at that shop
  for (const raw of (arrivalRows || []) as RawRecord[]) arrivalAge.set(`${text(raw.loc, 20)}|${text(raw.dn, 40)}`, whole(raw.age));
  const locBcAge = new Map<string, number>();     // place|barcode -> age of the oldest piece still held there
  const locDesignAge = new Map<string, number>();
  for (const raw of (ageRows || []) as RawRecord[]) {
    const loc = text(raw.loc, 20);
    const bc = text(raw.bc, 40);
    const age = whole(raw.days_here);
    locBcAge.set(`${loc}|${bc}`, age);
    const dn = metaOf.get(bc)?.dn;
    if (dn && age > (locDesignAge.get(`${loc}|${dn}`) ?? -1)) locDesignAge.set(`${loc}|${dn}`, age);
  }
  const ageAt = (loc: string, bc: string) => locBcAge.get(`${loc}|${bc}`) ?? locDesignAge.get(`${loc}|${metaOf.get(bc)?.dn || ""}`) ?? -1;
  const transitBc = new Map<string, number>();
  const transitDesign = new Map<string, number>();
  const transitShop = new Map<string, number>();
  for (const raw of (transitRows || []) as RawRecord[]) {
    const loc = text(raw.loc, 20);
    const bc = text(raw.bc, 40);
    const units = whole(raw.u);
    const dn = metaOf.get(bc)?.dn || text(raw.dn, 40);
    bump(transitBc, `${loc}|${bc}`, units);
    if (dn) bump(transitDesign, `${dn}|${loc}`, units);
    bump(transitShop, loc, units);
  }

  const nonSell = (row: { cat: string; desc: string; item: string }) => NONSELL_CAT.test(row.cat) || NONSELL_NAME.test(`${row.desc} ${row.item}`);

  // the warehouse ledger: every stage takes from the same entries, so a piece is promised once
  const pool = new Map<string, Entry[]>();
  for (const row of state) {
    if (!LANDING.includes(row.loc) || row.oh <= 0) continue;
    const list = pool.get(row.bc) || [];
    list.push({ loc: row.loc, bc: row.bc, onhand: row.oh, taken: 0 });
    list.sort((a, b) => Number(b.loc === FACTORY) - Number(a.loc === FACTORY));
    pool.set(row.bc, list);
  }
  const left = (entry: Entry) => entry.onhand - entry.taken;

  // our own sellable stock on the shop floors: the basis of the ceilings, the pull-back and the before/after
  const floor = state.filter((row) => SHOP_SET.has(row.loc) && row.oh > 0 && row.sell);
  const shopTotal = new Map<string, number>();
  const bcLocStock = new Map<string, number>();
  for (const row of floor) {
    bump(shopTotal, row.loc, row.oh);
    bump(bcLocStock, `${row.loc}|${row.bc}`, row.oh);
  }
  const shopRoom = new Map<string, number>();
  for (const code of SHOP_CODES) shopRoom.set(code, Math.max(0, capOf(code) - (shopTotal.get(code) || 0)));

  const catShop30 = new Map<string, number>();
  const designLoc30 = new Map<string, number>();
  const itemLocStock = new Map<string, number>();
  const bcLoc12 = new Map<string, number>();
  const bcNet12 = new Map<string, number>();
  for (const row of state) {
    if (!SHOP_SET.has(row.loc)) continue;
    bump(catShop30, `${row.cat}|${row.loc}`, row.u30);
    bump(designLoc30, `${row.dn}|${row.loc}`, row.u30);
    bump(itemLocStock, `${row.item}|${row.loc}`, row.oh);
    if (row.u365 !== 0) {
      bcLoc12.set(`${row.loc}|${row.bc}`, row.u365);
      bump(bcNet12, row.bc, row.u365);
    }
  }

  // ------------------------------------------------------------------------------------------------ basics: which barcodes
  type Basic = { fam: string; colN: string; sizeU: string };
  const basicsBc = new Map<string, Basic>();
  const basicsDesigns = new Set<string>();
  const basicsByKey = new Map<string, string[]>();
  for (const row of state) {
    const fam = basicsFamily(row.item);
    if (!fam) continue;
    if (/\dB$/.test(row.dn) || /-B$/i.test(row.desc) || REJECT.test(`${row.desc} ${row.dn}`)) continue;
    if (row.dn) basicsDesigns.add(row.dn);
    if (basicsBc.has(row.bc)) continue;
    let sizeU = row.size.trim().toUpperCase();
    if (!sizeU || sizeU === "(N)") sizeU = "-";
    const basic = { fam, colN: basicsColour(row.col), sizeU };
    basicsBc.set(row.bc, basic);
    const key = `${fam}|${basic.colN}|${sizeU}`;
    basicsByKey.set(key, [...(basicsByKey.get(key) || []), row.bc]);
  }

  // ------------------------------------------------------------------------------------------------ replenish
  const transfers: TransferRec[] = [];
  type Unmet = { row: Row; need: number };
  const unmet: Unmet[] = [];
  const cover = (stock: number, rate: number) => (rate <= 0 ? 999 : Math.round((stock * 30) / rate));
  for (const [bc, rows] of byBarcode) {
    if (basicsBc.has(bc) || isRed(metaOf.get(bc)?.dn)) continue;
    const receivers = rows
      .filter((row) => SHOP_SET.has(row.loc) && !nonSell(row))
      .map((row) => ({ row, rate: row.u30 > 0 ? row.u30 : row.u60 / 2 }))
      .filter((entry) => entry.rate > 0 && cover(entry.row.oh, entry.rate) < REPLENISH_DOS_DAYS)
      .sort((a, b) => b.rate - a.rate);
    if (!receivers.length) continue;
    const donors = pool.get(bc) || [];
    for (const { row, rate } of receivers) {
      let need = Math.ceil(FILL_MONTHS * rate - row.oh);
      if (need < 1) continue;
      for (const donor of donors) {
        if (need < 1) break;
        // a warehouse keeps one piece back (the last one is often gone by pick time); e-commerce keeps two months of what it sells online
        const sold90 = online90.get(bc) || 0;
        const keep = donor.loc === ECOM && sold90 > 0 ? Math.max(2, Math.ceil((sold90 / 3) * 2)) : 1;
        const avail = Math.floor(left(donor) - keep);
        if (avail < 1) continue;
        const units = Math.min(avail, need);
        donor.taken += units;
        need -= units;
        const perMonth = row.u365 / 12;
        transfers.push({
          barcode: bc,
          design_no: row.dn,
          design_desc: row.desc,
          category: row.cat,
          size: row.size,
          item_name: row.item,
          from_loc: donor.loc,
          from_stock: donor.onhand,
          from_units_30d: online30.get(bc) || 0,
          donor_type: "warehouse",
          days_at_from: locDesignAge.get(`${donor.loc}|${row.dn}`) ?? -1,
          to_loc: row.loc,
          to_stock: row.oh,
          to_units_30d: row.u30,
          to_bc_per_mo: round1(perMonth),
          to_bc_cover_after: perMonth > 0 ? round1((row.oh + units) / perMonth) : 999,
          transfer_units: units,
          value_unlocked_pkr: Math.round(units * row.prime),
          recovered_sales_pkr: row.u30 > 0 ? Math.round((units * row.rev30) / row.u30) : 0,
          online_units_30d: online30.get(bc) || 0,
          move_type: "replenish",
          basis: "shortage",
        });
      }
      if (need >= 2) unmet.push({ row, need });   // the warehouses could not cover it: another shop may hold spare
    }
  }

  // ------------------------------------------------------------------------------------------------ destock
  for (const [item, rows] of byItem) {
    const cat = rows[0].cat;
    if (NONSELL_CAT.test(cat) || NONSELL_NAME.test(`${item} ${cat}`)) continue;
    if (REJECT.test(`${item} ${rows[0].desc} ${rows[0].dn}`)) continue;
    const donors: { meta: Meta; ref: Entry }[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.bc) || basicsBc.has(row.bc) || isRed(row.dn) || !pool.has(row.bc)) continue;
      seen.add(row.bc);
      const old = (designAge.get(row.dn) ?? -1) >= DESTOCK_AGE_DAYS;
      for (const ref of pool.get(row.bc) || []) {
        if (ref.loc === ECOM ? (online90.get(row.bc) || 0) !== 0 : !old) continue;
        donors.push({ meta: row, ref });
      }
    }
    if (!donors.length) continue;
    const receivers = SHOP_CODES.map((code) => {
      const room = shopRoom.get(code) || 0;
      if (room < R.minMove) return null;
      const monthly = (itemLoc12.get(`${item}|${code}`) || 0) / 12;
      if (monthly < 0.34) return null;
      const need = Math.min(Math.ceil(monthly * FILL_MONTHS) - (itemLocStock.get(`${item}|${code}`) || 0), Math.floor(room));
      return need >= R.minMove ? { code, monthly, need } : null;
    }).filter(Boolean) as { code: string; monthly: number; need: number }[];
    receivers.sort((a, b) => b.monthly - a.monthly);
    for (const receiver of receivers) {
      let remaining = receiver.need;
      for (const donor of donors) {
        if (remaining < R.minMove) break;
        const size12 = itemSizeLoc12.get(`${item}|${donor.meta.size}|${receiver.code}`) || 0;
        if (size12 < DESTOCK_MIN_12MO) continue;   // the shop does not sell this size: never dump it there
        const avail = Math.floor(left(donor.ref) - (donor.ref.loc === ECOM ? 0 : 2));
        if (avail < R.minMove) continue;
        const key = `${receiver.code}|${donor.meta.bc}`;
        const perMonth = (bcLoc12.get(key) || 0) / 12;
        const held = bcLocStock.get(key) || 0;
        const cap = Math.ceil(perMonth * FILL_MONTHS) - held;   // what this exact size can take here
        if (cap < R.minMove) continue;
        const units = Math.min(avail, remaining, cap);
        if (units < R.minMove) continue;
        donor.ref.taken += units;
        remaining -= units;
        bump(shopRoom, receiver.code, -units);
        bcLocStock.set(key, held + units);
        transfers.push({
          barcode: donor.meta.bc,
          design_no: donor.meta.dn,
          design_desc: donor.meta.desc,
          category: cat,
          size: donor.meta.size,
          item_name: item,
          from_loc: donor.ref.loc,
          from_stock: donor.ref.onhand,
          from_units_30d: online30.get(donor.meta.bc) || 0,
          donor_type: "warehouse",
          days_at_from: locDesignAge.get(`${donor.ref.loc}|${donor.meta.dn}`) ?? -1,
          to_loc: receiver.code,
          to_stock: held,
          to_units_30d: Math.round(perMonth),
          to_bc_per_mo: round1(perMonth),
          to_bc_cover_after: perMonth > 0 ? round1((held + units) / perMonth) : 999,
          transfer_units: units,
          value_unlocked_pkr: Math.round(units * donor.meta.prime),
          recovered_sales_pkr: 0,
          online_units_30d: online30.get(donor.meta.bc) || 0,
          move_type: "destock",
          basis: "size",
        });
      }
    }
  }
  transfers.sort((a, b) => Number(b.move_type === "replenish") - Number(a.move_type === "replenish") || b.value_unlocked_pkr - a.value_unlocked_pkr);
  const sends = transfers.slice(0, MOVE_CAP);

  // ------------------------------------------------------------------------------------------------ pull-back
  // Dead is judged for the whole colourway at that shop, never one size: a colour that sold nothing in 90 days leaves
  // with every size, a colour that still sells keeps its run however slow one size looks.
  const pulls = new Map<string, PullItem[]>();
  let tooYoung = 0;
  for (const code of SHOP_CODES) {
    if (capOf(code) <= 0) continue;
    const rows = floor.filter((row) => row.loc === code);
    const colourways = new Map<string, { s90: number; oh: number; sizes: number }>();
    // sizes already sold out are not on the floor but their sales still count for the colourway
    const sold90 = new Map<string, number>();
    for (const row of state) if (row.loc === code && row.sell && row.u90 > 0) bump(sold90, `${row.dn}|${row.col}`, row.u90);
    for (const row of rows) {
      const key = `${row.dn}|${row.col}`;
      const found = colourways.get(key) || { s90: 0, oh: 0, sizes: 0 };
      found.s90 = sold90.get(key) || 0;
      found.oh += row.oh;
      found.sizes += 1;
      colourways.set(key, found);
    }
    const items: (PullItem & { key: string })[] = [];
    for (const row of rows) {
      const arrived = arrivalAge.get(`${code}|${row.dn}`);
      const firstSold = designAge.get(row.dn);
      if (arrived !== undefined && arrived <= R.pullGraceDays) continue;       // a new arrival at this shop
      if (firstSold !== undefined && firstSold <= R.pullGraceDays) continue;   // a freshly launched style
      const key = `${row.dn}|${row.col}`;
      const colourway = colourways.get(key);
      if (!colourway || colourway.s90 > 0) continue;
      const here = ageAt(code, row.bc);
      if (here >= 0 && here < PULL_MIN_AGE_DAYS) {   // it has not had 90 days on this floor yet
        tooYoung += row.oh;
        continue;
      }
      let disposition = "redeploy";
      let destName = "";
      if ((designNet90.get(row.dn) || 0) <= 0) disposition = "discount";
      else {
        let best = 0;
        for (const other of SHOP_CODES) {
          const rate = other === code ? 0 : designLoc30.get(`${row.dn}|${other}`) || 0;
          if (rate > best) {
            best = rate;
            destName = placeName(other);
          }
        }
      }
      items.push({ row, take: row.oh, cwSizes: colourway.sizes, cwOh: colourway.oh, disposition, destName, key });
    }
    items.sort((a, b) => b.cwOh - a.cwOh || a.key.localeCompare(b.key) || b.take - a.take);
    pulls.set(code, items);
  }

  // ------------------------------------------------------------------------------------------------ refill: which designs, how many
  const designMeta = new Map<string, Meta>();
  for (const row of state) {
    if (!row.dn) continue;
    const found = designMeta.get(row.dn);
    if (!found) designMeta.set(row.dn, { ...row });
    else if (found.prime <= 0 && row.prime > 0) found.prime = row.prime;
  }
  const centralByDesign = new Map<string, number>();
  for (const [bc, entries] of pool) {
    const dn = metaOf.get(bc)?.dn;
    const avail = entries.reduce((sum, entry) => sum + Math.max(0, left(entry)), 0);
    if (dn && avail > 0) bump(centralByDesign, dn, avail);
  }
  const sellableDesign = new Set(floor.map((row) => row.dn).filter(Boolean));
  const designLoc90 = new Map<string, number>();
  const designLoc45 = new Map<string, number>();
  const designLocOH = new Map<string, number>();
  for (const row of state) {
    if (!SHOP_SET.has(row.loc) || !row.sell || !row.dn) continue;
    bump(designLoc90, `${row.dn}|${row.loc}`, row.u90);
    bump(designLoc45, `${row.dn}|${row.loc}`, row.u45);
  }
  for (const row of floor) if (row.dn) bump(designLocOH, `${row.dn}|${row.loc}`, row.oh);

  const pullUnits = (code: string) => (pulls.get(code) || []).reduce((sum, item) => sum + item.take, 0);
  const roomFor = new Map<string, number>();
  for (const code of SHOP_CODES) {
    // a pull-back is a recommendation: only half of it is banked as room, and stock already on a truck takes its space
    roomFor.set(code, capOf(code) <= 0 ? 0 : Math.max(0, Math.floor((shopRoom.get(code) || 0) + 0.5 * pullUnits(code) - (transitShop.get(code) || 0))));
  }
  // the category floor: every shop keeps a minimum of each live variant (perfume: a tester and empties count as stock)
  const floorDesigns = new Map<string, number>();
  let floorDead = 0;
  for (const [dn, meta] of designMeta) {
    const rule = R.categoryFloor.find((entry) => entry.match.test(meta.cat.trim()));
    if (!rule || !sellableDesign.has(dn)) continue;
    const live = (designNet30.get(dn) || 0) > 0 || SHOP_CODES.some((code) => (designLoc90.get(`${dn}|${code}`) || 0) > 0);
    if (!live) {
      floorDead += 1;
      continue;
    }
    floorDesigns.set(dn, rule.units);
  }
  const sellingAt = new Map<string, string[]>();
  for (const [key, units] of designLoc90) {
    if (units <= 0) continue;
    const cut = key.lastIndexOf("|");
    const loc = key.slice(cut + 1);
    sellingAt.set(loc, [...(sellingAt.get(loc) || []), key.slice(0, cut)]);
  }
  const floorStats = { lines: 0, need: 0, sent: 0, noCentral: 0 };
  const refills: Refill[] = [];
  for (const code of [...SHOP_CODES].sort((a, b) => (roomFor.get(b) || 0) - (roomFor.get(a) || 0))) {
    const cap = capOf(code);
    if (cap <= 0) continue;
    const room = roomFor.get(code) || 0;
    type Cand = { dn: string; vel: number; stock: number; need: number; oos: boolean; floor: boolean };
    const cands = new Map<string, Cand>();
    for (const dn of sellingAt.get(code) || []) {
      const key = `${dn}|${code}`;
      const sold90 = designLoc90.get(key) || 0;
      const vel = sold90 / 3;
      if (basicsDesigns.has(dn) || isRed(dn)) continue;          // basics have their own stage; Red Table is e-commerce only
      if (sold90 < R.refillMin90d) continue;                     // too thin to stock
      const onFloor = designLocOH.get(key) || 0;
      const liveNet = designNet30.get(dn) || 0;
      if ((designLoc45.get(key) || 0) <= 0 && !(onFloor <= 0 && liveNet > 0)) continue;   // stale here
      if (liveNet <= 0) continue;                                // dead across the network: a markdown, not a refill
      if ((centralByDesign.get(dn) || 0) < R.refillMinCentral) continue;
      const stock = onFloor + (transitDesign.get(key) || 0);
      const target = Math.max(Math.ceil(vel * FILL_MONTHS), R.presentationFloor);
      if (stock >= target) continue;
      cands.set(dn, { dn, vel, stock, need: target - stock, oos: stock <= 0, floor: false });
    }
    for (const [dn, minimum] of floorDesigns) {
      if (isRed(dn)) continue;
      const key = `${dn}|${code}`;
      const stock = (designLocOH.get(key) || 0) + (transitDesign.get(key) || 0);
      if (stock >= minimum) continue;
      const need = minimum - stock;
      floorStats.lines += 1;
      floorStats.need += need;
      if ((centralByDesign.get(dn) || 0) < 1) {
        floorStats.noCentral += need;
        continue;
      }
      const found = cands.get(dn);
      if (found) {
        found.need = Math.max(found.need, need);
        found.floor = true;
      } else cands.set(dn, { dn, vel: (designLoc90.get(key) || 0) / 3, stock, need, oos: stock <= 0, floor: true });
    }
    if (!cands.size) continue;
    const ordered = [...cands.values()].sort((a, b) => Number(b.oos) - Number(a.oos) || b.vel - a.vel);
    const items: RefillItem[] = [];
    let sent = 0;
    let floorSent = 0;
    let opportunity = 0;
    for (const cand of ordered) {
      const avail = centralByDesign.get(cand.dn) || 0;
      if (avail < 1) continue;
      const want = Math.min(cand.need, avail);
      const floorPart = cand.floor ? Math.min(want, Math.max(0, (floorDesigns.get(cand.dn) || 0) - cand.stock)) : 0;   // room-exempt
      const send = floorPart + Math.min(want - floorPart, Math.max(0, room - sent));
      opportunity += want;
      const meta = designMeta.get(cand.dn);
      items.push({
        design_no: cand.dn,
        design_desc: meta?.desc || "",
        category: meta?.cat || "",
        need_units: cand.need,
        send_units: send,
        floor_units: floorPart,
        floor: cand.floor,
        allocated_units: 0,
        unallocated_units: 0,
        size_note: "",
        size_lines: [],
        lines: [],
      });
      if (send > 0) {
        centralByDesign.set(cand.dn, avail - send);
        sent += send;
        floorSent += floorPart;
        floorStats.sent += floorPart;
        bump(shopRoom, code, -send);
      }
    }
    const inbound = sends.filter((line) => line.to_loc === code).reduce((sum, line) => sum + line.transfer_units, 0);
    const onHand = shopTotal.get(code) || 0;
    const inAir = transitShop.get(code) || 0;
    refills.push({
      loc: code,
      capacity: cap,
      on_hand: onHand,
      send_units: sent,
      floor_units: floorSent,
      room,
      in_transit_units: inAir,
      pull_back_units: pullUnits(code),
      pull_first_units: Math.max(0, onHand + inAir + inbound + (sent - floorSent) - cap),
      basics_units: 0,
      allocated_units: 0,
      unallocated_units: 0,
      opportunity_units: opportunity,
      items,
    });
  }

  // ------------------------------------------------------------------------------------------------ basics
  // Each shop carries a month and a half of every basics colour and size at the rate it sells when it has stock: the
  // average of the months (of the last 18) in which that colour sold there. Sizes follow the shop's own mix.
  type Need = { loc: string; fam: string; col: string; size: string; key: string; have: number; target: number; need: number; rate: number; transit: number; months: number };
  const basicsMoves: { from: string; to: string; bc: string; units: number; note: string }[] = [];
  const basicsKeep = new Set<string>();
  const basicsSent = new Map<string, number>();
  const basics = { needs: 0, need_units: 0, sent_units: 0, ecom_reserved: 0, unmet_units: 0, on_road_counted: 0, dead_colours_skipped: 0, kept_units: 0 };
  if (basicsBc.size) {
    const monthly = new Map<string, Map<string, number>>();
    for (const raw of (basicsRows || []) as RawRecord[]) {
      const fam = basicsFamily(String(raw.itm ?? ""));
      if (!fam) continue;
      const key = `${text(raw.loc, 20)}|${fam}|${basicsColour(String(raw.col ?? ""))}`;
      const months = monthly.get(key) || new Map<string, number>();
      bump(months, text(raw.ym, 7), num(raw.u));
      monthly.set(key, months);
    }
    const aliveSince = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1)).toISOString().slice(0, 7);
    const rateOf = new Map<string, { rate: number; months: number }>();
    const alive = new Set<string>();
    for (const [key, months] of monthly) {
      const [, fam, col] = key.split("|");
      const sold = [...months.values()].filter((units) => units > 0);
      if (sold.length) rateOf.set(key, { rate: sold.reduce((sum, units) => sum + units, 0) / sold.length, months: sold.length });
      for (const [ym, units] of months) if (ym >= aliveSince && units > 0) alive.add(`${fam}|${col}`);
    }
    for (const [bc, basic] of basicsBc) if ((online90.get(bc) || 0) > 0) alive.add(`${basic.fam}|${basic.colN}`);

    const sizeShop = new Map<string, Map<string, number>>();
    const sizeNet = new Map<string, Map<string, number>>();
    for (const raw of (sizeRows || []) as RawRecord[]) {
      const fam = basicsFamily(String(raw.item ?? ""));
      const size = String(raw.sz ?? "").trim().toUpperCase();
      const units = num(raw.u);
      if (!fam || !size || size === "(N)" || size === "PCS" || size === "MIX" || units <= 0) continue;
      const shopKey = `${text(raw.loc, 20)}|${fam}`;
      const own = sizeShop.get(shopKey) || new Map<string, number>();
      bump(own, size, units);
      sizeShop.set(shopKey, own);
      const net = sizeNet.get(fam) || new Map<string, number>();
      bump(net, size, units);
      sizeNet.set(fam, net);
    }
    const sizeShare = (loc: string, fam: string) => {
      let mix = sizeShop.get(`${loc}|${fam}`);
      if (mix && [...mix.values()].reduce((sum, units) => sum + units, 0) < 30) mix = undefined;   // too little history of its own
      mix = mix || sizeNet.get(fam);
      const out = new Map<string, number>();
      const total = mix ? [...mix.values()].reduce((sum, units) => sum + units, 0) : 0;
      if (mix && total > 0) for (const [size, units] of mix) out.set(size, units / total);
      return out;
    };

    // supply per family, colour and size: the factory first, then what e-commerce holds above its own month
    type Supply = { bc: string; ref: Entry; avail: number; central: boolean };
    const supply = new Map<string, Supply[]>();
    for (const [bc, basic] of basicsBc) {
      if (isRed(metaOf.get(bc)?.dn)) continue;   // Red Table stock is not shop supply
      for (const ref of pool.get(bc) || []) {
        let avail = left(ref);
        if (ref.loc === ECOM) {
          const reserve = Math.ceil(R.basicsEcomMonths * Math.max(online30.get(bc) || 0, (online90.get(bc) || 0) / 3));
          basics.ecom_reserved += Math.max(0, Math.min(avail, reserve));
          avail -= reserve;
        }
        if (avail < 1) continue;
        const key = `${basic.fam}|${basic.colN}|${basic.sizeU}`;
        supply.set(key, [...(supply.get(key) || []), { bc, ref, avail, central: ref.loc !== ECOM }]);
      }
    }

    const needs = new Map<string, Need[]>();
    for (const [key, { rate, months }] of rateOf) {
      const [loc, fam, col] = key.split("|");
      if (!SHOP_SET.has(loc)) continue;
      if (!alive.has(`${fam}|${col}`)) {   // dead everywhere for a year and not online: no need, the pull-back may take it
        basics.dead_colours_skipped += 1;
        continue;
      }
      basicsKeep.add(key);                 // sells here when stocked: the pull-back leaves it alone
      const target = Math.ceil(rate * R.basicsCoverMonths);
      const share = sizeShare(loc, fam);
      if (!share.size) continue;
      const sizes = [...share.keys()];
      const split = shareOut(sizes, target, (size) => share.get(size) || 0);
      for (const size of sizes) {
        let want = split.get(size) || 0;
        if (want < 1 && (share.get(size) || 0) >= 0.08 && target >= 3) want = 1;   // one piece for any real size
        if (want < 1) continue;
        const sizeKey = `${fam}|${col}|${size}`;
        let have = 0;
        let transit = 0;
        for (const bc of basicsByKey.get(sizeKey) || []) {
          have += bcLocStock.get(`${loc}|${bc}`) || 0;
          transit += transitBc.get(`${loc}|${bc}`) || 0;
        }
        if (transit > 0) basics.on_road_counted += Math.min(transit, Math.max(0, want - have));
        const need = want - have - transit;
        if (need < 1) continue;
        needs.set(sizeKey, [...(needs.get(sizeKey) || []), { loc, fam, col, size, key: sizeKey, have, target: want, need, rate, transit, months }]);
        basics.needs += 1;
      }
    }
    for (const [key, rows] of needs) {
      const total = rows.reduce((sum, row) => sum + row.need, 0);
      basics.need_units += total;
      const sources = [...(supply.get(key) || [])].sort((a, b) => Number(b.central) - Number(a.central));
      const avail = sources.reduce((sum, source) => sum + source.avail, 0);
      const grant = avail >= total ? new Map(rows.map((row) => [row, row.need])) : shareOut(rows, avail, (row) => row.need);
      if (avail < total) basics.unmet_units += total - avail;
      for (const row of rows) {
        let give = grant.get(row) || 0;
        for (const source of sources) {
          if (give < 1) break;
          if (source.avail < 1) continue;
          const units = Math.min(source.avail, give);
          source.avail -= units;
          source.ref.taken += units;
          give -= units;
          basics.sent_units += units;
          bump(basicsSent, row.loc, units);
          basicsMoves.push({
            from: source.ref.loc,
            to: row.loc,
            bc: source.bc,
            units,
            note: `${row.fam} / ${row.col} / ${row.size}: shop has ${row.have}${row.transit > 0 ? ` (+${row.transit} on the road)` : ""}, target ${row.target} at ${row.rate.toFixed(1)}/mo${row.months > 0 ? ` (best ${row.months} mo)` : ""}`,
          });
        }
      }
    }
    // a shop at its ceiling must pull back first: basics count toward that figure like any other inbound
    for (const refill of refills) {
      const units = basicsSent.get(refill.loc) || 0;
      refill.basics_units = units;
      if (units > 0) refill.pull_first_units += Math.max(0, units - Math.max(0, refill.room - refill.send_units));
    }
  }

  // a floored design, and a basics colour that sells here when stocked, stay on the shelf: their 90 quiet days were a
  // stock-out or a tester, not dead stock
  for (const [code, items] of pulls) {
    pulls.set(code, items.filter((item) => {
      const basic = basicsBc.get(item.row.bc);
      if (basic && basicsKeep.has(`${code}|${basic.fam}|${basic.colN}`)) {
        basics.kept_units += item.take;
        return false;
      }
      return !floorDesigns.has(item.row.dn);
    }));
  }
  // the shop-floor ledger: what a pull-back, a rebalance or a shortfall has already claimed from a floor
  const claimed = new Map<string, number>();
  for (const [code, items] of pulls) for (const item of items) bump(claimed, `${code}|${item.row.bc}`, item.take);

  // ------------------------------------------------------------------------------------------------ rebalance (shop to shop)
  type Hop = { stage: "rebalance" | "shortfall"; from: string; to: string; meta: Meta; units: number; value: number; from_stock: number; from_u30: number; to_stock: number; to_u30: number; recovered: number };
  const hops: Hop[] = [];
  for (const [dn, all] of byDesign) {
    if (basicsDesigns.has(dn) || isRed(dn)) continue;
    if ((designAge.get(dn) ?? -1) < R.rebalanceMinAgeDays) continue;
    const rows = all.filter((row) => SHOP_SET.has(row.loc));
    if (!rows.length || nonSell(rows[0])) continue;
    const colourAt = new Map<string, { u30: number; stock: number }>();
    const design30 = new Map<string, number>();
    const designStock = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.loc}|${row.col}`;
      const found = colourAt.get(key) || { u30: 0, stock: 0 };
      found.u30 += row.u30;
      found.stock += row.oh;
      colourAt.set(key, found);
      bump(design30, row.loc, row.u30);
      bump(designStock, row.loc, row.oh);
    }
    // the donor is a whole colour that is dead at that shop; a colour that sells there keeps every size
    const donors = rows.filter((row) => {
      const colour = colourAt.get(`${row.loc}|${row.col}`);
      return row.oh >= 1 && !!colour && colour.u30 <= 0 && colour.stock > R.rebalanceBuffer;
    });
    if (!donors.length) continue;
    const donorLocs = new Set(donors.map((row) => row.loc));
    const receivers = SHOP_CODES
      .filter((code) => !donorLocs.has(code) && (design30.get(code) || 0) >= 1)
      .map((code) => ({ code, rate: design30.get(code) || 0, need: Math.ceil(((design30.get(code) || 0) * R.rebalanceCoverDays) / 30) - (designStock.get(code) || 0) }))
      .filter((entry) => entry.need >= R.minMove)
      .sort((a, b) => b.rate - a.rate);
    if (!receivers.length) continue;
    const queue = donors
      .map((row) => ({ row, left: row.oh - (claimed.get(`${row.loc}|${row.bc}`) || 0) }))
      .filter((entry) => entry.left >= 1);
    for (const receiver of receivers) {
      let remaining = receiver.need;
      const open = queue.filter((entry) => entry.left >= 1 && entry.row.loc !== receiver.code);
      if (!open.length) continue;
      const share = Math.max(R.minMove, Math.ceil(remaining / open.length));   // spread across sizes so the receiver gets a run
      for (const entry of open) {
        if (remaining < R.minMove) break;
        const units = Math.min(entry.left, remaining, share);
        if (units < R.minMove) continue;
        entry.left -= units;
        remaining -= units;
        bump(claimed, `${entry.row.loc}|${entry.row.bc}`, units);
        hops.push({ stage: "rebalance", from: entry.row.loc, to: receiver.code, meta: entry.row, units, value: Math.round(units * entry.row.prime), from_stock: entry.row.oh, from_u30: entry.row.u30, to_stock: designStock.get(receiver.code) || 0, to_u30: Math.round(receiver.rate), recovered: 0 });
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ shortfall (shop to shop)
  for (const { row, need } of unmet) {
    if (nonSell(row)) continue;
    const donors = (byBarcode.get(row.bc) || [])
      .filter((other) => SHOP_SET.has(other.loc) && other.loc !== row.loc)
      .map((other) => {
        const stock = other.oh - (claimed.get(`${other.loc}|${other.bc}`) || 0);
        const keep = Math.max(2, Math.ceil((other.u30 * R.shortfallDonorCoverDays) / 30));   // the donor keeps a month of its own cover
        return { other, stock, spare: Math.floor(stock - keep) };
      })
      .filter((entry) => entry.spare >= 2)
      .sort((a, b) => b.spare - a.spare);
    let remaining = need;
    for (const donor of donors) {
      if (remaining < 2) break;
      const units = Math.min(donor.spare, remaining);
      if (units < 2) continue;
      remaining -= units;
      bump(claimed, `${donor.other.loc}|${row.bc}`, units);
      hops.push({ stage: "shortfall", from: donor.other.loc, to: row.loc, meta: row, units, value: Math.round(units * donor.other.prime), from_stock: donor.stock, from_u30: donor.other.u30, to_stock: row.oh, to_u30: row.u30, recovered: row.u30 > 0 ? Math.round((units * row.rev30) / row.u30) : 0 });
    }
  }
  hops.sort((a, b) => Number(b.stage === "shortfall") - Number(a.stage === "shortfall") || b.value - a.value);
  const shopMoves = hops.slice(0, R.rebalanceMaxLines);

  // ------------------------------------------------------------------------------------------------ push
  // A locked, unexpired push plan reserves its pieces at the factory after the proven sellers took theirs and before
  // the refill and the launch are sized from what is left.
  const pushMoves: { shop: string; bc: string; units: number; pct: number; offer: string; plan: string }[] = [];
  const pushUnfilled: RawRecord[] = [];
  let pushPlans = 0;
  const pushAsk = new Map<string, { shop: string; bc: string; units: number; pct: number; offer: string; plan: string }>();
  for (const stored of pushDoc?.plans || []) {
    if (stored.status !== "locked") continue;
    const expires = stored.expires_at ? Date.parse(stored.expires_at) : Number.NaN;
    if (stored.expires_at && !(expires >= Date.now())) continue;
    pushPlans += 1;
    for (const line of stored.lines || []) {
      const key = `${line.shop}|${text(line.barcode, 40)}`;
      const found = pushAsk.get(key) || { shop: line.shop, bc: text(line.barcode, 40), units: 0, pct: whole(line.pct), offer: text(line.offer, 40), plan: stored.id };
      found.units += whole(line.units);
      if (!found.plan.split(",").includes(stored.id)) found.plan += `,${stored.id}`;
      pushAsk.set(key, found);
    }
  }
  for (const ask of pushAsk.values()) {
    if (!SHOP_SET.has(ask.shop)) continue;
    let got = 0;
    for (const entry of pool.get(ask.bc) || []) {
      if (entry.loc !== FACTORY || got >= ask.units) continue;
      const units = Math.min(Math.max(0, left(entry)), ask.units - got);
      entry.taken += units;
      got += units;
    }
    if (got > 0) pushMoves.push({ ...ask, units: got });
    if (got < ask.units) pushUnfilled.push({ plan: ask.plan, shop: ask.shop, barcode: ask.bc, wanted: ask.units, reserved: got });
  }

  // ------------------------------------------------------------------------------------------------ refill: which sizes
  const centralBcs = new Map<string, Entry[]>();   // design -> the barcodes central can still ship
  for (const [bc, entries] of pool) {
    const dn = metaOf.get(bc)?.dn;
    if (!dn) continue;
    for (const entry of entries) if (left(entry) >= 1) centralBcs.set(dn, [...(centralBcs.get(dn) || []), entry]);
  }
  const designBcs = new Map<string, string[]>();   // design -> every barcode it has, in stock or not
  for (const [bc, meta] of metaOf) if (meta.dn) designBcs.set(meta.dn, [...(designBcs.get(meta.dn) || []), bc]);
  const colourLive90 = new Map<string, number>();  // shop|design|colour -> sold there in 90 days
  const colourHeld = new Map<string, number>();    // shop|design|colour -> sizes held there
  for (const row of floor) {
    bump(colourLive90, `${row.loc}|${row.dn}|${row.col}`, row.u90);
    bump(colourHeld, `${row.loc}|${row.dn}|${row.col}`, 1);
  }
  const colourNet12 = new Map<string, number>();
  const colourRun = new Map<string, number>();     // design|colour -> how many sizes of it sell across the shops
  for (const [bc, units] of bcNet12) {
    const meta = metaOf.get(bc);
    if (units <= 0 || !meta?.dn) continue;
    bump(colourNet12, `${meta.dn}|${meta.col}`, units);
    bump(colourRun, `${meta.dn}|${meta.col}`, 1);
  }
  const gaps = new Map<string, GapRow>();

  const sizeAllocate = (shop: string, dn: string, units: number): SizeLine[] => {
    const entries = centralBcs.get(dn) || [];
    if (units < 1 || !entries.length) return [];
    let run = 0;
    for (const entry of entries) run = Math.max(run, colourRun.get(`${dn}|${metaOf.get(entry.bc)?.col || ""}`) || 0);
    const halfRun = Math.max(2, Math.ceil(run / 2));
    type Line = { ref: Entry; meta: Meta; avail: number; here: number; rate: number; stock: number; cap: number; take: number };
    const lines: Line[] = [];
    for (const ref of entries) {
      const meta = metaOf.get(ref.bc);
      const avail = left(ref);   // live, not a snapshot: two shops must not both spend the same pieces
      if (!meta || avail < 1) continue;
      const here = bcLoc12.get(`${shop}|${ref.bc}`) || 0;
      const net = bcNet12.get(ref.bc) || 0;
      if (here <= 0 && net <= 0) continue;   // nobody has ever sold this size
      if (here <= 0) {
        // a size this shop has never sold goes only to rescue a broken run of a colour that sells here, up to half the run
        const colourKey = `${shop}|${dn}|${meta.col}`;
        if (!R.launchCoreSizes.includes(meta.size.trim().toUpperCase())) continue;
        if ((colourLive90.get(colourKey) || 0) < 5) continue;
        const held = colourHeld.get(colourKey) || 0;
        if (held < 2 || held >= halfRun) continue;
        const colourNet = colourNet12.get(`${dn}|${meta.col}`) || 0;
        if (colourNet <= 0 || net / colourNet < 0.15) continue;
      }
      const stock = bcLocStock.get(`${shop}|${ref.bc}`) || 0;
      const rate = here > 0 ? here / 12 : (net / 12) * 0.25;
      lines.push({ ref, meta, avail, here, rate, stock, cap: Math.max(0, Math.ceil(rate * FILL_MONTHS) - stock), take: 0 });
    }
    if (!lines.length) return [];
    let remaining = units;
    // first the holes in the run: a size the shop sells and holds none of
    for (const line of lines.filter((entry) => entry.here > 0 && entry.stock <= 0).sort((a, b) => b.here - a.here)) {
      if (remaining < 1) break;
      if (line.avail < 1) continue;
      line.take += 1;
      line.avail -= 1;
      remaining -= 1;
    }
    // then depth by how each size really sells, never past two months of that size's own cover
    while (remaining > 0) {
      const open = lines.filter((entry) => entry.avail > 0 && entry.take < entry.cap);
      if (!open.length) break;
      open.sort((a, b) => (a.rate > 0 ? (a.stock + a.take) / a.rate : 9999) - (b.rate > 0 ? (b.stock + b.take) / b.rate : 9999) || b.here - a.here);
      open[0].take += 1;
      open[0].avail -= 1;
      remaining -= 1;
    }
    if (remaining > 0) {
      // a size this shop sells, holds none of and central cannot supply is a buying instruction: record it per barcode
      const placed = new Set(lines.filter((entry) => entry.take > 0).map((entry) => entry.ref.bc));
      for (const bc of designBcs.get(dn) || []) {
        const demand = bcLoc12.get(`${shop}|${bc}`) || 0;
        if (placed.has(bc) || demand <= 0 || (bcLocStock.get(`${shop}|${bc}`) || 0) > 0) continue;
        const meta = metaOf.get(bc) as Meta;
        const held = pool.get(bc) || [];
        const gap = gaps.get(bc) || {
          barcode: bc,
          design_no: dn,
          design_desc: meta.desc,
          colour: meta.col,
          size: meta.size,
          category: meta.cat,
          item_name: meta.item,
          central_held: held.reduce((sum, entry) => sum + entry.onhand, 0),
          central_left: held.reduce((sum, entry) => sum + Math.max(0, left(entry)), 0),
          shops_short: 0,
          shops: [] as string[],
          demand_12mo: 0,
          reason: "",
        };
        if (!gap.shops.includes(shop)) gap.shops.push(shop);
        gap.demand_12mo += demand;
        gaps.set(bc, gap);
      }
    }
    return lines
      .filter((entry) => entry.take > 0)
      .sort((a, b) => sizeRank(a.meta.size) - sizeRank(b.meta.size))
      .map((entry) => {
        entry.ref.taken += entry.take;
        return { barcode: entry.ref.bc, size: entry.meta.size, colour: entry.meta.col, units: entry.take, from_loc: entry.ref.loc, was_gap: entry.stock <= 0 && entry.here > 0, shop_stock: entry.stock, floor: false };
      });
  };
  // the category floor ignores the size rules on purpose: local demand is invisible while the shelf holds a tester
  const floorAllocate = (shop: string, dn: string, units: number): SizeLine[] => {
    const out: SizeLine[] = [];
    let remaining = units;
    for (const ref of [...(centralBcs.get(dn) || [])].sort((a, b) => left(b) - left(a))) {
      if (remaining < 1) break;
      const take = Math.min(left(ref), remaining);
      if (take < 1) continue;
      ref.taken += take;
      remaining -= take;
      const meta = metaOf.get(ref.bc);
      out.push({ barcode: ref.bc, size: meta?.size || "", colour: meta?.col || "", units: take, from_loc: ref.loc, was_gap: false, shop_stock: bcLocStock.get(`${shop}|${ref.bc}`) || 0, floor: true });
    }
    return out;
  };
  const refillStats = { asked: 0, placed: 0, gapFill: 0, unplaced: 0 };
  for (const refill of refills) {
    for (const item of refill.items) {
      const want = item.send_units;
      if (want < 1) continue;
      const floorUnits = Math.min(item.floor_units, want);
      item.lines = [
        ...(floorUnits > 0 ? floorAllocate(refill.loc, item.design_no, floorUnits) : []),
        ...(want - floorUnits > 0 ? sizeAllocate(refill.loc, item.design_no, want - floorUnits) : []),
      ];
      const got = item.lines.reduce((sum, line) => sum + line.units, 0);
      item.size_lines = item.lines.map((line) => ({ barcode: line.barcode, size: line.size, colour: line.colour, units: line.units, from_loc: line.from_loc, was_gap: line.was_gap, shop_stock: line.shop_stock }));
      item.size_note = item.lines.map((line) => `${line.size}x${line.units}${line.was_gap ? "*" : ""}`).join(" ");
      item.allocated_units = got;
      item.unallocated_units = want - got;
      refill.allocated_units += got;
      refill.unallocated_units += want - got;
      refillStats.asked += want;
      refillStats.placed += got;
      refillStats.unplaced += want - got;
      refillStats.gapFill += item.lines.filter((line) => line.was_gap).reduce((sum, line) => sum + line.units, 0);
    }
  }

  // ------------------------------------------------------------------------------------------------ one plan
  let plan_: MoveLine[] = [];
  let bgradeBlocked = 0;
  let redBlocked = 0;
  const add = (stage: string, from: string, to: string, bc: string, units: number, why: string, note = "") => {
    if (units < 1) return;
    const meta = metaOf.get(bc);
    if (SHOP_SET.has(to) && stage !== "push" && isRed(meta?.dn)) {   // the single choke point: no stage may send Red Table stock to a shop
      redBlocked += units;
      return;
    }
    if (SHOP_SET.has(to) && isBGrade(meta)) {   // seconds belong to the factory outlet, never a retail floor
      bgradeBlocked += units;
      return;
    }
    plan_.push({
      seq: 0,
      stage,
      stage_order: STAGE_ORDER[stage] || 99,
      from_loc: from,
      from_name: placeName(from),
      to_loc: to,
      to_name: placeName(to),
      barcode: bc,
      design_no: meta?.dn || "",
      design_desc: meta?.desc || "",
      category: meta?.cat || "",
      item_name: meta?.item || "",
      colour: meta?.col || "",
      size: meta?.size || "",
      units,
      value_pkr: Math.round(units * (meta?.prime || 0)),
      days_at_source: ageAt(from, bc),
      why,
      note,
    });
  };
  for (const [code, items] of pulls) {
    for (const item of items) {
      add("pull-back", code, FACTORY, item.row.bc, item.take, "colour dead 90d at this shop", `whole set: ${item.cwSizes} sizes, ${item.cwOh}u · ${isRed(item.row.dn) ? "Red Table -> e-commerce" : item.disposition === "discount" ? "dead everywhere -> discount" : `redeploy -> ${item.destName || "central"}`}`);
    }
  }
  for (const move of basicsMoves) add("basics", move.from, move.to, move.bc, move.units, "basics: 1.5-month cover per colour and size at the stocked rate", move.note);
  for (const hop of shopMoves) {
    add(hop.stage, hop.from, hop.to, hop.meta.bc, hop.units, hop.stage === "shortfall" ? "proven seller short here, warehouses out" : "colour dead at donor, sells at receiver", "routed via warehouse");
  }
  for (const line of sends) {
    add(line.move_type, line.from_loc, line.to_loc, line.barcode, line.transfer_units, line.move_type === "replenish" ? "shop short of a proven seller" : "stuck central stock -> a shop that sells it", `cover after: ${line.to_bc_cover_after >= 999 ? "-" : line.to_bc_cover_after} mo`);
  }
  for (const move of pushMoves) {
    add("push", FACTORY, move.shop, move.bc, move.units, "manual push: clearance + commission", `plan ${move.plan}${move.pct > 0 ? ` - ${move.pct}% bonus` : ""}${move.offer ? ` - ${move.offer}` : ""}`);
  }
  for (const refill of refills) {
    for (const item of refill.items) {
      for (const line of item.lines) {
        add("refill", line.from_loc, refill.loc, line.barcode, line.units,
          line.floor ? "category floor: minimum 4 per variant on the shelf" : "deepen an under-stocked seller",
          line.floor ? "MINIMUM SHELF (tester + empties count as stock) - room-exempt" : line.was_gap ? "FILLS AN EMPTY SIZE - rebuilds the run" : "depth by size demand");
      }
    }
  }

  // ---- launch: a design no shop has sold in a year, one piece per core size into the best shops for its category
  const soldSomewhere = new Set<string>();
  for (const [key, units] of bcLoc12) {
    const dn = metaOf.get(key.slice(key.indexOf("|") + 1))?.dn;
    if (units > 0 && dn) soldSomewhere.add(dn);
  }
  let launchUnits = 0;
  for (const dn of [...centralBcs.keys()].sort()) {
    if (launchUnits >= R.launchMaxUnits) break;
    if (soldSomewhere.has(dn) || basicsDesigns.has(dn) || isRed(dn)) continue;
    const entries = centralBcs.get(dn) || [];
    const first = metaOf.get(entries[0]?.bc || "");
    if (!first) continue;
    const label = `${first.item} ${first.desc} ${first.cat}`;
    if (NONSELL_CAT.test(first.cat) || NONSELL_NAME.test(label) || /reject|-rej\b/i.test(label)) continue;
    const core = entries.filter((entry) => left(entry) >= 1 && R.launchCoreSizes.includes((metaOf.get(entry.bc)?.size || "").trim().toUpperCase()));
    const sizes = [...new Set(core.map((entry) => metaOf.get(entry.bc)?.size || ""))];
    if (sizes.length < 3) continue;   // a real run, not two odd sizes
    const targets = SHOP_CODES
      .map((code) => ({ code, sold: catShop30.get(`${first.cat}|${code}`) || 0 }))
      .filter((entry) => entry.sold > 0 && (shopRoom.get(entry.code) || 0) >= LAUNCH_UNITS)
      .sort((a, b) => b.sold - a.sold)
      .slice(0, R.launchShops);
    for (const target of targets) {
      for (const size of sizes) {
        if ((shopRoom.get(target.code) || 0) < 1) break;
        const source = core.find((entry) => (metaOf.get(entry.bc)?.size || "") === size && left(entry) >= 1);
        if (!source) continue;
        const units = Math.min(R.launchPerSize, left(source));
        source.taken += units;
        bump(shopRoom, target.code, -units);
        launchUnits += units;
        add("launch", source.loc, target.code, source.bc, units, "new design - nobody sells it yet", `core-size test run into a top ${first.cat} shop; about 4 in 5 past launches sold within 90 days`);
      }
    }
  }

  // ---- identical lines become one, then the execution order
  const merged = new Map<string, MoveLine & { notes: Set<string> }>();
  for (const line of plan_) {
    const key = `${line.stage}|${line.from_loc}|${line.to_loc}|${line.barcode}`;
    const found = merged.get(key);
    if (!found) merged.set(key, { ...line, notes: new Set(line.note ? [line.note] : []) });
    else {
      found.units += line.units;
      found.value_pkr += line.value_pkr;
      if (line.note) found.notes.add(line.note);
    }
  }
  plan_ = [...merged.values()].map(({ notes, ...line }) => ({ ...line, note: [...notes].sort().join(" + ") }));
  plan_.sort((a, b) => a.stage_order - b.stage_order || a.from_name.localeCompare(b.from_name) || a.to_name.localeCompare(b.to_name)
    || a.design_no.localeCompare(b.design_no) || a.colour.localeCompare(b.colour) || sizeRank(a.size) - sizeRank(b.size));

  // ---- ceiling fit: a shop that would end over its ceiling has its lowest-priority inbound lines held back, never hidden
  const ceilingFit: string[] = [];
  for (const code of SHOP_CODES) {
    const cap = capOf(code);
    if (cap <= 0) continue;
    const inbound = plan_.filter((line) => line.to_loc === code);
    const out = plan_.filter((line) => line.from_loc === code).reduce((sum, line) => sum + line.units, 0);
    let over = (shopTotal.get(code) || 0) + inbound.reduce((sum, line) => sum + line.units, 0) - out - cap;
    if (over <= 0) continue;
    let trimmed = 0;
    for (const line of inbound.sort((a, b) => b.stage_order - a.stage_order || a.value_pkr - b.value_pkr)) {
      if (over <= 0) break;
      const cut = Math.min(line.units, over);
      const each = line.units > 0 ? line.value_pkr / line.units : 0;
      line.units -= cut;
      line.value_pkr = Math.round(each * line.units);
      line.note = `${line.note ? `${line.note} | ` : ""}ceiling fit: ${cut} unit(s) held back, shop at its ceiling`;
      over -= cut;
      trimmed += cut;
    }
    ceilingFit.push(`${placeName(code)}: ${trimmed} inbound unit(s) held back so it ends at its ceiling of ${cap}`);
  }
  plan_ = plan_.filter((line) => line.units > 0);
  plan_.forEach((line, i) => { line.seq = i + 1; });

  const byStage: Record<string, number> = {};
  for (const key of Object.keys(STAGE_ORDER)) byStage[key] = 0;
  for (const line of plan_) byStage[line.stage] = (byStage[line.stage] || 0) + line.units;

  // ------------------------------------------------------------------------------------------------ before and after
  // The same floors measured twice: as they stand, and as they would stand if every line were carried out.
  const before = new Map<string, number>();
  const sold90At = new Map<string, number>();
  for (const row of floor) {
    bump(before, `${row.loc}|${row.bc}`, row.oh);
    bump(sold90At, `${row.loc}|${row.bc}`, row.u90);
  }
  const after = new Map(before);
  const launchIn = new Map<string, number>();
  for (const line of plan_) {
    if (SHOP_SET.has(line.from_loc)) bump(after, `${line.from_loc}|${line.barcode}`, -line.units);
    if (SHOP_SET.has(line.to_loc)) bump(after, `${line.to_loc}|${line.barcode}`, line.units);
    if (line.stage === "launch") bump(launchIn, `${line.to_loc}|${line.barcode}`, line.units);
  }
  type Floor = { loc: string; name: string; capacity: number; units_before: number; units_after: number; value_before: number; value_after: number; dead_units_before: number; dead_units_after: number; new_test_units: number; gaps_before: number; gaps_after: number; cw_total: number; cw_complete_before: number; cw_complete_after: number; in: number; out: number };
  const floors = new Map<string, Floor>();
  for (const code of SHOP_CODES) {
    floors.set(code, { loc: code, name: placeName(code), capacity: capOf(code), units_before: 0, units_after: 0, value_before: 0, value_after: 0, dead_units_before: 0, dead_units_after: 0, new_test_units: 0, gaps_before: 0, gaps_after: 0, cw_total: 0, cw_complete_before: 0, cw_complete_after: 0, in: 0, out: 0 });
  }
  const split = (key: string) => [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
  for (const [key, units] of before) {
    const [loc, bc] = split(key);
    const shop = floors.get(loc);
    if (!shop) continue;
    shop.units_before += units;
    shop.value_before += units * (metaOf.get(bc)?.prime || 0);
    if ((sold90At.get(key) || 0) <= 0) shop.dead_units_before += units;
  }
  for (const [key, raw] of after) {
    const [loc, bc] = split(key);
    const shop = floors.get(loc);
    if (!shop) continue;
    const units = Math.max(0, raw);
    shop.units_after += units;
    shop.value_after += units * (metaOf.get(bc)?.prime || 0);
    // a launched piece has no sales at that shop by definition: it is a test placement, not dead stock
    const test = Math.min(launchIn.get(key) || 0, units);
    shop.new_test_units += test;
    if ((sold90At.get(key) || 0) <= 0) shop.dead_units_after += Math.max(0, units - test);
  }
  // gaps and complete runs are counted only over colours that still sell at that shop: a dead colour leaving is a
  // cleared rail, not a broken run
  const runs = new Map<string, { loc: string; n: number; okBefore: number; okAfter: number }>();
  for (const [key, units] of bcLoc12) {
    if (units <= 0) continue;
    const [loc, bc] = split(key);
    const shop = floors.get(loc);
    const meta = metaOf.get(bc);
    if (!shop || !meta?.dn) continue;
    const colourKey = `${loc}|${meta.dn}|${meta.col}`;
    if ((colourLive90.get(colourKey) || 0) <= 0) continue;
    const heldBefore = before.get(key) || 0;
    const heldAfter = after.get(key) || 0;
    if (heldBefore <= 0) shop.gaps_before += 1;
    if (heldAfter <= 0) shop.gaps_after += 1;
    const run = runs.get(colourKey) || { loc, n: 0, okBefore: 0, okAfter: 0 };
    run.n += 1;
    if (heldBefore > 0) run.okBefore += 1;
    if (heldAfter > 0) run.okAfter += 1;
    runs.set(colourKey, run);
  }
  for (const run of runs.values()) {
    if (run.n < 2) continue;   // a one-size colour has no run to complete
    const shop = floors.get(run.loc) as Floor;
    shop.cw_total += 1;
    if (run.okBefore === run.n) shop.cw_complete_before += 1;
    if (run.okAfter === run.n) shop.cw_complete_after += 1;
  }
  for (const line of plan_) {
    const to = floors.get(line.to_loc);
    const from = floors.get(line.from_loc);
    if (to) to.in += line.units;
    if (from) from.out += line.units;
  }
  const beforeAfter = [...floors.values()]
    .map((shop) => ({ ...shop, value_before: Math.round(shop.value_before), value_after: Math.round(shop.value_after) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const total = (key: keyof Floor) => beforeAfter.reduce((sum, shop) => sum + num(shop[key]), 0);

  // ------------------------------------------------------------------------------------------------ reports
  const overcap: ShopOvercap[] = [];
  for (const code of SHOP_CODES) {
    const cap = capOf(code);
    if (cap <= 0) continue;
    const items = pulls.get(code) || [];
    const onHand = shopTotal.get(code) || 0;
    const pull = items.reduce((sum, item) => sum + item.take, 0);
    const residual = Math.max(0, onHand - cap - pull);
    if (pull < 1 && residual < 1) continue;
    overcap.push({
      loc: code,
      name: placeName(code),
      on_hand: onHand,
      capacity: cap,
      over_by: Math.max(0, onHand - cap),
      residual_over: residual,
      pull_back_units: pull,
      items: items.slice(0, 2000).map((item) => ({ barcode: item.row.bc, design_no: item.row.dn, pull_units: item.take, cw_sizes: item.cwSizes, cw_stock: item.cwOh, disposition: item.disposition, dest_name: item.destName })),
    });
  }
  overcap.sort((a, b) => b.over_by - a.over_by);

  const gapRows = [...gaps.values()]
    .map((gap) => ({
      ...gap,
      shops_short: gap.shops.length,
      reason: gap.central_held <= 0
        ? "central holds none of this size - buy or produce"
        : gap.central_left <= 0
          ? "central had some but it was all allocated to other shops - under-supplied"
          : "held back: would exceed this size's own 2-month cover here",
    }))
    .sort((a, b) => b.shops_short - a.shops_short || b.demand_12mo - a.demand_12mo)
    .slice(0, 400);

  // ---- self-audit: the plan is a work order, so check it before anyone executes it
  const issues: string[] = [];
  // A shop with no ceiling gets no refill and is never checked for being over-full, so say it instead of planning quietly without it.
  const noCeiling = SHOP_CODES.filter((code) => capOf(code) <= 0);
  if (!capacityDoc) issues.push("The shop capacity ceilings could not be read, so this plan was built with no ceiling for any shop: nothing is sent to a shop and no shop is checked for being over-full.");
  else if (noCeiling.length) issues.push(`No capacity ceiling is saved for ${noCeiling.map((code) => placeName(code)).join(", ")}: the plan sends ${noCeiling.length === 1 ? "it" : "them"} nothing and does not check ${noCeiling.length === 1 ? "it" : "them"} for being over-full. Add the ceiling under Settings > Shop capacity.`);
  // The plan-level checks (duplicates, self-moves, missing barcode or size, a colour still selling, packaging, rejects to a
  // shop, a source asked for more than it holds, a shop sent over its ceiling), from lib/plan-audit.ts.
  const held = new Map<string, number>();
  for (const [key, row] of rowAt) held.set(key, row.oh);
  for (const entries of pool.values()) for (const entry of entries) held.set(`${entry.loc}|${entry.bc}`, entry.onhand);
  const colourSold90 = new Map<string, number>();
  for (const row of state) if (SHOP_SET.has(row.loc) && row.u90 > 0) bump(colourSold90, `${row.loc}|${row.dn}|${row.col}`, row.u90);
  const audited = auditPlanLines(plan_, {
    shops: SHOP_SET,
    held,
    capacity: new Map(SHOP_CODES.map((code) => [code, capOf(code)])),
    onHand: shopTotal,
    colourSold90,
    nonSellable: (line) => NONSELL_CAT.test(line.category) || NONSELL_NAME.test(`${line.item_name} ${line.design_desc}`),
    name: placeName,
  });
  issues.push(...audited.issues.map(formatIssue));
  const auditNotes = audited.notes;

  const locations: Record<string, { name: string; type: string }> = {};
  for (const shop of SHOPS) locations[shop.code] = { name: shop.name, type: "shop" };
  locations[FACTORY] = { name: "Central warehouse (Factory)", type: "warehouse" };
  locations[ECOM] = { name: "E-commerce", type: "ecommerce" };

  const deadValue = plan.dead_value_pkr;
  const dead = plan.dead_stock;
  const floorUnits = total("units_before");
  const factoryUnits = state.filter((row) => row.loc === FACTORY).reduce((sum, row) => sum + row.oh, 0);
  const available = [...pool.values()].reduce((sum, list) => sum + list.reduce((inner, entry) => inner + Math.max(0, left(entry)), 0), 0);

  return {
    refreshed_at: stamp(),
    source: "GTech live - stock, 30/90 day sales, 12 month size mix, receipts, stock on the road, push plans",
    totals: {
      on_hand_units: floorUnits,
      on_hand_floor: floorUnits,
      on_hand_warehouse: factoryUnits,
      on_hand_factory: factoryUnits,
      dead_stock_value_pkr: deadValue,
      dead_stock_units: plan.dead_units,
      dead_stock_designs: dead.length,
      transfer_recs: sends.length,
      transfer_value_unlocked_pkr: sends.reduce((sum, row) => sum + row.value_unlocked_pkr, 0),
      trapped_sales_pkr_30d: sends.reduce((sum, row) => sum + row.recovered_sales_pkr, 0),
      open_production_orders: new Set(plan.in_line_production.map((line) => line.po_no)).size,
      pcs_on_order: plan.in_line_production.reduce((sum, line) => sum + line.remaining, 0),
      committed_production_pkr: plan.in_line_production.reduce((sum, line) => sum + line.amount_pkr, 0),
      designs_to_produce: plan.production_plan.filter((row) => row.suggested_produce > 0).length,
      suggested_production_pcs: plan.production_plan.reduce((sum, row) => sum + row.suggested_produce, 0),
      slow_movers_value_pkr: deadValue,
    },
    locations,
    movement_plan: plan_,
    movement_plan_summary: {
      lines: plan_.length,
      units: plan_.reduce((sum, line) => sum + line.units, 0),
      value_pkr: plan_.reduce((sum, line) => sum + line.value_pkr, 0),
      by_stage: byStage,
      refill_units_size_allocated: refillStats.placed,
      refill_units_filling_empty_size: refillStats.gapFill,
      refill_units_unplaced: refillStats.unplaced,
      push_plans_live: pushPlans,
      push_units_reserved: pushMoves.reduce((sum, move) => sum + move.units, 0),
      push_unfilled: pushUnfilled,
      category_floor: { rule: "minimum 4 per variant on the shelf (perfume)", all_shops: true, designs: floorDesigns.size, dead_designs: floorDead, lines: floorStats.lines, need_units: floorStats.need, sent_units: floorStats.sent, unmet_no_central_units: floorStats.noCentral },
      basics: {
        cover_months: R.basicsCoverMonths,
        ecom_months: R.basicsEcomMonths,
        needs: basics.needs,
        need_units: basics.need_units,
        sent_units: basics.sent_units,
        ecom_sent: 0,
        ecom_reserved: basics.ecom_reserved,
        unmet_units: basics.unmet_units,
        on_road_counted: basics.on_road_counted,
        kept_from_pull_back_units: basics.kept_units,
        dead_colours_skipped: basics.dead_colours_skipped,
      },
      bgrade_blocked_units: bgradeBlocked,
      red_table_designs: redDesigns.size,
      red_table_blocked_units: redBlocked,
      pull_back_too_young_units: tooYoung,
      central_units_still_free: available,
    },
    before_after: beforeAfter,
    before_after_totals: {
      units_before: total("units_before"),
      units_after: total("units_after"),
      dead_before: total("dead_units_before"),
      dead_after: total("dead_units_after"),
      new_test_units: total("new_test_units"),
      gaps_before: total("gaps_before"),
      gaps_after: total("gaps_after"),
      cw_total: total("cw_total"),
      cw_complete_before: total("cw_complete_before"),
      cw_complete_after: total("cw_complete_after"),
      value_before: total("value_before"),
      value_after: total("value_after"),
      shops_over_ceiling_before: beforeAfter.filter((shop) => shop.capacity > 0 && shop.units_before > shop.capacity).length,
      shops_over_ceiling_after: beforeAfter.filter((shop) => shop.capacity > 0 && shop.units_after > shop.capacity).length,
    },
    unfulfilled_sizes: gapRows,
    transfer_recs: sends,
    shop_rebalance: shopMoves.map((hop) => ({
      design_no: hop.meta.dn,
      design_desc: hop.meta.desc,
      category: hop.meta.cat,
      item_name: hop.meta.item,
      barcode: hop.meta.bc,
      colour: hop.meta.col,
      size: hop.meta.size,
      from_loc: hop.from,
      from_name: placeName(hop.from),
      from_stock: hop.from_stock,
      from_units_30d: hop.from_u30,
      days_at_from: ageAt(hop.from, hop.meta.bc),
      to_loc: hop.to,
      to_name: placeName(hop.to),
      to_stock: hop.to_stock,
      to_units_30d: hop.to_u30,
      units: hop.units,
      value_pkr: hop.value,
      route: "via_warehouse",
      move_type: hop.stage,
      recovered_sales_pkr: hop.recovered,
    })),
    shop_overcap: overcap,
    shop_refill: refills
      .sort((a, b) => b.opportunity_units - a.opportunity_units)
      .map((refill) => ({ ...refill, items: refill.items.slice(0, 300).map((item) => ({ ...item, lines: undefined })) })),
    plan_ceiling_fit: ceilingFit,
    self_audit: {
      passed: issues.length === 0,
      checks: PLAN_CHECKS.length,
      issues: issues.slice(0, 40),
      notes: [
        ...auditNotes.slice(0, 20),
        "Every line is drawn against one warehouse ledger and one shop-floor ledger, so no piece is promised twice.",
        `B-grade and reject lines are blocked from any shop floor (${bgradeBlocked} unit(s) held back this run).`,
        `Red Table designs (${redDesigns.size}) are e-commerce only: no stage sends them to a shop (${redBlocked} unit(s) stopped at the last check).`,
        `${tooYoung} dead-looking unit(s) were left on the floor because they have been there under ${PULL_MIN_AGE_DAYS} days.`,
      ],
    },
    dead_stock: dead.slice(0, 60),
  };
}

export async function getMoveFeed(): Promise<MoveFeed> {
  return cached("feed:planning-move", FRESH_MS_10_MIN / 1000, build, SERVE_STALE);
}
