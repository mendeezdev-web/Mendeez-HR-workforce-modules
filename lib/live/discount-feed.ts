import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";

/**
 * Live discount plan - the port of finance-dashboard/tools/refresh_discount.ps1, which wrote
 * data/discount_reco.json, data/discount_live.json and data/discount_assignments.json.
 *
 * Two halves, one read:
 *  - the RECO scores every Mendeez design on 90-day velocity, on-hand stock and PrimeCost margin and
 *    decides Full price / B2G1 / deep clearance;
 *  - the LIVE half reads the same GTech promo tables the till enforces (tblPromotionMst/Design/Location
 *    plus the PromotionDiscountBuy2 and PromotionDiscount views) so "what is on discount" can never
 *    drift from what the customer is charged.
 *
 * Read-only. Nothing is written back to GTech. Carries margin - planning only, never the outlet view.
 */

const FRESH_MS = 5 * 60_000;

const MENDEEZ =
  "ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags') AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND ISNULL(m.DesignNo,'')<>'' AND (m.DesignDesc IS NULL OR m.DesignDesc NOT LIKE '%-B')";

const SALESU =
  "(SELECT BillNo, BillDate, Location, Barcode, Qty, NetSale FROM SalesBI UNION ALL SELECT order_id, BookingDate, '00100010019', SKU, Qty, ISNULL(ItemNetSale,0) FROM tbl_oe_orders WHERE BookingDate IS NOT NULL)";

const SHELF = ["Buy 2 Get 1 Free", "Sale", "Flat Discount", "Discount"];
const ECOM = "00100010019";

type Raw = Record<string, unknown>;

type Scored = {
  design_no: string;
  bc: string;
  design_desc: string;
  category: string;
  units_90d: number;
  velocity_mo: number;
  on_hand: number;
  stock_value_pkr: number;
  dos_months: number | null;
  margin_pct: number;
  post_b2g1_margin_pct: number;
  reco: string;
  reason: string;
};

export type DiscountOffer = {
  offer: string;
  type: string;
  entry_no: string;
  barcodes?: number;
  colours?: number;
  sizes?: number;
  stores?: number;
  price_from?: number;
  price_to?: number;
};

export type ActivePromo = {
  entry_no: string;
  name: string;
  type: string;
  starts: string;
  ends: string;
  days_left: number;
  designs: number;
  locations: number;
  is_b2g1: boolean;
};

export type DiscountLive = {
  refreshed_at: string;
  source: string;
  one_campaign_at_a_time: boolean;
  active_promos: ActivePromo[];
  b2g1: {
    live_designs: number;
    assessable: number;
    keep: number;
    remove: number;
    review: number;
    stock_units_on_promo: number;
    stock_value_on_promo_pkr: number;
    designs: Raw[];
  };
  offers: Record<string, DiscountOffer>;
  offers_note: string;
  promo_locations: Record<string, Raw[]>;
  conditional_promos: { type: string; name: string; designs: number }[];
  add_candidates: { count: number; stock_value_pkr: number; designs: Raw[] };
  note: string;
};

export type DiscountReco = {
  refreshed_at: string;
  campaign: { name: string; code: string; goal: string; effective_discount_pct: number; note: string };
  source: string;
  summary: {
    designs_scored: number;
    reco_b2g1: number;
    reco_full: number;
    reco_clear: number;
    b2g1_stock_value_pkr: number;
    clear_stock_value_pkr: number;
  };
  recommend_b2g1: Raw[];
  keep_full_price: Raw[];
  clear_deep: Raw[];
  promo_calendar: { window_days: number; active_now: number; one_day_entries: number; promos: Raw[]; note: string };
};

export type DiscountAssignments = { generated: string; note: string; b2g1: string[]; clear: string[] };

type Pack = { at: number; rows: Scored[]; live: DiscountLive; reco: DiscountReco; assignments: DiscountAssignments };

function text(value: unknown, max = 120) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function one(value: unknown) {
  return Math.round(num(value) * 10) / 10;
}

