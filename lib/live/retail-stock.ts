import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { getStockPicture } from "@/lib/live/stock-picture-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { shopTarget } from "@/lib/records/outlet-targets";
import { SHOPS, shopByCode } from "@/lib/shops";

const CLEARANCE_KEY = "retail-stock-clearance";
const FRESH_MS = 60_000;
const NEW_DAYS = 45;
const CENTRAL = "00100020001";
const ECOM = "00100010019";
const LOCS = [...SHOPS.map((shop) => shop.code), CENTRAL, ECOM];
const LOC_IN = LOCS.map((code) => `'${code}'`).join(",");
const SEGS = ["Fashion", "Basic", "Accessories", "Footwear & Personal Care"] as const;
const AGE = ["0-60", "61-120", "121-180", "181-365", "365+", "Age not known"] as const;

export const STOCK_VIEWS = ["stock", "design", "top", "size", "options", "ageing", "segment", "newdisc", "season", "cover"] as const;
export const STOCK_WINS = ["d28", "d90", "mtd", "fy"] as const;
export type StockView = (typeof STOCK_VIEWS)[number];
export type StockWin = (typeof STOCK_WINS)[number];

export const STOCK_LABEL: Record<StockView, string> = {
  stock: "Stock on hand",
  design: "Design performance",
  top: "Top and bottom designs",
  size: "Sizes",
  options: "Options by category",
  ageing: "Stock age by design",
  segment: "Segments",
  newdisc: "New vs discounted",
  season: "Seasons",
  cover: "Cover",
};

export const WIN_LABEL: Record<StockWin, string> = {
  d28: "Last 28 days",
  d90: "Last 90 days",
  mtd: "Month to date",
  fy: "Financial year",
};

const MASTER = `(
  SELECT Barcode bc,
    MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design,
    MAX(ISNULL(DesignDesc,'')) descr,
    MAX(ISNULL(CategoryName,'')) cat,
    MAX(ISNULL(CoBrandName,'')) cobrand,
    MAX(ISNULL(ItemName,'')) article,
    MAX(ISNULL(ColorName,'')) colour,
    MAX(NULLIF(LTRIM(RTRIM(Sizes)),'')) size,
    MAX(ISNULL(Price,0)) price,
    MAX(LTRIM(RTRIM(ISNULL(CAST(NotforSale AS varchar(12)),'')))) nfs,
    MAX(LTRIM(RTRIM(ISNULL(CAST(Rejection AS varchar(12)),'')))) rej,
    MAX(LTRIM(RTRIM(ISNULL(BrandName,'')))) brand
  FROM MasterData WHERE ISNULL(Barcode,'')<>'' GROUP BY Barcode
)`;

const SELL = `
  AND UPPER(m.nfs) NOT IN ('YES','Y','1')
  AND UPPER(m.rej) NOT IN ('YES','Y','1')
  AND ISNULL(m.design,'')<>''
  AND m.design NOT LIKE '%REJ%' AND m.design NOT LIKE '%[0-9]B'
  AND m.descr NOT LIKE '%reject%' AND m.descr NOT LIKE '%-B' AND m.descr NOT LIKE '% B'
  AND m.article NOT LIKE '%[0-9]B' AND m.article NOT LIKE '% B'
  AND m.brand NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.cat NOT IN ('Hanger','Papper Bags')
  AND m.cobrand <> 'Shopping Bags'
  AND m.cat NOT LIKE '%packag%'
  AND m.article NOT LIKE '%hanger%' AND m.article NOT LIKE '%paper bag%' AND m.article NOT LIKE '%papper bag%' AND m.article NOT LIKE '%poly bag%'
`;

type Cell = {
  loc: string;
  design: string;
  desc: string;
  cat: string;
  cobrand: string;
  article: string;
  on: number;
  value: number;
  age: number[];
  ageValue: number[];
  uL: number;
  vL: number;
  u28: number;
  v28: number;
  u90: number;
  v90: number;
  um: number;
  vm: number;
  uf: number;
  vf: number;
  vly: number;
  last: string;
  first: string;
  disc: boolean;
  clearance: boolean;
  segment: string;
  season: string;
};

type SizeCell = { loc: string; cat: string; article: string; size: string; on: number; u28: number; u90: number; um: number; uf: number };
type ColourCell = { loc: string; design: string; colour: string; cat: string; group: string; on: number; u28: number; u90: number; um: number; uf: number };

