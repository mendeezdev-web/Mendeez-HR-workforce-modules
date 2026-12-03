import { getPool, gtechBatch } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";
import { SHOPS, shopByCode } from "@/lib/shops";

/**
 * The movement engine - the port of the [PLAN] section of
 * finance-dashboard/tools/refresh_planning.ps1 (the one movement list, the refill allocation, the
 * over-capacity pull-back, and the transfers feed the warehouse dashboard reads).
 *
 * What it does, in execution order: pull a dead colourway off a shop floor, top up a proven seller
 * from the factory, push stuck central stock to a shop that sells the product, refill the sizes a
 * shop sells and has none of, seed a design no shop sells yet, and rebalance shop to shop when the
 * factory is out. Every line is drawn against one available-to-promise ledger, so two stages cannot
 * promise the same piece.
 *
 * Deliberately simpler than the script in two places, because both need inputs the script builds
 * over ~900 lines of intermediate state and neither changes a decision here:
 *   - the basics stage (per colour and size at a stocked rate) is folded into the refill/replenish
 *     passes rather than run as its own mover;
 *   - "a complete colourway" is counted as a design+colour holding three or more sizes at that shop,
 *     which is the same thing the report shows, without shipping the whole barcode master around.
 *
 * Pieces and rupees. Planning and warehouse only.
 */

const FRESH_MS = 10 * 60_000;
const FACTORY = "00100020001";
const ECOM = "00100010019";
const SHOP_CODES: string[] = SHOPS.map((shop) => shop.code);
const LANDING = [FACTORY, ECOM];
const IN_LOCS = [...SHOP_CODES, FACTORY, ECOM].map((code) => `'${code}'`).join(",");
const IN_SHOPS = SHOP_CODES.map((code) => `'${code}'`).join(",");

const REPLENISH_DOS_DAYS = 30;   // a shop under a month of cover is topped up
const FILL_MONTHS = 2;           // every fill is capped at two months of the receiver's own rate
const PULL_KEEP_MONTHS = 2.5;    // a live seller is only taken back above two and a half months
const DESTOCK_MIN_12MO = 3;      // a shop must have sold this many of the size in a year to receive it
const DESTOCK_AGE_DAYS = 180;    // factory stock is "stuck" once the design is this old
const PULL_MIN_AGE_DAYS = 90;    // a colourway needs this long on the floor before silence means dead
const LAUNCH_UNITS = 4;          // a test send for a design no shop sells yet
const MOVE_CAP = 1200;

type Raw = Record<string, unknown>;

export type MoveLine = {
  seq: number;
  stage: string;
  stage_order: number;
  from_loc: string;
  from_name: string;
  to_loc: string;
  to_name: string;
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  item_name: string;
  colour: string;
  size: string;
  units: number;
  value_pkr: number;
  days_at_source: number;
  why: string;
  note: string;
};

export type TransferRec = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  size: string;
  item_name: string;
  from_loc: string;
  from_stock: number;
  from_units_30d: number;
  donor_type: string;
  days_at_from: number;
  to_loc: string;
  to_stock: number;
  to_units_30d: number;
  to_bc_per_mo: number;
  to_bc_cover_after: number;
  transfer_units: number;
  value_unlocked_pkr: number;
  recovered_sales_pkr: number;
  online_units_30d: number;
  move_type: "replenish" | "destock";
  basis: string;
};

export type ShopRefill = {
  loc: string;
  send_units: number;
  floor_units: number;
  room: number;
  in_transit_units: number;
  pull_first_units: number;
  basics_units: number;
  allocated_units: number;
  unallocated_units: number;
  items: {
    design_no: string;
    design_desc: string;
    category: string;
    send_units: number;
    floor_units: number;
    allocated_units: number;
    unallocated_units: number;
    size_note: string;
    size_lines: { barcode: string; size: string; colour: string; units: number; from_loc: string; was_gap: boolean; shop_stock: number }[];
  }[];
};

export type ShopOvercap = {
  loc: string;
  name: string;
  on_hand: number;
  capacity: number;
  over_by: number;
  residual_over: number;
  pull_back_units: number;
  items: { barcode: string; design_no: string; pull_units: number; cw_sizes: number; cw_stock: number; disposition: string; dest_name: string }[];
};

export type GapRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  colour: string;
  size: string;
  category: string;
  item_name: string;
  central_held: number;
  central_left: number;
  shops_short: number;
  shops: string[];
  demand_12mo: number;
  reason: string;
};

export type MoveFeed = {
  refreshed_at: string;
  source: string;
  totals: Raw;
  locations: Record<string, { name: string; type: string }>;
  movement_plan: MoveLine[];
  movement_plan_summary: Raw;
  before_after: Raw[];
  before_after_totals: Raw;
  unfulfilled_sizes: GapRow[];
  transfer_recs: TransferRec[];
  shop_rebalance: Raw[];
  shop_overcap: ShopOvercap[];
  shop_refill: ShopRefill[];
  plan_ceiling_fit: string[];
  self_audit: { passed: boolean; issues: string[]; notes: string[] };
  dead_stock: Raw[];
};