function pktNow() {
  return new Date(Date.now() + 5 * 3600 * 1000);
}

function stamp() {
  return pktNow().toISOString().slice(0, 16).replace("T", " ");
}

function recommend(row: Scored) {
  if (row.units_90d < 3 && row.on_hand > 10) {
    return {
      reco: "clear",
      reason: "Dead - selling under 3 units/90d with stock on hand; B2G1 will not move it, needs deep clearance / factory outlet.",
    };
  }
  if (row.dos_months != null && row.dos_months >= 4 && row.velocity_mo >= 1) {
    if (row.post_b2g1_margin_pct >= 8) {
      return {
        reco: "b2g1",
        reason: `Overstocked (${row.dos_months} mo of supply); B2G1 still leaves ~${row.post_b2g1_margin_pct}% margin - push to sell faster + grow basket.`,
      };
    }
    return {
      reco: "clear",
      reason: `Overstocked (${row.dos_months} mo) but B2G1 would erase the margin (only ~${row.post_b2g1_margin_pct}% left) - use a straight markdown, not B2G1.`,
    };
  }
  if (row.dos_months != null && row.dos_months < 2 && row.velocity_mo >= 5) {
    return { reco: "full", reason: "Selling fast (under 2 months of stock) - keep full price, do not give away margin." };
  }
  return { reco: "full", reason: "Healthy / moderate cover - keep full price for now." };
}

function slim(row: Scored) {
  return {
    design_no: row.design_no,
    design_desc: row.design_desc,
    category: row.category,
    units_90d: row.units_90d,
    velocity_mo: row.velocity_mo,
    on_hand: row.on_hand,
    stock_value_pkr: row.stock_value_pkr,
    dos_months: row.dos_months,
    margin_pct: row.margin_pct,
    post_b2g1_margin_pct: row.post_b2g1_margin_pct,
    reason: row.reason,
  };
}

function offerRank(label: string) {
  if (label === "B2G1") return 33.3;
  const pct = /^(\d+)%$/.exec(label);
  if (pct) return Number(pct[1]);
  return 100;
}