type Feed = { cells: Cell[]; sizes: SizeCell[]; colours: ColourCell[]; today: string; winFrom: Record<StockWin, string>; clearanceName: string; clearanceCount: number };

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dim(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function fyStart(today: string) {
  return `${today.slice(5, 7) >= "07" ? today.slice(0, 4) : String(+today.slice(0, 4) - 1)}-07-01`;
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function day(value: unknown) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function days(from: string, to: string) {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

// the category -> class map used to come from stock_picture.json; it is the live picture's own
// categories now (fashion / basics / accessories / winter / perfume)
async function classes() {
  const out: Record<string, string> = {};
  try {
    const picture = await getStockPicture();
    for (const row of picture.categories) {
      const cat = String(row.cat || "").trim().toLowerCase();
      const cls = String(row.cls || "").trim();
      if (cat && cls) out[cat] = cls;
    }
  } catch {
    // leave the map empty - segments fall back to the co-brand heuristics
  }
  return out;
}

async function discontinued() {
  const raw = await readAppConfig<{ discontinue?: string[] }>("planning_reference");
  return new Set((raw?.discontinue || []).map((name) => name.trim().toLowerCase()));
}

async function clearance(today: string) {
  const raw = await readAppConfig<{ name?: string; from?: string; launch?: string; to?: string; red_prices?: Record<string, unknown> }>("red_november");
  if (!raw) {
    markFallback(CLEARANCE_KEY, "The Red November sale list is not available from the app store, so the discounted and new lines are not told apart.");
    return { name: "", designs: new Set<string>() };
  }
  clearFallback(CLEARANCE_KEY);
  const start = String(raw.launch || raw.from || "");
  const end = String(raw.to || "");
  if (today < start || today > end) return { name: "", designs: new Set<string>() };
  return { name: String(raw.name || "the current sale"), designs: new Set(Object.keys(raw.red_prices || {})) };
}

function segmentOf(cat: string, cobrand: string, map: Record<string, string>) {
  const key = cat.trim().toLowerCase();
  if (key === "shoes" || key === "slides" || key === "perfume" || /foot ?wear|perfume/i.test(cobrand)) return "Footwear & Personal Care";
  const cls = map[key];
  if (cls === "fashion" || cls === "winter") return "Fashion";
  if (cls === "basics") return "Basic";
  if (cls === "accessories") return "Accessories";
  if (/winter|shirt|bottom|suiting|summer/i.test(cobrand)) return "Fashion";
  if (/undergarment|socks|vest|lounge/i.test(cobrand)) return "Basic";
  if (/acc|jewel|bag|gift/i.test(cobrand)) return "Accessories";
  return "Other";
}

function seasonOf(first: string, segment: string) {
  if (segment !== "Fashion") return "All-year lines";
  if (!first) return "Arrival date unknown";
  const year = +first.slice(0, 4);
  const month = +first.slice(5, 7);
  if (month >= 3 && month <= 8) return `SS${String(year).slice(2)}`;
  return `AW${String(month <= 2 ? year - 1 : year).slice(2)}`;
}

function place(code: string) {
  if (code === CENTRAL) return "Central warehouse";
  if (code === ECOM) return "E-commerce";
  return shopByCode(code)?.name || code;
}

function blank(loc: string, design: string): Cell {
  return {
    loc, design, desc: "", cat: "", cobrand: "", article: "", on: 0, value: 0,
    age: [0, 0, 0, 0, 0, 0] as number[], ageValue: [0, 0, 0, 0, 0, 0] as number[],
    uL: 0, vL: 0, u28: 0, v28: 0, u90: 0, v90: 0, um: 0, vm: 0, uf: 0, vf: 0, vly: 0,
    last: "", first: "", disc: false, clearance: false, segment: "Other", season: "All-year lines",
  };
}

// One query per minute per process; concurrent requests share the running query (single flight in lib/cache.ts).
async function loadFeed(): Promise<Feed> {
  return cached("retail-stock:feed", FRESH_MS / 1000, buildFeed, SERVE_STALE);
}

async function buildFeed(): Promise<Feed> {
  const today = pktToday();
  const end = addDays(today, 1);
  const d28 = addDays(today, -27);
  const d90 = addDays(today, -89);
  const mtd = `${today.slice(0, 7)}-01`;
  const fy = fyStart(today);
  const lyFrom = `${+today.slice(0, 4) - 1}-${today.slice(5, 7)}-01`;
  const lyTo = `${+today.slice(0, 4) - 1}-${today.slice(5, 7)}-${String(dim(+today.slice(0, 4) - 1, +today.slice(5, 7))).padStart(2, "0")}`;
  const lyEnd = addDays(lyTo, 1);
  const sale = await clearance(today);
  const stopped = await discontinued();
  const map = await classes();
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    WITH sales AS (
      SELECT s.Location loc, s.Barcode bc, CAST(s.BillDate AS date) dt, CAST(ISNULL(s.Qty,0) AS float) q, CAST(ISNULL(s.NetSale,0) AS float) v
      FROM SalesBI s
      WHERE s.Location IN (${LOC_IN}) AND s.Location<>'${ECOM}' AND s.BillDate<'${end}'
        AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')
      UNION ALL
      SELECT '${ECOM}', LTRIM(RTRIM(SKU)), CAST(BookingDate AS date), CAST(ISNULL(Qty,0) AS float), CAST(ISNULL(ItemNetSale,0) AS float)
      FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate<'${end}'
    )
    SELECT s.loc, m.design, MIN(m.descr) descr, MIN(m.cat) cat, MIN(m.cobrand) cobrand, MIN(m.article) article,
      CAST(SUM(s.q) AS float) uL, CAST(SUM(s.v) AS float) vL,
      CAST(SUM(CASE WHEN s.dt>='${d28}' THEN s.q ELSE 0 END) AS float) u28, CAST(SUM(CASE WHEN s.dt>='${d28}' THEN s.v ELSE 0 END) AS float) v28,
      CAST(SUM(CASE WHEN s.dt>='${d90}' THEN s.q ELSE 0 END) AS float) u90, CAST(SUM(CASE WHEN s.dt>='${d90}' THEN s.v ELSE 0 END) AS float) v90,
      CAST(SUM(CASE WHEN s.dt>='${mtd}' THEN s.q ELSE 0 END) AS float) um, CAST(SUM(CASE WHEN s.dt>='${mtd}' THEN s.v ELSE 0 END) AS float) vm,
      CAST(SUM(CASE WHEN s.dt>='${fy}' THEN s.q ELSE 0 END) AS float) uf, CAST(SUM(CASE WHEN s.dt>='${fy}' THEN s.v ELSE 0 END) AS float) vf,
      CAST(SUM(CASE WHEN s.dt>='${lyFrom}' AND s.dt<'${lyEnd}' THEN s.v ELSE 0 END) AS float) vly,
      CONVERT(varchar(10), MAX(CASE WHEN s.q>0 THEN s.dt END), 23) lastSale
    FROM sales s JOIN ${MASTER} m ON m.bc=s.bc
    WHERE 1=1 ${SELL}
    GROUP BY s.loc, m.design;
    SELECT f.Location loc, m.design, MIN(m.descr) descr, MIN(m.cat) cat, MIN(m.cobrand) cobrand, MIN(m.article) article,
      CAST(SUM(f.qty) AS float) onhand, CAST(SUM(f.qty * m.price) AS float) value
    FROM (
      SELECT Location, Barcode, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) qty
      FROM FinishGoodsStockBalance WHERE Location IN (${LOC_IN})
      GROUP BY Location, Barcode
      HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold)>0
    ) f JOIN ${MASTER} m ON m.bc=f.Barcode
    WHERE 1=1 ${SELL}
    GROUP BY f.Location, m.design;
    WITH recv AS (
      SELECT m.LocationTo loc, d.Barcode bc, CAST(m.ReceiveDate AS date) dt, SUM(ISNULL(d.Qty,0)) qty
      FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo=m.ReceiveNo
      WHERE m.LocationTo IN (${LOC_IN}) AND ISNULL(d.Barcode,'')<>'' AND m.ReceiveDate IS NOT NULL
      GROUP BY m.LocationTo, d.Barcode, CAST(m.ReceiveDate AS date)
      UNION ALL
      SELECT rm.Location, rd.Barcode, CAST(rm.RecDate AS date), SUM(ISNULL(rd.Qty,0))
      FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo=rm.RecNo
      WHERE rm.ReceiveType='Receive' AND rm.Location IN (${LOC_IN}) AND ISNULL(rd.Barcode,'')<>'' AND rm.RecDate IS NOT NULL
      GROUP BY rm.Location, rd.Barcode, CAST(rm.RecDate AS date)
    ),
    agg AS (SELECT loc, bc, dt, SUM(qty) qty FROM recv GROUP BY loc, bc, dt HAVING SUM(qty)>0),
    oh AS (
      SELECT Location loc, Barcode bc, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) u
      FROM FinishGoodsStockBalance WHERE Location IN (${LOC_IN})
      GROUP BY Location, Barcode HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold)>0
    ),
    ranked AS (
      SELECT a.loc, a.bc, a.dt, a.qty, o.u, SUM(a.qty) OVER (PARTITION BY a.loc, a.bc ORDER BY a.dt DESC ROWS UNBOUNDED PRECEDING) cum
      FROM agg a JOIN oh o ON o.loc=a.loc AND o.bc=a.bc
    ),
    held AS (
      SELECT loc, bc, DATEDIFF(DAY, dt, '${today}') age, CASE WHEN cum<=u THEN qty ELSE u-(cum-qty) END take
      FROM ranked WHERE (cum-qty)<u
    )
    SELECT h.loc, m.design,
      CAST(SUM(CASE WHEN h.age<=60 THEN h.take ELSE 0 END) AS float) a0,
      CAST(SUM(CASE WHEN h.age BETWEEN 61 AND 120 THEN h.take ELSE 0 END) AS float) a1,
      CAST(SUM(CASE WHEN h.age BETWEEN 121 AND 180 THEN h.take ELSE 0 END) AS float) a2,
      CAST(SUM(CASE WHEN h.age BETWEEN 181 AND 365 THEN h.take ELSE 0 END) AS float) a3,
      CAST(SUM(CASE WHEN h.age>365 THEN h.take ELSE 0 END) AS float) a4,
      CAST(SUM(CASE WHEN h.age<=60 THEN h.take*m.price ELSE 0 END) AS float) v0,
      CAST(SUM(CASE WHEN h.age BETWEEN 61 AND 120 THEN h.take*m.price ELSE 0 END) AS float) v1,
      CAST(SUM(CASE WHEN h.age BETWEEN 121 AND 180 THEN h.take*m.price ELSE 0 END) AS float) v2,
      CAST(SUM(CASE WHEN h.age BETWEEN 181 AND 365 THEN h.take*m.price ELSE 0 END) AS float) v3,
      CAST(SUM(CASE WHEN h.age>365 THEN h.take*m.price ELSE 0 END) AS float) v4
    FROM held h JOIN ${MASTER} m ON m.bc=h.bc
    WHERE 1=1 ${SELL}
    GROUP BY h.loc, m.design;
    SELECT m.design, CONVERT(varchar(10), MIN(x.dt), 23) firstIn
    FROM (
      SELECT d.Barcode bc, CAST(m.ReceiveDate AS date) dt
      FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo=m.ReceiveNo
      WHERE ISNULL(d.Barcode,'')<>'' AND m.ReceiveDate IS NOT NULL AND ISNULL(d.Qty,0)>0
      UNION ALL
      SELECT rd.Barcode, CAST(rm.RecDate AS date)
      FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo=rm.RecNo
      WHERE rm.ReceiveType='Receive' AND ISNULL(rd.Barcode,'')<>'' AND rm.RecDate IS NOT NULL AND ISNULL(rd.Qty,0)>0
    ) x JOIN ${MASTER} m ON m.bc=x.bc
    WHERE 1=1 ${SELL}
    GROUP BY m.design;
    SELECT f.Location loc, ISNULL(NULLIF(m.cat,''),'(no category)') cat, ISNULL(NULLIF(m.article,''),'(no article)') article, ISNULL(m.size,'PCS') size,
      CAST(SUM(f.qty) AS float) onhand
    FROM (
      SELECT Location, Barcode, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) qty
      FROM FinishGoodsStockBalance WHERE Location IN (${LOC_IN})
      GROUP BY Location, Barcode HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold)>0
    ) f JOIN ${MASTER} m ON m.bc=f.Barcode
    WHERE 1=1 ${SELL}
    GROUP BY f.Location, ISNULL(NULLIF(m.cat,''),'(no category)'), ISNULL(NULLIF(m.article,''),'(no article)'), ISNULL(m.size,'PCS');
    WITH sales AS (
      SELECT s.Location loc, s.Barcode bc, CAST(s.BillDate AS date) dt, CAST(ISNULL(s.Qty,0) AS float) q
      FROM SalesBI s
      WHERE s.Location IN (${LOC_IN}) AND s.Location<>'${ECOM}' AND s.BillDate>='${fy}' AND s.BillDate<'${end}'
        AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')
      UNION ALL
      SELECT '${ECOM}', LTRIM(RTRIM(SKU)), CAST(BookingDate AS date), CAST(ISNULL(Qty,0) AS float)
      FROM tbl_oe_orders WHERE BookingDate>='${fy}' AND BookingDate<'${end}'
    )
    SELECT s.loc, ISNULL(NULLIF(m.cat,''),'(no category)') cat, ISNULL(NULLIF(m.article,''),'(no article)') article, ISNULL(m.size,'PCS') size,
      CAST(SUM(CASE WHEN s.dt>='${d28}' THEN s.q ELSE 0 END) AS float) u28,
      CAST(SUM(CASE WHEN s.dt>='${d90}' THEN s.q ELSE 0 END) AS float) u90,
      CAST(SUM(CASE WHEN s.dt>='${mtd}' THEN s.q ELSE 0 END) AS float) um,
      CAST(SUM(s.q) AS float) uf
    FROM sales s JOIN ${MASTER} m ON m.bc=s.bc
    WHERE 1=1 ${SELL}
    GROUP BY s.loc, ISNULL(NULLIF(m.cat,''),'(no category)'), ISNULL(NULLIF(m.article,''),'(no article)'), ISNULL(m.size,'PCS');
    SELECT f.Location loc, m.design, ISNULL(NULLIF(LTRIM(RTRIM(m.colour)),''),'(no colour)') colour,
      ISNULL(NULLIF(m.cat,''),'(no category)') cat, MIN(m.cobrand) grp, CAST(SUM(f.qty) AS float) onhand
    FROM (
      SELECT Location, Barcode, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) qty
      FROM FinishGoodsStockBalance WHERE Location IN (${LOC_IN})
      GROUP BY Location, Barcode HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold)>0
    ) f JOIN ${MASTER} m ON m.bc=f.Barcode
    WHERE 1=1 ${SELL}
    GROUP BY f.Location, m.design, ISNULL(NULLIF(LTRIM(RTRIM(m.colour)),''),'(no colour)'), ISNULL(NULLIF(m.cat,''),'(no category)');
    WITH sales AS (
      SELECT s.Location loc, s.Barcode bc, CAST(s.BillDate AS date) dt, CAST(ISNULL(s.Qty,0) AS float) q
      FROM SalesBI s
      WHERE s.Location IN (${LOC_IN}) AND s.Location<>'${ECOM}' AND s.BillDate>='${fy}' AND s.BillDate<'${end}'
        AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')
      UNION ALL
      SELECT '${ECOM}', LTRIM(RTRIM(SKU)), CAST(BookingDate AS date), CAST(ISNULL(Qty,0) AS float)
      FROM tbl_oe_orders WHERE BookingDate>='${fy}' AND BookingDate<'${end}'
    )
    SELECT s.loc, m.design, ISNULL(NULLIF(LTRIM(RTRIM(m.colour)),''),'(no colour)') colour,
      ISNULL(NULLIF(m.cat,''),'(no category)') cat, MIN(m.cobrand) grp,
      CAST(SUM(CASE WHEN s.dt>='${d28}' THEN s.q ELSE 0 END) AS float) u28,
      CAST(SUM(CASE WHEN s.dt>='${d90}' THEN s.q ELSE 0 END) AS float) u90,
      CAST(SUM(CASE WHEN s.dt>='${mtd}' THEN s.q ELSE 0 END) AS float) um,
      CAST(SUM(s.q) AS float) uf
    FROM sales s JOIN ${MASTER} m ON m.bc=s.bc
    WHERE 1=1 ${SELL}
    GROUP BY s.loc, m.design, ISNULL(NULLIF(LTRIM(RTRIM(m.colour)),''),'(no colour)'), ISNULL(NULLIF(m.cat,''),'(no category)');
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const by = new Map<string, Cell>();
  const cell = (loc: string, design: string) => {
    const key = `${loc}|${design}`;
    let row = by.get(key);
    if (!row) {
      row = blank(loc, design);
      by.set(key, row);
    }
    return row;
  };
  const text = (row: Cell, descr: unknown, cat: unknown, cobrand: unknown, article: unknown) => {
    row.desc = row.desc || String(descr || "").trim();
    row.cat = row.cat || String(cat || "").trim() || "(no category)";
    row.cobrand = row.cobrand || String(cobrand || "").trim();
    row.article = row.article || String(article || "").trim();
    if (!row.desc) row.desc = row.article;
  };
  for (const row of sets[0] || []) {
    const loc = String(row.loc || "").trim();
    const design = String(row.design || "").trim();
    if (!LOCS.includes(loc) || !design) continue;
    const item = cell(loc, design);
    text(item, row.descr, row.cat, row.cobrand, row.article);
    item.uL = num(row.uL);
    item.vL = num(row.vL);
    item.u28 = num(row.u28);
    item.v28 = num(row.v28);
    item.u90 = num(row.u90);
    item.v90 = num(row.v90);
    item.um = num(row.um);
    item.vm = num(row.vm);
    item.uf = num(row.uf);
    item.vf = num(row.vf);
    item.vly = num(row.vly);
    item.last = day(row.lastSale);
  }
  for (const row of sets[1] || []) {
    const loc = String(row.loc || "").trim();
    const design = String(row.design || "").trim();
    if (!LOCS.includes(loc) || !design) continue;
    const item = cell(loc, design);
    text(item, row.descr, row.cat, row.cobrand, row.article);
    item.on = num(row.onhand);
    item.value = num(row.value);
  }
  for (const row of sets[2] || []) {
    const item = by.get(`${String(row.loc || "").trim()}|${String(row.design || "").trim()}`);
    if (!item) continue;
    const bands = [num(row.a0), num(row.a1), num(row.a2), num(row.a3), num(row.a4)];
    const values = [num(row.v0), num(row.v1), num(row.v2), num(row.v3), num(row.v4)];
    let sum = bands.reduce((total, value) => total + value, 0);
    if (sum > item.on) {
      let over = sum - item.on;
      for (let i = 4; i >= 0 && over > 0; i--) {
        const cut = Math.min(bands[i], over);
        const share = bands[i] ? values[i] * (cut / bands[i]) : 0;
        bands[i] -= cut;
        values[i] -= share;
        over -= cut;
      }
      sum = item.on;
    }
    item.age = [...bands, Math.max(0, item.on - sum)];
    const known = values.reduce((total, value) => total + value, 0);
    item.ageValue = [...values, item.on > sum && item.on ? ((item.value - known) > 0 ? item.value - known : (item.value / item.on) * (item.on - sum)) : 0];
  }
  const first = new Map<string, string>();
  for (const row of sets[3] || []) first.set(String(row.design || "").trim(), day(row.firstIn));
  for (const item of by.values()) {
    item.first = first.get(item.design) || "";
    item.disc = stopped.has(item.article.trim().toLowerCase());
    item.clearance = sale.designs.has(item.design);
    item.segment = segmentOf(item.cat, item.cobrand, map);
    item.season = seasonOf(item.first, item.segment);
    if (item.on && item.age.every((value) => value === 0)) {
      (item.age as number[])[5] = item.on;
      item.ageValue[5] = item.value;
    }
  }
  const sizes = new Map<string, SizeCell>();
  const size = (loc: string, cat: string, article: string, label: string) => {
    const key = `${loc}|${cat}|${article}|${label}`;
    let row = sizes.get(key);
    if (!row) {
      row = { loc, cat, article, size: label, on: 0, u28: 0, u90: 0, um: 0, uf: 0 };
      sizes.set(key, row);
    }
    return row;
  };
  for (const row of sets[4] || []) size(String(row.loc || "").trim(), String(row.cat || ""), String(row.article || ""), String(row.size || "PCS")).on += num(row.onhand);
  for (const row of sets[5] || []) {
    const item = size(String(row.loc || "").trim(), String(row.cat || ""), String(row.article || ""), String(row.size || "PCS"));
    item.u28 += num(row.u28);
    item.u90 += num(row.u90);
    item.um += num(row.um);
    item.uf += num(row.uf);
  }
  const colours = new Map<string, ColourCell>();
  const colour = (loc: string, design: string, name: string, cat: string) => {
    const key = `${loc}|${design}|${name}|${cat}`;
    let row = colours.get(key);
    if (!row) {
      row = { loc, design, colour: name, cat, group: "", on: 0, u28: 0, u90: 0, um: 0, uf: 0 };
      colours.set(key, row);
    }
    return row;
  };
  for (const row of sets[6] || []) {
    const item = colour(String(row.loc || "").trim(), String(row.design || "").trim(), String(row.colour || ""), String(row.cat || ""));
    item.group = item.group || String(row.grp || "").trim();
    item.on += num(row.onhand);
  }
  for (const row of sets[7] || []) {
    const item = colour(String(row.loc || "").trim(), String(row.design || "").trim(), String(row.colour || ""), String(row.cat || ""));
    item.group = item.group || String(row.grp || "").trim();
    item.u28 += num(row.u28);
    item.u90 += num(row.u90);
    item.um += num(row.um);
    item.uf += num(row.uf);
  }
  const feed: Feed = {
    cells: [...by.values()].filter((row) => (row.on > 0 || row.uf !== 0 || row.u90 !== 0) && (row.on > 0 || row.uL !== 0)),
    sizes: [...sizes.values()].filter((row) => row.on > 0 || row.uf !== 0),
    colours: [...colours.values()].filter((row) => row.on > 0 || row.uf !== 0),
    today,
    winFrom: { d28, d90, mtd, fy },
    clearanceName: sale.name,
    clearanceCount: sale.designs.size,
  };
  return feed;
}