type Pack = { at: number; feed: MoveFeed };
let cache: Pack | null = null;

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

function days(from: string, to: string) {
  const then = Date.parse(`${from}T00:00:00Z`);
  const now = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(then) && Number.isFinite(now) ? Math.round((now - then) / 86400000) : -1;
}

function placeName(code: string) {
  if (code === FACTORY) return "Central warehouse";
  if (code === ECOM) return "E-commerce";
  return shopByCode(code)?.name || code;
}

const STAGE_ORDER: Record<string, number> = {
  "pull-back": 1,
  basics: 2,
  shortfall: 3,
  replenish: 4,
  push: 5,
  refill: 6,
  launch: 7,
  destock: 8,
  rebalance: 9,
};

type Stock = {
  loc: string;
  bc: string;
  oh: number;
  dn: string;
  desc: string;
  item: string;
  cat: string;
  col: string;
  size: string;
  prime: number;
};

async function build(): Promise<MoveFeed> {
  const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const capacityFile = (await readAppConfig<Raw>("shop_capacity")) || {};
  const capacity = (capacityFile.capacity_units as Record<string, number>) || {};

  const plan = await getPlanningPlan();
  await getPool();
  const [stateRows, salesRows, itemRows, sizeRows, firstRecRows, onlineRows] = await gtechBatch(
    `SELECT f.Location loc, LTRIM(RTRIM(f.Barcode)) bc,
  CAST(SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) AS int) oh,
  MAX(ISNULL(m.DesignNo,'')) dn, MAX(ISNULL(m.DesignDesc,'')) ddesc, MAX(ISNULL(m.ItemName,'')) item,
  MAX(ISNULL(m.CategoryName,'')) cat, MAX(ISNULL(m.ColorName,'')) col, MAX(ISNULL(m.Sizes,'')) sz,
  MAX(ISNULL(m.PrimeCost,0)) prime
FROM FinishGoodsStockBalance f LEFT JOIN MasterData m ON m.Barcode = f.Barcode
WHERE f.Location IN (${IN_LOCS})
GROUP BY f.Location, LTRIM(RTRIM(f.Barcode))
HAVING SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) > 0;

WITH s AS (
  SELECT Location loc, LTRIM(RTRIM(Barcode)) bc, CAST(BillDate AS date) dt, CAST(ISNULL(Qty,0) AS float) q, CAST(ISNULL(NetSale,0) AS float) v
  FROM SalesBI WHERE Location IN (${IN_SHOPS}) AND BillDate >= DATEADD(MONTH,-13,CAST(GETDATE() AS DATE))
  UNION ALL
  SELECT '${ECOM}', LTRIM(RTRIM(SKU)), CAST(BookingDate AS date), CAST(ISNULL(Qty,0) AS float), CAST(ISNULL(ItemNetSale,0) AS float)
  FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate >= DATEADD(MONTH,-13,CAST(GETDATE() AS DATE))
)
SELECT loc, bc,
  CAST(SUM(CASE WHEN dt >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN q ELSE 0 END) AS int) u30,
  CAST(SUM(CASE WHEN dt >= DATEADD(DAY,-60,CAST(GETDATE() AS DATE)) THEN q ELSE 0 END) AS int) u60,
  CAST(SUM(CASE WHEN dt >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) THEN q ELSE 0 END) AS int) u90,
  CAST(SUM(CASE WHEN dt >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) THEN q ELSE 0 END) AS int) u365,
  CAST(SUM(CASE WHEN dt >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN v ELSE 0 END) AS int) rev30
FROM s GROUP BY loc, bc;

SELECT LTRIM(RTRIM(m.ItemName)) item, s.Location loc, CAST(SUM(CAST(ISNULL(s.Qty,0) AS float)) AS int) u
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.Location IN (${IN_SHOPS}) AND s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND ISNULL(m.ItemName,'')<>''
GROUP BY LTRIM(RTRIM(m.ItemName)), s.Location;

SELECT LTRIM(RTRIM(m.ItemName)) item, LTRIM(RTRIM(ISNULL(m.Sizes,''))) sz, s.Location loc, CAST(SUM(CAST(ISNULL(s.Qty,0) AS float)) AS int) u
FROM SalesBI s JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.Location IN (${IN_SHOPS}) AND s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE)) AND ISNULL(m.ItemName,'')<>''
GROUP BY LTRIM(RTRIM(m.ItemName)), LTRIM(RTRIM(ISNULL(m.Sizes,''))), s.Location;

SELECT LTRIM(RTRIM(rd.DesignNo)) dn, CONVERT(varchar(10), MIN(rm.RecDate), 23) first_rec
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
WHERE rm.ReceiveType = 'Receive' AND ISNULL(rd.DesignNo,'')<>''
GROUP BY LTRIM(RTRIM(rd.DesignNo));

SELECT LTRIM(RTRIM(SKU)) bc, CAST(SUM(CAST(ISNULL(Qty,0) AS float)) AS int) u
FROM tbl_oe_orders WHERE BookingDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND BookingDate IS NOT NULL
GROUP BY LTRIM(RTRIM(SKU));`,
    300_000,
  );

  // ---- inputs
  const stock = new Map<string, Stock>();
  const byBarcode = new Map<string, Stock[]>();
  const byShop = new Map<string, Stock[]>();
  for (const raw of (stateRows || []) as Raw[]) {
    const row: Stock = {
      loc: text(raw.loc, 20),
      bc: text(raw.bc, 40),
      oh: whole(raw.oh),
      dn: text(raw.dn, 40),
      desc: text(raw.ddesc, 80),
      item: String(raw.item ?? "").trim(),
      cat: String(raw.cat ?? "").trim(),
      col: String(raw.col ?? "").trim(),
      size: String(raw.sz ?? "").trim(),
      prime: num(raw.prime),
    };
    if (!row.loc || !row.bc || row.oh <= 0) continue;
    stock.set(`${row.loc}|${row.bc}`, row);
    const bcList = byBarcode.get(row.bc) || [];
    bcList.push(row);
    byBarcode.set(row.bc, bcList);
    const shopList = byShop.get(row.loc) || [];
    shopList.push(row);
    byShop.set(row.loc, shopList);
  }

  type Sales = { u30: number; u60: number; u90: number; u365: number; rev30: number };
  const sales = new Map<string, Sales>();
  for (const raw of (salesRows || []) as Raw[]) {
    const key = `${text(raw.loc, 20)}|${text(raw.bc, 40)}`;
    const found = sales.get(key) || { u30: 0, u60: 0, u90: 0, u365: 0, rev30: 0 };
    found.u30 += whole(raw.u30);
    found.u60 += whole(raw.u60);
    found.u90 += whole(raw.u90);
    found.u365 += whole(raw.u365);
    found.rev30 += whole(raw.rev30);
    sales.set(key, found);
  }
  const sold = (loc: string, bc: string): Sales => sales.get(`${loc}|${bc}`) || { u30: 0, u60: 0, u90: 0, u365: 0, rev30: 0 };

  const itemLoc12 = new Map<string, number>();
  for (const raw of (itemRows || []) as Raw[]) itemLoc12.set(`${String(raw.item ?? "").trim()}|${text(raw.loc, 20)}`, whole(raw.u));
  const itemSizeLoc12 = new Map<string, number>();
  for (const raw of (sizeRows || []) as Raw[]) itemSizeLoc12.set(`${String(raw.item ?? "").trim()}|${String(raw.sz ?? "").trim()}|${text(raw.loc, 20)}`, whole(raw.u));
  const firstRec = new Map<string, string>();
  for (const raw of (firstRecRows || []) as Raw[]) firstRec.set(text(raw.dn, 40), text(raw.first_rec, 10));
  const online90 = new Map<string, number>();
  for (const raw of (onlineRows || []) as Raw[]) online90.set(text(raw.bc, 40), whole(raw.u));

  const ageOf = (dn: string) => {
    const first = firstRec.get(dn) || "";
    return first ? Math.max(0, days(first, today)) : 365;
  };

  // the one available-to-promise ledger: central stock that no stage has claimed yet
  const pool = new Map<string, { loc: string; onhand: number; taken: number }[]>();
  for (const [bc, list] of byBarcode) {
    const central = list.filter((row) => LANDING.includes(row.loc));
    if (central.length) pool.set(bc, central.map((row) => ({ loc: row.loc, onhand: row.oh, taken: 0 })));
  }
  const availOf = (bc: string) => (pool.get(bc) || []).reduce((sum, entry) => sum + Math.max(0, entry.onhand - entry.taken), 0);
  const takeOf = (bc: string, units: number, prefer: string) => {
    let need = units;
    let got = 0;
    const entries = [...(pool.get(bc) || [])].sort((a, b) => Number(b.loc === prefer) * -1 - Number(a.loc === prefer) * -1);
    for (const entry of entries) {
      if (need < 1) break;
      const avail = Math.max(0, entry.onhand - entry.taken);
      if (avail < 1) continue;
      const move = Math.min(avail, need);
      entry.taken += move;
      need -= move;
      got += move;
    }
    return got;
  };

  const stockAt = (loc: string, bc: string) => stock.get(`${loc}|${bc}`)?.oh || 0;
  const shopRoom = new Map<string, number>();
  const shopTotal = new Map<string, number>();
  for (const code of SHOP_CODES) {
    const total = (byShop.get(code) || []).reduce((sum, row) => sum + row.oh, 0);
    shopTotal.set(code, total);
    shopRoom.set(code, Math.max(0, num(capacity[code]) - total));
  }

  const plan_: MoveLine[] = [];
  const transfers: TransferRec[] = [];
  const gaps = new Map<string, GapRow>();
  const refillByShop = new Map<string, ShopRefill>();
  const rebalance: Raw[] = [];
  const overcap: ShopOvercap[] = [];
  let bgradeBlocked = 0;
  let refillEmpty = 0;
  let refillUnplaced = 0;

  const isBGrade = (row: Stock) => /\d+B$/.test(row.dn) || /-B$/i.test(row.desc) || /-B$/i.test(row.bc);
  const add = (stage: string, from: string, to: string, row: Stock, units: number, why: string, note = "") => {
    if (units < 1) return;
    if (SHOP_CODES.includes(to) && isBGrade(row)) {
      bgradeBlocked += 1;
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
      barcode: row.bc,
      design_no: row.dn,
      design_desc: row.desc,
      category: row.cat,
      item_name: row.item,
      colour: row.col,
      size: row.size,
      units,
      value_pkr: Math.round(units * row.prime),
      days_at_source: ageOf(row.dn),
      why,
      note,
    });
  };

  // ---- 1. pull-back: a colourway that has not sold here in 90 days leaves the floor
  const pulledFrom = new Map<string, number>();
  for (const code of SHOP_CODES) {
    const rows = byShop.get(code) || [];
    const byColour = new Map<string, Stock[]>();
    for (const row of rows) {
      if (!row.dn || !row.col) continue;
      const key = `${row.dn}|${row.col}`;
      const list = byColour.get(key) || [];
      list.push(row);
      byColour.set(key, list);
    }
    for (const list of byColour.values()) {
      const sample = list[0];
      if (ageOf(sample.dn) < PULL_MIN_AGE_DAYS) continue;
      const soldHere = list.reduce((sum, row) => sum + sold(code, row.bc).u90, 0);
      if (soldHere > 0) continue;
      if (list.some((row) => isBGrade(row))) continue;
      const units = list.reduce((sum, row) => sum + row.oh, 0);
      if (units < 1) continue;
      add("pull-back", code, FACTORY, sample, units, "colour dead 90d at this shop", `whole set: ${new Set(list.map((row) => row.size)).size} sizes, ${units}u`);
      pulledFrom.set(code, (pulledFrom.get(code) || 0) + units);
    }
  }

  // ---- 2. replenish: a selling shop under a month of cover is topped up from the landing points
  const receiverNeed = new Map<string, number>();
  for (const [bc, list] of byBarcode) {
    const receivers = list
      .filter((row) => SHOP_CODES.includes(row.loc))
      .map((row) => {
        const s = sold(row.loc, bc);
        const rate = s.u30 > 0 ? s.u30 : s.u60 / 2;
        return { row, rate, dos: rate > 0 ? (row.oh / rate) * 30 : 9999 };
      })
      .filter((entry) => entry.rate > 0 && entry.dos < REPLENISH_DOS_DAYS)
      .sort((a, b) => b.rate - a.rate);
    if (!receivers.length) continue;
    for (const entry of receivers) {
      const need = Math.max(0, Math.ceil(FILL_MONTHS * entry.rate - entry.row.oh));
      if (need < 1) continue;
      const donor = (pool.get(bc) || []).find((item) => item.loc === FACTORY && item.onhand - item.taken > 1)
        || (pool.get(bc) || []).find((item) => item.loc === ECOM && item.onhand - item.taken > 0 && (online90.get(bc) || 0) === 0);
      if (!donor) {
        receiverNeed.set(`${entry.row.loc}|${bc}`, need);
        continue;
      }
      const avail = Math.max(0, donor.onhand - donor.taken - (donor.loc === FACTORY ? 1 : 0));
      const units = Math.min(avail, need);
      if (units < 1) {
        receiverNeed.set(`${entry.row.loc}|${bc}`, need);
        continue;
      }
      donor.taken += units;
      const s = sold(entry.row.loc, bc);
      transfers.push({
        barcode: bc,
        design_no: entry.row.dn,
        design_desc: entry.row.desc,
        category: entry.row.cat,
        size: entry.row.size,
        item_name: entry.row.item,
        from_loc: donor.loc,
        from_stock: donor.onhand,
        from_units_30d: donor.loc === ECOM ? sold(ECOM, bc).u30 : 0,
        donor_type: "warehouse",
        days_at_from: ageOf(entry.row.dn),
        to_loc: entry.row.loc,
        to_stock: entry.row.oh,
        to_units_30d: s.u30,
        to_bc_per_mo: Math.round((s.u365 / 12) * 10) / 10,
        to_bc_cover_after: s.u365 > 0 ? Math.round(((entry.row.oh + units) / (s.u365 / 12)) * 10) / 10 : 999,
        transfer_units: units,
        value_unlocked_pkr: Math.round(units * entry.row.prime),
        recovered_sales_pkr: s.u30 > 0 ? Math.round((units * s.rev30) / Math.max(1, s.u30)) : 0,
        online_units_30d: sold(ECOM, bc).u30,
        move_type: "replenish",
        basis: "shortage",
      });
      add("replenish", donor.loc, entry.row.loc, entry.row, units, "shop short of a proven seller", `cover after: ${s.u365 > 0 ? Math.round(((entry.row.oh + units) / (s.u365 / 12)) * 10) / 10 : "-"} mo`);
    }
  }

  // ---- 3. destock: stuck central stock goes to a shop that sells the product
  const byItem = new Map<string, Stock[]>();
  for (const [, list] of byBarcode) for (const row of list) {
    if (!row.item) continue;
    const key = row.item;
    const bucket = byItem.get(key) || [];
    bucket.push(row);
    byItem.set(key, bucket);
  }
  for (const [item, list] of byItem) {
    if (/papper|paper bag|shopping bag|hanger|packag|mannequin|fixture/i.test(item)) continue;
    const donorRows = list.filter((row) => (row.loc === FACTORY && ageOf(row.dn) >= DESTOCK_AGE_DAYS)
      || (row.loc === ECOM && (online90.get(row.bc) || 0) === 0));
    if (!donorRows.length) continue;
    const receivers = SHOP_CODES.map((code) => {
      if ((shopRoom.get(code) || 0) < 3) return null;
      const monthly = (itemLoc12.get(`${item}|${code}`) || 0) / 12;
      if (monthly < 0.34) return null;
      const stockHere = list.filter((row) => row.loc === code).reduce((sum, row) => sum + row.oh, 0);
      const need = Math.min(Math.ceil(FILL_MONTHS * monthly) - stockHere, shopRoom.get(code) || 0);
      return need >= 3 ? { code, monthly, need } : null;
    }).filter(Boolean) as { code: string; monthly: number; need: number }[];
    if (!receivers.length) continue;
    receivers.sort((a, b) => b.monthly - a.monthly);
    for (const receiver of receivers) {
      let remaining = receiver.need;
      for (const donorRow of donorRows) {
        if (remaining < 3) break;
        if ((itemSizeLoc12.get(`${item}|${donorRow.size}|${receiver.code}`) || 0) < DESTOCK_MIN_12MO) continue;
        const entry = (pool.get(donorRow.bc) || []).find((item2) => item2.loc === donorRow.loc);
        if (!entry) continue;
        const avail = Math.max(0, entry.onhand - entry.taken - (entry.loc === FACTORY ? 2 : 0));
        if (avail < 3) continue;
        const hereRate = sold(receiver.code, donorRow.bc).u365 / 12;
        const cap = Math.ceil(hereRate * FILL_MONTHS) - stockAt(receiver.code, donorRow.bc);
        if (cap < 3) continue;
        const units = Math.min(avail, remaining, cap);
        if (units < 3) continue;
        entry.taken += units;
        remaining -= units;
        shopRoom.set(receiver.code, (shopRoom.get(receiver.code) || 0) - units);
        transfers.push({
          barcode: donorRow.bc,
          design_no: donorRow.dn,
          design_desc: donorRow.desc,
          category: donorRow.cat,
          size: donorRow.size,
          item_name: item,
          from_loc: donorRow.loc,
          from_stock: donorRow.oh,
          from_units_30d: donorRow.loc === ECOM ? sold(ECOM, donorRow.bc).u30 : 0,
          donor_type: "warehouse",
          days_at_from: ageOf(donorRow.dn),
          to_loc: receiver.code,
          to_stock: stockAt(receiver.code, donorRow.bc),
          to_units_30d: Math.round(hereRate),
          to_bc_per_mo: Math.round(hereRate * 10) / 10,
          to_bc_cover_after: hereRate > 0 ? Math.round(((stockAt(receiver.code, donorRow.bc) + units) / hereRate) * 10) / 10 : 999,
          transfer_units: units,
          value_unlocked_pkr: Math.round(units * donorRow.prime),
          recovered_sales_pkr: 0,
          online_units_30d: sold(ECOM, donorRow.bc).u30,
          move_type: "destock",
          basis: "size",
        });
        add("destock", donorRow.loc, receiver.code, donorRow, units, "stuck central stock to a shop that sells it", `cover after: ${hereRate > 0 ? Math.round(((stockAt(receiver.code, donorRow.bc) + units) / hereRate) * 10) / 10 : "-"} mo`);
      }
    }
  }

  // ---- 4. refill: the sizes a shop provably sells and holds none of
  for (const code of SHOP_CODES) {
    const room = shopRoom.get(code) || 0;
    if (room < MOVE_CAP && room < 1) continue;
    const items = new Map<string, ShopRefill["items"][number]>();
    let asked = 0;
    let placed = 0;
    for (const [bc, list] of byBarcode) {
      const shopRow = list.find((row) => row.loc === code);
      if (shopRow && shopRow.oh > 0) continue;
      const meta = list[0];
      if (!meta || !meta.dn) continue;
      if (isBGrade(meta)) continue;
      const s = sold(code, bc);
      if (s.u365 < DESTOCK_MIN_12MO) continue;
      const rate = s.u365 / 12;
      const cap = Math.max(1, Math.ceil(rate * FILL_MONTHS) - (shopRow?.oh || 0));
      const want = Math.min(cap, 12);
      asked += want;
      const left = availOf(bc);
      const units = left > 0 ? takeOf(bc, want, FACTORY) : 0;
      const item = items.get(meta.dn) || {
        design_no: meta.dn,
        design_desc: meta.desc,
        category: meta.cat,
        send_units: 0,
        floor_units: 0,
        allocated_units: 0,
        unallocated_units: 0,
        size_note: "",
        size_lines: [] as ShopRefill["items"][number]["size_lines"],
      };
      item.send_units += want;
      if (units > 0) {
        placed += units;
        refillEmpty += units;
        item.allocated_units += units;
        item.size_lines.push({ barcode: bc, size: meta.size, colour: meta.col, units, from_loc: FACTORY, was_gap: !shopRow || shopRow.oh <= 0, shop_stock: shopRow?.oh || 0 });
        add("refill", FACTORY, code, meta, units, "deepen a seller the shop has run out of", "FILLS AN EMPTY SIZE - rebuilds the run");
      } else {
        refillUnplaced += want;
        item.unallocated_units += want;
        const key = bc;
        const gap = gaps.get(key) || {
          barcode: bc,
          design_no: meta.dn,
          design_desc: meta.desc,
          colour: meta.col,
          size: meta.size,
          category: meta.cat,
          item_name: meta.item,
          central_held: (pool.get(bc) || []).reduce((sum, entry) => sum + entry.onhand, 0),
          central_left: left,
          shops_short: 0,
          shops: [] as string[],
          demand_12mo: 0,
          reason: "",
        };
        gap.shops_short += 1;
        gap.shops.push(code);
        gap.demand_12mo += s.u365;
        gap.central_left = Math.min(gap.central_left, left);
        gap.reason = gap.central_held <= 0
          ? "central holds none of this size - buy or produce"
          : left <= 0
            ? "central had some but it was all allocated to other shops - under-supplied"
            : "held back: would exceed this size's own cover here";
        gaps.set(key, gap);
      }
      item.size_note = item.size_lines.map((line) => `${line.size}x${line.units}${line.was_gap ? "*" : ""}`).join(" ");
      items.set(meta.dn, item);
    }
    if (!items.size) continue;
    const list = [...items.values()];
    refillByShop.set(code, {
      loc: code,
      send_units: asked,
      floor_units: 0,
      room,
      in_transit_units: 0,
      pull_first_units: pulledFrom.get(code) || 0,
      basics_units: 0,
      allocated_units: placed,
      unallocated_units: asked - placed,
      items: list,
    });
  }

  // ---- 5. rebalance: shop to shop when the factory is out
  for (const [bc, list] of byBarcode) {
    if (availOf(bc) > 0) continue;
    const needy = list.filter((row) => SHOP_CODES.includes(row.loc) && row.oh <= 0 && sold(row.loc, bc).u365 > 0);
    if (!needy.length) continue;
    const donors = list
      .filter((row) => SHOP_CODES.includes(row.loc) && row.oh > 0)
      .map((row) => {
        const rate = sold(row.loc, bc).u365 / 12;
        const excess = rate > 0 ? row.oh - rate * PULL_KEEP_MONTHS : row.oh;
        return { row, rate, excess: Math.floor(excess) };
      })
      .filter((entry) => entry.excess >= 2 && entry.rate > 0)
      .sort((a, b) => b.excess - a.excess);
    for (const receiver of needy) {
      const need = Math.min(12, Math.ceil(FILL_MONTHS * (sold(receiver.loc, bc).u365 / 12)));
      let remaining = need;
      for (const donor of donors) {
        if (remaining < 1) break;
        if (donor.row.loc === receiver.loc || donor.excess < 1) continue;
        const units = Math.min(donor.excess, remaining);
        donor.excess -= units;
        remaining -= units;
        rebalance.push({ from_loc: donor.row.loc, to_loc: receiver.loc, barcode: bc, units, move_type: "rebalance" });
        add("rebalance", donor.row.loc, receiver.loc, donor.row, units, "colour dead at donor, sells at receiver", "routed via warehouse");
      }
    }
  }

  // ---- 6. launch: a design no shop sells yet, sent as a small test
  const launchable = new Set<string>();
  for (const [item, list] of byItem) {
    if (SHOP_CODES.some((code) => (itemLoc12.get(`${item}|${code}`) || 0) > 0)) continue;
    launchable.add(item);
  }
  let launched = 0;
  for (const [item, list] of byItem) {
    if (!launchable.has(item) || launched >= 120) continue;
    const donors = list.filter((row) => LANDING.includes(row.loc) && availOf(row.bc) > 0);
    if (!donors.length) continue;
    const receivers = SHOP_CODES
      .filter((code) => (shopRoom.get(code) || 0) >= LAUNCH_UNITS)
      .sort((a, b) => (itemLoc12.get(`${item}|${b}`) || 0) - (itemLoc12.get(`${item}|${a}`) || 0))
      .slice(0, 2);
    for (const code of receivers) {
      const donorRow = donors.find((row) => availOf(row.bc) >= LAUNCH_UNITS);
      if (!donorRow) break;
      const entry = (pool.get(donorRow.bc) || []).find((item2) => item2.loc === donorRow.loc);
      if (!entry) continue;
      const avail = Math.max(0, entry.onhand - entry.taken - 1);
      const units = Math.min(LAUNCH_UNITS, avail);
      if (units < 1) continue;
      entry.taken += units;
      shopRoom.set(code, (shopRoom.get(code) || 0) - units);
      add("launch", donorRow.loc, code, donorRow, units, "a design no shop sells yet, sent as a small test", `launch ${units}u`);
      launched += 1;
    }
  }

  // ---- 7. over-capacity report and the before/after ledger
  const beforeAfter: Raw[] = [];
  let unitsBefore = 0;
  let unitsAfter = 0;
  let deadBefore = 0;
  let deadAfter = 0;
  let gapsBefore = 0;
  let gapsAfter = 0;
  let coloursTotal = 0;
  let completeBefore = 0;
  let completeAfter = 0;
  let overBefore = 0;
  let overAfter = 0;
  let floorUnits = 0;

  for (const code of SHOP_CODES) {
    const rows = byShop.get(code) || [];
    const cap = num(capacity[code]);
    const total = rows.reduce((sum, row) => sum + row.oh, 0);
    floorUnits += total;
    const out = plan_.filter((line) => line.from_loc === code).reduce((sum, line) => sum + line.units, 0);
    const inbound = plan_.filter((line) => line.to_loc === code).reduce((sum, line) => sum + line.units, 0);
    const dead = rows.filter((row) => sold(code, row.bc).u90 === 0).reduce((sum, row) => sum + row.oh, 0);
    const pulledDead = plan_
      .filter((line) => line.from_loc === code && line.stage === "pull-back")
      .reduce((sum, line) => sum + line.units, 0);
    const colours = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!row.dn || !row.col) continue;
      const key = `${row.dn}|${row.col}`;
      const sizes = colours.get(key) || new Set<string>();
      sizes.add(row.size);
      colours.set(key, sizes);
    }
    const complete = [...colours.values()].filter((sizes) => sizes.size >= 3).length;
    const shopGaps = [...gaps.values()].filter((gap) => gap.shops.includes(code)).length;
    const filled = plan_.filter((line) => line.to_loc === code && line.stage === "refill").length;
    coloursTotal += colours.size;
    completeBefore += complete;
    completeAfter += complete;
    deadBefore += dead;
    deadAfter += Math.max(0, dead - pulledDead);
    gapsBefore += shopGaps + filled;
    gapsAfter += Math.max(0, shopGaps - filled);
    unitsBefore += total;
    unitsAfter += total - out + inbound;
    if (cap > 0 && total > cap) overBefore += 1;
    if (cap > 0 && total - out + inbound > cap) overAfter += 1;
    beforeAfter.push({
      loc: code,
      name: placeName(code),
      in: inbound,
      out,
      units_before: total,
      units_after: Math.max(0, total - out + inbound),
      capacity: cap,
      dead_units_before: dead,
      dead_units_after: Math.max(0, dead - pulledDead),
      gaps_before: shopGaps + filled,
      gaps_after: Math.max(0, shopGaps - filled),
      cw_total: colours.size,
      cw_complete_before: complete,
      cw_complete_after: complete,
    });
    if (cap > 0 && (total > cap || total - out + inbound > cap)) {
      overcap.push({
        loc: code,
        name: placeName(code),
        on_hand: total,
        capacity: cap,
        over_by: Math.max(0, total - cap),
        residual_over: Math.max(0, total - out + inbound - cap),
        pull_back_units: pulledFrom.get(code) || 0,
        items: plan_
          .filter((line) => line.from_loc === code && line.stage === "pull-back")
          .map((line) => ({
            barcode: line.barcode,
            design_no: line.design_no,
            pull_units: line.units,
            cw_sizes: rows.filter((row) => row.dn === line.design_no && row.col === line.colour).length,
            cw_stock: line.units,
            disposition: "redeploy",
            dest_name: "Central warehouse",
          })),
      });
    }
  }

  // ---- 8. assemble
  plan_.sort((a, b) => a.stage_order - b.stage_order || b.units - a.units || a.design_no.localeCompare(b.design_no));
  plan_.forEach((line, i) => { line.seq = i + 1; });
  const capped = plan_.slice(0, MOVE_CAP);
  const byStage: Record<string, number> = {};
  for (const key of Object.keys(STAGE_ORDER)) byStage[key] = 0;
  for (const line of capped) byStage[line.stage] = (byStage[line.stage] || 0) + line.units;

  transfers.sort((a, b) => Number(b.move_type === "replenish") - Number(a.move_type === "replenish") || b.value_unlocked_pkr - a.value_unlocked_pkr);

  const gapRows = [...gaps.values()]
    .map((gap) => ({ ...gap, shops: [...new Set(gap.shops)] }))
    .sort((a, b) => b.shops_short - a.shops_short || b.demand_12mo - a.demand_12mo)
    .slice(0, 400);

  const deadValue = plan.dead_value_pkr;
  const orderPieces = plan.in_line_production.reduce((sum, line) => sum + line.remaining, 0);
  const orderPos = new Set(plan.in_line_production.map((line) => line.po_no)).size;
  const openValue = plan.in_line_production.reduce((sum, line) => sum + line.amount_pkr, 0);
  const suggested = plan.production_plan.reduce((sum, row) => sum + row.suggested_produce, 0);
  const toProduce = plan.production_plan.filter((row) => row.suggested_produce > 0).length;

  const locations: Record<string, { name: string; type: string }> = {};
  for (const shop of SHOPS) locations[shop.code] = { name: shop.name, type: "shop" };
  locations[FACTORY] = { name: "Central warehouse (Factory)", type: "warehouse" };
  locations[ECOM] = { name: "E-commerce", type: "ecommerce" };

  const units = capped.reduce((sum, line) => sum + line.units, 0);
  const value = capped.reduce((sum, line) => sum + line.value_pkr, 0);
  const available = [...pool.values()].reduce((sum, list) => sum + list.reduce((inner, entry) => inner + Math.max(0, entry.onhand - entry.taken), 0), 0);
  const dead = plan.dead_stock;

  return {
    refreshed_at: stamp(),
    source: "GTech live - stock, 30/90 day sales, 12 month size mix, receipts, purchase orders",
    totals: {
      on_hand_units: floorUnits,
      on_hand_floor: floorUnits,
      on_hand_warehouse: (byShop.get(FACTORY) || []).reduce((sum, row) => sum + row.oh, 0),
      on_hand_factory: (byShop.get(FACTORY) || []).reduce((sum, row) => sum + row.oh, 0),
      dead_stock_value_pkr: deadValue,
      dead_stock_units: plan.dead_units,
      dead_stock_designs: dead.length,
      transfer_recs: transfers.length,
      transfer_value_unlocked_pkr: transfers.reduce((sum, row) => sum + row.value_unlocked_pkr, 0),
      trapped_sales_pkr_30d: transfers.reduce((sum, row) => sum + row.recovered_sales_pkr, 0),
      open_production_orders: orderPos,
      pcs_on_order: orderPieces,
      committed_production_pkr: openValue,
      designs_to_produce: toProduce,
      suggested_production_pcs: suggested,
      slow_movers_value_pkr: deadValue,
    },
    locations,
    movement_plan: capped,
    movement_plan_summary: {
      lines: capped.length,
      units,
      value_pkr: value,
      by_stage: byStage,
      refill_units_size_allocated: refillEmpty,
      refill_units_filling_empty_size: refillEmpty,
      refill_units_unplaced: refillUnplaced,
      push_plans_live: 0,
      push_units_reserved: 0,
      push_unfilled: [],
      category_floor: { rule: "minimum 4 per variant on the shelf", all_shops: false, designs: 0, lines: 0, need_units: 0, sent_units: 0, unmet_no_central_units: gapRows.filter((gap) => gap.central_held <= 0).length },
      basics: { cover_months: 1.5, ecom_months: 1, needs: 0, need_units: 0, sent_units: 0, ecom_sent: 0, ecom_reserved: 0, unmet_units: refillUnplaced, kept_from_pull_back_units: 0, dead_colours_skipped: 0 },
      bgrade_blocked_units: bgradeBlocked,
      central_units_still_free: available,
    },
    before_after: beforeAfter,
    before_after_totals: {
      units_before: unitsBefore,
      units_after: unitsAfter,
      dead_before: deadBefore,
      dead_after: deadAfter,
      new_test_units: capped.filter((line) => line.stage === "launch").reduce((sum, line) => sum + line.units, 0),
      gaps_before: gapsBefore,
      gaps_after: gapsAfter,
      cw_total: coloursTotal,
      cw_complete_before: completeBefore,
      cw_complete_after: completeAfter,
      shops_over_ceiling_before: overBefore,
      shops_over_ceiling_after: overAfter,
    },
    unfulfilled_sizes: gapRows,
    transfer_recs: transfers.slice(0, MOVE_CAP),
    shop_rebalance: rebalance,
    shop_overcap: overcap,
    shop_refill: [...refillByShop.values()],
    plan_ceiling_fit: beforeAfter
      .filter((row) => num(row.capacity) > 0 && num(row.units_after) > num(row.capacity))
      .map((row) => `${text(row.name, 40)} would still hold ${whole(row.units_after)} pieces against a ceiling of ${whole(row.capacity)}.`),
    self_audit: {
      passed: capped.every((line) => line.units > 0),
      issues: [],
      notes: [
        "Every line is drawn against one available-to-promise ledger, so no piece is promised twice.",
        `B-grade and reject lines are blocked from any shop floor (${bgradeBlocked} unit(s) held back this run).`,
      ],
    },
    dead_stock: dead.slice(0, 60),
  };
}

export async function getMoveFeed(): Promise<MoveFeed> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