async function build(): Promise<Pack> {
  await getPool();
  const [sales, stock, promoRows, activePromos, liveB2Rows, liveTermRows, bcRows, tradeRows, locNameRows, promoLocRows] =
    await gtechBatch(
      `SELECT m.DesignNo dn, MAX(ISNULL(m.DesignDesc,'')) desc1, MAX(ISNULL(m.CategoryName,'')) cat,
  SUM(s.Qty) units90, SUM(s.NetSale) net90, SUM(s.Qty*ISNULL(m.PrimeCost,0)) cogs90
FROM ${SALESU} s JOIN MasterData m ON m.Barcode=s.Barcode
WHERE s.BillDate >= DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND s.NetSale>0 AND ${MENDEEZ}
GROUP BY m.DesignNo;

SELECT m.DesignNo dn, MAX(f.Barcode) bc,
  SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) oh,
  SUM(CAST((f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold)*ISNULL(m.PrimeCost,0) AS float)) ohval
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
WHERE ${MENDEEZ}
GROUP BY m.DesignNo;

SELECT m.Promotion AS name, m.PromotionType AS ptype, CONVERT(char(10),m.StartDate,120) AS sd, CONVERT(char(10),m.EndDate,120) AS ed,
  DATEDIFF(DAY,m.StartDate,m.EndDate)+1 AS days,
  CASE WHEN CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE) THEN 1 ELSE 0 END AS active,
  (SELECT CAST(SUM(s.NetSale) AS float) FROM SalesBI s WHERE s.BillDate>=m.StartDate AND s.BillDate<DATEADD(DAY,1,m.EndDate) AND s.NetSale>0) AS net,
  (SELECT CAST(SUM(ISNULL(s.DiscAMount,0)) AS float) FROM SalesBI s WHERE s.BillDate>=m.StartDate AND s.BillDate<DATEADD(DAY,1,m.EndDate) AND s.NetSale>0) AS disc
FROM tblPromotionMst m WHERE m.StartDate>=DATEADD(DAY,-365,CAST(GETDATE() AS DATE)) ORDER BY m.StartDate DESC;

SELECT LTRIM(RTRIM(m.EntryNo)) entry, LTRIM(RTRIM(m.Promotion)) name, LTRIM(RTRIM(m.PromotionType)) ptype,
  CONVERT(char(10),m.StartDate,120) sd, CONVERT(char(10),m.EndDate,120) ed,
  DATEDIFF(DAY, CAST(GETDATE() AS DATE), CAST(m.EndDate AS DATE)) days_left,
  (SELECT COUNT(DISTINCT LTRIM(RTRIM(d.DesignNo))) FROM tblPromotionDesign d WHERE d.EntryNo=m.EntryNo) designs,
  (SELECT COUNT(*) FROM tblPromotionLocation l WHERE l.EntryNo=m.EntryNo) locs
FROM tblPromotionMst m
WHERE CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
ORDER BY m.EntryDate DESC;

SELECT DISTINCT LTRIM(RTRIM(d.DesignNo)) dn
FROM tblPromotionMst m JOIN tblPromotionDesign d ON d.EntryNo=m.EntryNo
WHERE m.PromotionType LIKE '%Buy 2 Get 1%'
  AND CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
  AND ISNULL(d.DesignNo,'')<>'';

SELECT LTRIM(RTRIM(d.DesignNo)) dn, LTRIM(RTRIM(m.EntryNo)) entry, LTRIM(RTRIM(m.PromotionType)) ptype,
  LTRIM(RTRIM(m.Promotion)) pname, ISNULL(d.DiscPer,0) per, ISNULL(d.DiscAmount,0) amt, ISNULL(d.FlatPrice,0) flat
FROM tblPromotionMst m JOIN tblPromotionDesign d ON d.EntryNo=m.EntryNo
WHERE CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE)
  AND ISNULL(d.DesignNo,'')<>'';

SELECT code, kind, dn, bc, colour, size, MAX(price) price, MAX(price_ex_gst) price_ex_gst,
       MAX(per) per, MAX(amt) amt, COUNT(DISTINCT loc) locs
FROM (
  SELECT LTRIM(RTRIM(EntryNo)) code, 'buy2' kind, LTRIM(RTRIM(DesignNo)) dn, LTRIM(RTRIM(Barcode)) bc,
    LTRIM(RTRIM(ISNULL(ColorName,''))) colour, LTRIM(RTRIM(ISNULL(Sizes,''))) size,
    SellingPrice price, GSTSellingPrice price_ex_gst, DiscPer per, DiscAmount amt, LTRIM(RTRIM(Location)) loc
  FROM PromotionDiscountBuy2
  WHERE CAST(GETDATE() AS DATE) BETWEEN CAST(StartDate AS DATE) AND CAST(EndDate AS DATE)
  UNION ALL
  SELECT LTRIM(RTRIM(EntryNo)), 'flat', LTRIM(RTRIM(DesignNo)), LTRIM(RTRIM(Barcode)),
    LTRIM(RTRIM(ISNULL(ColorName,''))), LTRIM(RTRIM(ISNULL(Sizes,''))),
    SellingPrice, GSTSellingPrice, ISNULL(NULLIF(BarcodeDiscPer,0), DiscPer), DiscAmount, LTRIM(RTRIM(Location))
  FROM PromotionDiscount
  WHERE CAST(GETDATE() AS DATE) BETWEEN CAST(StartDate AS DATE) AND CAST(EndDate AS DATE)
) x
GROUP BY code, kind, dn, bc, colour, size;

SELECT LTRIM(RTRIM(Location)) loc, SUM(Qty) units FROM SalesBI
WHERE BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE))
GROUP BY LTRIM(RTRIM(Location)) HAVING SUM(Qty) > 0;

SELECT LTRIM(RTRIM(Location)) loc, MAX(LTRIM(RTRIM(LocationName))) name FROM PromotionDiscountBuy2 GROUP BY LTRIM(RTRIM(Location))
UNION
SELECT LTRIM(RTRIM(Location)), MAX(LTRIM(RTRIM(LocationName))) FROM PromotionDiscount GROUP BY LTRIM(RTRIM(Location));

SELECT LTRIM(RTRIM(l.EntryNo)) code, LTRIM(RTRIM(l.Location)) loc
FROM tblPromotionLocation l JOIN tblPromotionMst m ON m.EntryNo=l.EntryNo
WHERE CAST(GETDATE() AS DATE) BETWEEN CAST(m.StartDate AS DATE) AND CAST(m.EndDate AS DATE);`,
      240_000,
    );

  // ---- the reco rows: velocity + margin + days of supply per design
  const stockMap = new Map<string, { oh: number; ohval: number; bc: string }>();
  for (const raw of (stock || []) as Raw[]) {
    const dn = text(raw.dn, 40);
    if (!dn) continue;
    stockMap.set(dn, { oh: whole(raw.oh), ohval: whole(raw.ohval), bc: text(raw.bc, 40) });
  }

  const rows: Scored[] = [];
  for (const raw of (sales || []) as Raw[]) {
    const dn = text(raw.dn, 40);
    if (!dn) continue;
    const units90 = whole(raw.units90);
    const net = num(raw.net90);
    const cogs = num(raw.cogs90);
    const margin = net > 0 ? Math.round(((net - cogs) / net) * 1000) / 10 : 0;
    const held = stockMap.get(dn);
    const oh = held ? held.oh : 0;
    const ohval = held ? held.ohval : 0;
    const bc = held ? held.bc : "";
    const velocity = units90 / 3;
    const dos = velocity > 0 ? Math.round((oh / velocity) * 10) / 10 : null;
    const costRatio = 1 - margin / 100;
    const post = Math.round(((2 - 3 * costRatio) / 2) * 1000) / 10;
    rows.push({
      design_no: dn,
      bc,
      design_desc: text(raw.desc1, 80),
      category: text(raw.cat, 60),
      units_90d: units90,
      velocity_mo: one(velocity),
      on_hand: oh,
      stock_value_pkr: ohval,
      dos_months: dos,
      margin_pct: margin,
      post_b2g1_margin_pct: post,
      reco: "",
      reason: "",
    });
  }
  const scored = new Set(rows.map((row) => row.design_no));
  for (const [dn, held] of stockMap) {
    if (scored.has(dn) || held.oh <= 0) continue;
    rows.push({
      design_no: dn,
      bc: held.bc,
      design_desc: "",
      category: "",
      units_90d: 0,
      velocity_mo: 0,
      on_hand: held.oh,
      stock_value_pkr: held.ohval,
      dos_months: null,
      margin_pct: 0,
      post_b2g1_margin_pct: 0,
      reco: "",
      reason: "",
    });
  }
  for (const row of rows) {
    const advice = recommend(row);
    row.reco = advice.reco;
    row.reason = advice.reason;
  }

  const byValue = (a: Scored, b: Scored) => b.stock_value_pkr - a.stock_value_pkr;
  const b2g1 = rows.filter((row) => row.reco === "b2g1").sort(byValue);
  const full = rows.filter((row) => row.reco === "full").sort((a, b) => b.velocity_mo - a.velocity_mo);
  const clear = rows.filter((row) => row.reco === "clear").sort(byValue);

  // ---- promo calendar (descriptive, not lift)
  const promos = ((promoRows || []) as Raw[]).map((raw) => ({
    name: text(raw.name, 60),
    type: text(raw.ptype, 40),
    start: text(raw.sd, 10),
    end: text(raw.ed, 10),
    days: whole(raw.days),
    active: whole(raw.active) === 1,
    net_pkr: whole(raw.net),
    discount_pkr: whole(raw.disc),
    overlaps: false,
  }));
  for (let i = 0; i < promos.length; i += 1) {
    for (let j = 0; j < promos.length; j += 1) {
      if (i === j) continue;
      if (promos[i].start <= promos[j].end && promos[j].start <= promos[i].end) {
        promos[i].overlaps = true;
        break;
      }
    }
  }
  const activeCount = promos.filter((row) => row.active).length;
  const oneDay = promos.filter((row) => row.days <= 1).length;

  // ---- live shelf offers per design, deepest wins
  const offers = new Map<string, DiscountOffer & { rank: number }>();
  const condByType = new Map<string, { type: string; name: string; designs: number }>();
  for (const raw of (liveTermRows || []) as Raw[]) {
    const dn = text(raw.dn, 40);
    if (!dn) continue;
    const ptype = text(raw.ptype, 40);
    const isB2 = /buy 2 get 1/i.test(ptype);
    const isShelf = isB2 || SHELF.includes(ptype) || /sale/i.test(ptype);
    if (!isShelf) {
      const found = condByType.get(ptype) || { type: ptype, name: text(raw.pname, 60), designs: 0 };
      found.designs += 1;
      condByType.set(ptype, found);
      continue;
    }
    let label = "";
    if (isB2) label = "B2G1";
    else if (num(raw.per) > 0) label = `${Math.round(num(raw.per))}%`;
    else if (num(raw.amt) > 0) label = `Rs ${Math.round(num(raw.amt))} off`;
    else if (num(raw.flat) > 0) label = `flat Rs ${Math.round(num(raw.flat))}`;
    if (!label) continue;
    const rank = offerRank(label);
    const found = offers.get(dn);
    if (!found || rank > found.rank) {
      offers.set(dn, { offer: label, type: ptype, entry_no: text(raw.entry, 20), rank });
    }
  }

  // ---- barcode-level rows: GTech's own views where they cover the code
  const trading = new Map<string, number>();
  for (const raw of (tradeRows || []) as Raw[]) trading.set(text(raw.loc, 20), whole(raw.units));
  const locName = new Map<string, string>();
  for (const raw of (locNameRows || []) as Raw[]) locName.set(text(raw.loc, 20), text(raw.name, 60));

  type BcAgg = { code: string; offer: string; barcodes: number; colours: Set<string>; sizes: Set<string>; min: number; max: number; locs: number };
  const bcByDesign = new Map<string, BcAgg>();
  for (const raw of (bcRows || []) as Raw[]) {
    const dn = text(raw.dn, 40);
    if (!dn) continue;
    const kind = text(raw.kind, 8);
    const label = kind === "buy2"
      ? "B2G1"
      : num(raw.per) > 0
        ? `${Math.round(num(raw.per))}%`
        : num(raw.amt) > 0
          ? `Rs ${Math.round(num(raw.amt))} off`
          : "";
    const found = bcByDesign.get(dn) || {
      code: text(raw.code, 20),
      offer: label,
      barcodes: 0,
      colours: new Set<string>(),
      sizes: new Set<string>(),
      min: Number.MAX_VALUE,
      max: 0,
      locs: 0,
    };
    found.barcodes += 1;
    const colour = text(raw.colour, 40);
    const size = text(raw.size, 16);
    if (colour) found.colours.add(colour);
    if (size) found.sizes.add(size);
    const price = num(raw.price);
    if (price > 0) {
      found.min = Math.min(found.min, price);
      found.max = Math.max(found.max, price);
    }
    found.locs = Math.max(found.locs, whole(raw.locs));
    bcByDesign.set(dn, found);
  }
  for (const [dn, agg] of bcByDesign) {
    if (!agg.offer) continue;
    offers.set(dn, {
      offer: agg.offer,
      type: agg.offer === "B2G1" ? "Buy 2 Get 1 Free" : "Sale",
      entry_no: agg.code,
      barcodes: agg.barcodes,
      colours: agg.colours.size,
      sizes: agg.sizes.size,
      stores: agg.locs,
      price_from: agg.min === Number.MAX_VALUE ? 0 : Math.round(agg.min),
      price_to: Math.round(agg.max),
      rank: offerRank(agg.offer),
    });
  }
  const offerMap: Record<string, DiscountOffer> = {};
  for (const key of [...offers.keys()].sort()) {
    const { offer, type, entry_no, barcodes, colours, sizes, stores, price_from, price_to } = offers.get(key) as DiscountOffer & { rank: number };
    offerMap[key] = { offer, type, entry_no, barcodes, colours, sizes, stores, price_from, price_to };
  }

  // ---- promo locations, flagged by whether the place actually trades
  const locsByCode = new Map<string, Raw[]>();
  for (const raw of (promoLocRows || []) as Raw[]) {
    const code = text(raw.code, 20);
    const loc = text(raw.loc, 20);
    if (!code || !loc) continue;
    const sold = trading.get(loc) || 0;
    const isEcom = loc === ECOM;
    const list = locsByCode.get(code) || [];
    list.push({
      loc_code: loc,
      name: locName.get(loc) || "(name not in the promo views)",
      trades: sold > 0 || isEcom,
      units_sold_30d: sold,
      note: isEcom
        ? "sells through the website; its sales are in tbl_oe_orders, not SalesBI"
        : sold > 0
          ? ""
          : "no till sales in 30 days - warehouse, closed shop or non-selling location",
    });
    locsByCode.set(code, list);
  }
  const promoLocations: Record<string, Raw[]> = {};
  for (const [code, list] of locsByCode) promoLocations[code] = list;

  // ---- verdicts on the live B2G1 set
  const liveB2 = new Set(((liveB2Rows || []) as Raw[]).map((raw) => text(raw.dn, 40)).filter(Boolean));
  const byDesign = new Map(rows.map((row) => [row.design_no, row]));
  const onPromo: Raw[] = [];
  for (const dn of liveB2) {
    const row = byDesign.get(dn);
    if (row) {
      const verdict = row.reco === "b2g1" ? "keep" : "remove";
      const reason = row.reco === "b2g1"
        ? row.reason
        : row.reco === "clear"
          ? "B2G1 is not shifting it - switch to a deeper markdown / clearance."
          : `Does not need the discount - ${row.reason}`;
      onPromo.push({ ...slim(row), bc: row.bc, verdict, reason });
    } else {
      onPromo.push({
        design_no: dn,
        bc: "",
        design_desc: "",
        category: "",
        on_hand: 0,
        stock_value_pkr: 0,
        dos_months: null,
        velocity_mo: 0,
        margin_pct: null,
        post_b2g1_margin_pct: null,
        verdict: "review",
        reason: "On promo but not in current sellable stock or 90d sales (sold out or non-Mendeez) - review if it belongs.",
      });
    }
  }
  onPromo.sort((a, b) => num(b.stock_value_pkr) - num(a.stock_value_pkr));
  const addCand = rows
    .filter((row) => row.reco === "b2g1" && !liveB2.has(row.design_no))
    .sort(byValue)
    .map(slim);
  const keep = onPromo.filter((row) => row.verdict === "keep").length;
  const remove = onPromo.filter((row) => row.verdict === "remove").length;
  const review = onPromo.filter((row) => row.verdict === "review").length;

  const activeOut: ActivePromo[] = ((activePromos || []) as Raw[]).map((raw) => {
    const type = text(raw.ptype, 40);
    return {
      entry_no: text(raw.entry, 20),
      name: text(raw.name, 60),
      type,
      starts: text(raw.sd, 10),
      ends: text(raw.ed, 10),
      days_left: whole(raw.days_left),
      designs: whole(raw.designs),
      locations: whole(raw.locs),
      is_b2g1: /buy 2 get 1/i.test(type),
    };
  });
  const b2Live = activeOut.filter((row) => row.is_b2g1).length;

  const live: DiscountLive = {
    refreshed_at: stamp(),
    source:
      "GTech promo tables (tblPromotionMst/Design/Location) - the SAME source the POS till enforces. offers covers EVERY live shelf-price promo type (B2G1 + percentage/amount/flat sales); the b2g1 block below is B2G1 only, kept for the panels that read it. Read-only; planning does not write back to GTech.",
    one_campaign_at_a_time: b2Live <= 1,
    active_promos: activeOut,
    b2g1: {
      live_designs: liveB2.size,
      assessable: onPromo.filter((row) => row.verdict !== "review").length,
      keep,
      remove,
      review,
      stock_units_on_promo: onPromo.reduce((sum, row) => sum + whole(row.on_hand), 0),
      stock_value_on_promo_pkr: onPromo.reduce((sum, row) => sum + num(row.stock_value_pkr), 0),
      designs: onPromo,
    },
    offers: offerMap,
    offers_note:
      "design_no -> the offer the till applies to everyone. B2G1 = buy 2 get 3 (33.3% off). A percentage comes from tblPromotionDesign.DiscPer (0-100). Deepest offer wins if a design is on two live shelf promos. Credit-card and voucher promos are NOT here - they need a card or a code, so they are not the shelf price; see conditional_promos.",
    promo_locations: promoLocations,
    conditional_promos: [...condByType.values()],
    add_candidates: {
      count: addCand.length,
      stock_value_pkr: addCand.reduce((sum, row) => sum + num(row.stock_value_pkr), 0),
      designs: addCand,
    },
    note:
      "verdict: keep = reco agrees it should be on B2G1; remove = selling fine / margin gone (stop the giveaway or deepen the markdown); review = on promo but not in sellable stock/sales. add_candidates = overstocked + margin can afford B2G1 but NOT currently on promo. Margin figures are planning-only, never sent to the outlet/manager view.",
  };

  const reco: DiscountReco = {
    refreshed_at: stamp(),
    campaign: {
      name: "Buy 2 Get 1 Free",
      code: "B2G1",
      goal: "Increase basket size (units per order)",
      effective_discount_pct: 33,
      note: "Only ONE campaign runs at a time. Everything not in B2G1 is Full Price.",
    },
    source:
      "GTech: 90d sales velocity + on-hand stock + PrimeCost margin per design (Mendeez sellable; -B rejects, hangers/bags, non-Mendeez brands excluded). B2G1 only recommended when overstocked AND margin survives the ~33% give-away.",
    summary: {
      designs_scored: rows.length,
      reco_b2g1: b2g1.length,
      reco_full: full.length,
      reco_clear: clear.length,
      b2g1_stock_value_pkr: b2g1.reduce((sum, row) => sum + row.stock_value_pkr, 0),
      clear_stock_value_pkr: clear.reduce((sum, row) => sum + row.stock_value_pkr, 0),
    },
    recommend_b2g1: b2g1.slice(0, 40).map(slim),
    keep_full_price: full.slice(0, 40).map(slim),
    clear_deep: clear.slice(0, 25).map(slim),
    promo_calendar: {
      window_days: 365,
      active_now: activeCount,
      one_day_entries: oneDay,
      promos,
      note:
        "Sales/discount shown are for the date window, NOT promo-attributed (GTech does not tag a sale with its promo). overlaps=true means another promo ran on the same days - so it is not truly one-campaign-at-a-time.",
    },
  };

  const assignments: DiscountAssignments = {
    generated: stamp(),
    note:
      "Full design-level discount classification, design_no ONLY (no price/margin). b2g1=Buy-2-Get-1 set; clear=deep clearance; anything not listed = full price.",
    b2g1: b2g1.map((row) => row.design_no),
    clear: clear.map((row) => row.design_no),
  };

  return { at: Date.now(), rows, live, reco, assignments };
}

async function load(): Promise<Pack> {
  return cached("feed:discount", FRESH_MS / 1000, build, SERVE_STALE);
}

export async function getDiscountLive(): Promise<DiscountLive> {
  return (await load()).live;
}

export async function getDiscountReco(): Promise<DiscountReco> {
  return (await load()).reco;
}

export async function getDiscountAssignments(): Promise<DiscountAssignments> {
  return (await load()).assignments;
}