export type StockQuery = { view: StockView; win: StockWin; scope: string; cat: string; status: string; q: string; n: number; by: "cat" | "art" };

export function readStockQuery(q: { view?: string; win?: string; scope?: string; cat?: string; status?: string; q?: string; n?: string; by?: string }): StockQuery {
  const view = (STOCK_VIEWS as readonly string[]).includes(q.view || "") ? (q.view as StockView) : "stock";
  const win = (STOCK_WINS as readonly string[]).includes(q.win || "") ? (q.win as StockWin) : "d28";
  const scope = q.scope === "company" || q.scope === "central" || q.scope === "ecom" || shopByCode(q.scope || "") ? String(q.scope) : "shops";
  const n = q.n === "20" || q.n === "50" ? Number(q.n) : 10;
  return { view, win, scope, cat: String(q.cat || ""), status: String(q.status || ""), q: String(q.q || "").trim(), n, by: q.by === "art" ? "art" : "cat" };
}

function scopeLocs(scope: string) {
  if (scope === "company") return LOCS;
  if (scope === "central") return [CENTRAL];
  if (scope === "ecom") return [ECOM];
  if (shopByCode(scope)) return [scope];
  return SHOPS.map((shop) => shop.code);
}

function scopeLabel(scope: string) {
  if (scope === "company") return "Whole company";
  if (scope === "central") return "Central warehouse";
  if (scope === "ecom") return "E-commerce";
  if (shopByCode(scope)) return place(scope);
  return "All 9 shops";
}

function windowOf(row: Cell, win: StockWin) {
  if (win === "d90") return { u: row.u90, v: row.v90 };
  if (win === "mtd") return { u: row.um, v: row.vm };
  if (win === "fy") return { u: row.uf, v: row.vf };
  return { u: row.u28, v: row.v28 };
}

function sizeWindow(row: SizeCell, win: StockWin) {
  if (win === "d90") return row.u90;
  if (win === "mtd") return row.um;
  if (win === "fy") return row.uf;
  return row.u28;
}

function colourWindow(row: ColourCell, win: StockWin) {
  if (win === "d90") return row.u90;
  if (win === "mtd") return row.um;
  if (win === "fy") return row.uf;
  return row.u28;
}

type Design = {
  design: string;
  desc: string;
  cat: string;
  article: string;
  segment: string;
  season: string;
  first: string;
  on: number;
  value: number;
  age: number[];
  uL: number;
  vL: number;
  u28: number;
  wu: number;
  wv: number;
  last: string;
  disc: boolean;
  clearance: boolean;
  vly: number;
};

function designs(feed: Feed, locs: string[], win: StockWin) {
  const picked = new Set(locs);
  const by = new Map<string, Design>();
  for (const row of feed.cells) {
    if (!picked.has(row.loc)) continue;
    let item = by.get(row.design);
    if (!item) {
      item = { design: row.design, desc: row.desc, cat: row.cat, article: row.article, segment: row.segment, season: row.season, first: row.first, on: 0, value: 0, age: [0, 0, 0, 0, 0, 0] as number[], uL: 0, vL: 0, u28: 0, wu: 0, wv: 0, last: "", disc: row.disc, clearance: row.clearance, vly: 0 };
      by.set(row.design, item);
    }
    const sold = windowOf(row, win);
    item.on += row.on;
    item.value += row.value;
    item.uL += row.uL;
    item.vL += row.vL;
    item.u28 += row.u28;
    item.wu += sold.u;
    item.wv += sold.v;
    item.vly += row.vly;
    if (row.last > item.last) item.last = row.last;
    row.age.forEach((qty, index) => { item!.age[index] += qty; });
  }
  return [...by.values()].filter((row) => row.on > 0 || row.wu !== 0 || row.uL !== 0);
}

function status(today: string, row: Design): [string, string] {
  if (row.on <= 0) return ["Sold out", "muted"];
  if (row.first && days(row.first, today) <= 28) return ["New", "up"];
  if (!row.last || days(row.last, today) > 60) return ["Dead", "down"];
  const week = row.u28 / 4;
  if (week <= 0) return ["Slow", "warn"];
  const cover = row.on / week;
  return cover < 4 ? ["Fast", "up"] : cover > 26 ? ["Slow", "warn"] : ["Normal", ""];
}

async function monthTargets(month: string, locs: string[]) {
  const raw = (await readTargetsConfig()) as { months?: Record<string, { retail?: { stores?: { code?: string; target?: number }[] } }> } | null;
  const stores = raw?.months?.[month]?.retail?.stores || [];
  let target = 0;
  let withTarget = 0;
  const codes = new Set(locs.filter((code) => shopByCode(code)));
  for (const store of stores) {
    const code = String(store.code || "");
    if (!codes.has(code)) continue;
    const typed = (await shopTarget(month, code)).target;
    const amount = typed && typed > 0 ? typed : Number(store.target) || 0;
    if (!amount) continue;
    target += amount;
    withTarget++;
  }
  return { target, withTarget, shops: codes.size };
}

const LETTER = ["XS", "S", "S/M", "M", "L", "L/XL", "XL", "XXL", "XXXL", "3XL"];

function family(size: string): [string, number] {
  const label = size.toUpperCase().trim();
  const index = LETTER.indexOf(label);
  if (index >= 0) return ["Clothing sizes", index];
  if (/\(\d+\)/.test(label)) return ["Shoe sizes", parseFloat(label)];
  if (/^\d+(\.\d+)?$/.test(label)) {
    const value = parseFloat(label);
    return value >= 26 ? ["Waist sizes", value] : ["Ring / small sizes", value];
  }
  return ["One size", 0];
}

export async function getRetailStock(q: StockQuery) {
  const feed = await loadFeed();
  const locs = scopeLocs(q.scope);
  const picked = new Set(locs);
  const rows = designs(feed, locs, q.win);
  const categories = [...new Set(rows.map((row) => row.cat))].sort();
  const common = { view: q.view, win: q.win, scope: q.scope, scopeLabel: scopeLabel(q.scope), winLabel: WIN_LABEL[q.win], winFrom: feed.winFrom[q.win], today: feed.today, categories, clearanceName: feed.clearanceName, clearanceCount: feed.clearanceCount, ageBands: AGE };
  const matched = (row: Design) => (!q.cat || row.cat === q.cat) && (!q.q || `${row.design} ${row.desc} ${row.article}`.toLowerCase().includes(q.q.toLowerCase()));

  if (q.view === "stock" || q.view === "newdisc" || q.view === "cover") {
    const stores = locs.map((code) => {
      const group = { clr: { on: 0, sold: 0, sales: 0 }, new: { on: 0, sold: 0, sales: 0 }, reg: { on: 0, sold: 0, sales: 0 } };
      const total = { code, name: place(code), on: 0, value: 0, age: [0, 0, 0, 0, 0, 0] as number[], ageValue: [0, 0, 0, 0, 0, 0] as number[], u28: 0, group };
      for (const row of feed.cells) {
        if (row.loc !== code) continue;
        const sold = windowOf(row, q.win);
        total.on += row.on;
        total.value += row.value;
        total.u28 += row.u28;
        row.age.forEach((qty, index) => { total.age[index] += qty; total.ageValue[index] += row.ageValue[index]; });
        const key = row.clearance ? "clr" : row.first && days(row.first, feed.today) <= NEW_DAYS ? "new" : "reg";
        total.group[key].on += row.on;
        total.group[key].sold += sold.u;
        total.group[key].sales += sold.v;
      }
      return total;
    }).filter((row) => row.on > 0 || row.u28 !== 0 || row.group.clr.sold || row.group.new.sold || row.group.reg.sold);
    return { ...common, stores };
  }

  if (q.view === "design" || q.view === "top" || q.view === "ageing" || q.view === "segment" || q.view === "season") {
    return { ...common, designs: rows.filter(matched), all: rows };
  }

  if (q.view === "size") {
    return { ...common, sizes: feed.sizes.filter((row) => picked.has(row.loc) && (!q.cat || row.cat === q.cat)) };
  }

  return { ...common, colours: feed.colours.filter((row) => picked.has(row.loc)) };
}

export function designStatus(today: string, row: Design) {
  return status(today, row);
}

export function designCover(row: Design) {
  const week = row.u28 / 4;
  return { week, cover: week > 0 ? row.on / week : null, sell: row.uL + row.on > 0 ? (Math.max(0, row.uL) / (row.uL + row.on)) * 100 : null };
}

export async function segmentTable(data: Awaited<ReturnType<typeof getRetailStock>>, q: StockQuery) {
  if (!("designs" in data)) return { rows: [], hasTarget: false, shops: 0, withTarget: 0, lastYear: "" };
  const order = ["Fashion", "Basic", "Accessories", "Footwear & Personal Care", "Other"];
  const by = new Map<string, { segment: string; sold: number; sales: number; on: number; value: number; ly: number }>();
  for (const name of order) by.set(name, { segment: name, sold: 0, sales: 0, on: 0, value: 0, ly: 0 });
  for (const row of data.all) {
    const item = by.get(row.segment) || by.get("Other")!;
    item.sold += row.wu;
    item.sales += row.wv;
    item.on += row.on;
    item.value += row.value;
    item.ly += row.vly;
  }
  const month = data.today.slice(0, 7);
  const targets = q.win === "mtd" ? await monthTargets(month, scopeLocs(q.scope)) : { target: 0, withTarget: 0, shops: 0 };
  const known = SEGS.map((name) => by.get(name)!);
  const ly = known.reduce((total, row) => total + row.ly, 0);
  const elapsed = Math.min(dim(+month.slice(0, 4), +month.slice(5, 7)), +data.today.slice(8)) / dim(+month.slice(0, 4), +month.slice(5, 7));
  const rows = order.map((name) => {
    const row = by.get(name)!;
    const share = ly > 0 && (SEGS as readonly string[]).includes(name) ? row.ly / ly : null;
    return { ...row, share, target: targets.target && share != null ? targets.target * elapsed * share : null };
  }).filter((row) => row.sold || row.on || row.sales || row.target);
  return { rows, hasTarget: q.win === "mtd" && targets.target > 0 && ly > 0, shops: targets.shops, withTarget: targets.withTarget, lastYear: `${+month.slice(0, 4) - 1}-${month.slice(5, 7)}` };
}

export function sizeTables(rows: SizeCell[], win: StockWin, by: "cat" | "art") {
  const fam = new Map<string, { name: string; sizes: Map<string, number>; groups: Map<string, Map<string, [number, number]>> }>();
  for (const row of rows) {
    const [name, order] = family(row.size);
    const label = name === "One size" ? "One size" : row.size.toUpperCase().trim();
    const groupName = by === "art" ? row.article : row.cat;
    let familyRow = fam.get(name);
    if (!familyRow) {
      familyRow = { name, sizes: new Map(), groups: new Map() };
      fam.set(name, familyRow);
    }
    familyRow.sizes.set(label, order);
    let group = familyRow.groups.get(groupName);
    if (!group) {
      group = new Map();
      familyRow.groups.set(groupName, group);
    }
    const cell = group.get(label) || [0, 0];
    cell[0] += row.on;
    cell[1] += sizeWindow(row, win);
    group.set(label, cell);
  }
  const names = ["Clothing sizes", "Waist sizes", "Shoe sizes", "Ring / small sizes", "One size"];
  return names.filter((name) => fam.has(name)).map((name) => {
    const familyRow = fam.get(name)!;
    const cols = [...familyRow.sizes.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
    const groups = [...familyRow.groups.entries()].map(([group, cells]) => {
      let on = 0;
      let sold = 0;
      for (const col of cols) {
        const cell = cells.get(col) || [0, 0];
        on += cell[0];
        sold += cell[1];
      }
      let best: [string, number] | null = null;
      let gap: [string, number] | null = null;
      for (const col of cols) {
        const cell = cells.get(col) || [0, 0];
        if (cell[1] > 0 && (!best || cell[1] > best[1])) best = [col, cell[1]];
        if (sold > 0 && on > 0) {
          const diff = cell[1] / sold - cell[0] / on;
          if (diff > 0.05 && (!gap || diff > gap[1])) gap = [col, diff];
        }
      }
      return { group, cells, on, sold, best: best?.[0] || "", gap };
    }).sort((a, b) => b.sold - a.sold);
    return { name, cols, groups };
  });
}

export function optionRows(rows: ColourCell[], win: StockWin) {
  const by = new Map<string, { cat: string; group: string; options: Set<string>; inStock: Set<string>; sold: Set<string> }>();
  for (const row of rows) {
    const sold = colourWindow(row, win);
    if (row.on <= 0 && sold <= 0) continue;
    let item = by.get(row.cat);
    if (!item) {
      item = { cat: row.cat, group: row.group, options: new Set(), inStock: new Set(), sold: new Set() };
      by.set(row.cat, item);
    }
    item.group = item.group || row.group;
    const key = `${row.design}|${row.colour}`;
    item.options.add(key);
    if (row.on > 0) item.inStock.add(key);
    if (sold > 0) item.sold.add(key);
  }
  return [...by.values()].map((row) => ({
    cat: row.cat,
    group: row.group,
    options: row.options.size,
    inStock: row.inStock.size,
    sold: row.sold.size,
    zero: row.options.size - row.sold.size,
  })).filter((row) => row.options).sort((a, b) => b.options - a.options);
}

export type { Design };
