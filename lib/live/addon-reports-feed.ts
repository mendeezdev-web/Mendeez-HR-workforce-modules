import { getPool, gtechBatch } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { EXPLORER_COLS, getStockExplorer } from "@/lib/live/stock-explorer-feed";
import { getStockPicture } from "@/lib/live/stock-picture-feed";
import { SHOPS } from "@/lib/shops";

const CLEARANCE_KEY = "addon-reports-clearance";

/**
 * The add-on reports feed - the port of finance-dashboard/tools/refresh_addon_reports.ps1 and
 * build_addon_reports.mjs, which wrote data/addon_reports.json for the outlet "stock & product"
 * report tabs (stock on hand, design performance, top/bottom, sizes, options, ageing, segments,
 * new vs discounted, season, cover).
 *
 * The pieces the nightly build joined from files are joined here from live feeds instead:
 *   - the house balance, sellable/b-grade flags and master fields come from getStockExplorer();
 *   - the category -> class map behind the four segments comes from getStockPicture();
 *   - the discontinue list is authored (app_config key planning_reference);
 *   - "discounted" is the running Red November clearance price list (app_config key red_november).
 * What still comes straight from GTech, in one batch: lifetime / 28 / 90 / month / financial-year
 * units and value per (location, barcode), the FIFO age bands of what is on the shelf, the first
 * arrival of each barcode, and last year's same-month category mix per shop (for segment targets).
 *
 * CARRIES PRIME COST - server only, never a manager payload. Shape matches addon_reports.json row
 * for row: locs [code,name,type], designs [no,desc,cat,cobrand,article,segment,disc,season,first,
 * clearance], items [design,colour,size,price,cost], rows [loc,item,on,a0..a4,unknown,uL,vL,u28,
 * v28,u90,v90,um,vm,uf,vf,last_sale].
 */

const FRESH_MS = 10 * 60_000;
const ECOM = "00100010019";
const KEEP = new Set(["retail", "central", "ecom"]);
const FOOT = new Set(["shoes", "slides", "perfume"]);
const SHOP_IN = SHOPS.map((shop) => `'${shop.code}'`).join(",");

type Raw = Record<string, unknown>;

export type AddonFeed = {
  generated: string;
  today: string;
  fy_start: string;
  win: { d28: string; d90: string; mtd: string; fy: string };
  age_bands: string[];
  stock_as_of: string;
  clearance_name: string;
  clearance_designs: number;
  note: string;
  locs: [string, string, string][];
  designs: (string | number)[][];
  items: (string | number)[][];
  rows: (string | number)[][];
  /** last year, same month, units per shop per category - the basis for the segment targets */
  ly: Record<string, Record<string, number>>;
};

type Master = {
  dn: string;
  dd: string;
  cat: string;
  cb: string;
  col: string;
  sz: string;
  itm: string;
  price: number;
  cost: number;
  rej: string;
  nfs: string;
};

type Sale = { uL: number; vL: number; u28: number; v28: number; u90: number; v90: number; um: number; vm: number; uf: number; vf: number; last: string };

let cache: { at: number; feed: AddonFeed } | null = null;

const lc = (value: unknown) => String(value ?? "").trim().toLowerCase();

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function raw(value: unknown) {
  return String(value ?? "").trim();
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function fyStart(iso: string) {
  const year = iso.slice(5, 7) >= "07" ? iso.slice(0, 4) : String(Number(iso.slice(0, 4)) - 1);
  return `${year}-07-01`;
}

function segOf(cls: Record<string, string>, cat: string, cobrand: string) {
  const key = lc(cat);
  if (FOOT.has(key) || /foot ?wear|perfume/i.test(cobrand)) return "Footwear & Personal Care";
  const found = cls[key];
  if (found === "fashion" || found === "winter") return "Fashion";
  if (found === "basics") return "Basic";
  if (found === "accessories") return "Accessories";
  if (/winter|shirt|bottom|suiting|summer/i.test(cobrand)) return "Fashion";
  if (/undergarment|socks|vest|lounge/i.test(cobrand)) return "Basic";
  if (/acc|jewel|bag|gift/i.test(cobrand)) return "Accessories";
  return "Other";
}

function seasonOf(first: string, seg: string) {
  if (seg !== "Fashion") return "All-year lines";
  if (!first) return "Arrival date unknown";
  const year = Number(first.slice(0, 4));
  const month = Number(first.slice(5, 7));
  if (month >= 3 && month <= 8) return `SS${String(year).slice(2)}`;
  return `AW${String(month <= 2 ? year - 1 : year).slice(2)}`;
}

const notSellable = (cat: string, cobrand: string, item: string) =>
  /^(hanger|papper bags)$/i.test(cat) || /shopping bags/i.test(cobrand) || /hanger|pap+er bag|poly bag/i.test(item) || /packag/i.test(cat);

async function build(): Promise<AddonFeed> {
  const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const d28 = addDays(today, -27);
  const d90 = addDays(today, -89);
  const mtd = `${today.slice(0, 7)}-01`;
  const fy = fyStart(today);
  const lyYear = Number(today.slice(0, 4)) - 1;
  const lyMonth = Number(today.slice(5, 7));
  const lyFrom = `${lyYear}-${pad(lyMonth)}-01`;
  const lyTo = lyMonth === 12 ? `${lyYear + 1}-01-01` : `${lyYear}-${pad(lyMonth + 1)}-01`;

  const [explorer, picture] = await Promise.all([getStockExplorer(), getStockPicture().catch(() => null)]);

  const cls: Record<string, string> = {};
  for (const row of picture?.categories || []) {
    const cat = lc((row as Raw).cat);
    const klass = raw((row as Raw).cls);
    if (cat && klass) cls[cat] = klass;
  }
  const reference = await readAppConfig<{ discontinue?: string[] }>("planning_reference");
  const discontinued = new Set((reference?.discontinue || []).map(lc));
  const sale = await readAppConfig<{ launch?: string; from?: string; to?: string; name?: string; red_prices?: Record<string, unknown> }>("red_november");
  let clearance = new Set<string>();
  let clearanceName = "";
  if (!sale) {
    markFallback(CLEARANCE_KEY, "The Red November sale list is not available from the app store, so the discounted flags in the stock reports are not set.");
  } else {
    clearFallback(CLEARANCE_KEY);
    if (today >= String(sale.launch || sale.from || "") && today <= String(sale.to || "")) {
      clearance = new Set(Object.keys(sale.red_prices || {}));
      clearanceName = String(sale.name || "the current sale");
    }
  }

  await getPool();
  const [salesRows, ageRows, firstRows, lyRows] = await gtechBatch(
    `;WITH s AS (
  SELECT Location loc, LTRIM(RTRIM(Barcode)) bc, CAST(BillDate AS date) dt, CAST(ISNULL(Qty,0) AS float) q, CAST(ISNULL(NetSale,0) AS float) v
  FROM SalesBI WHERE Location <> '${ECOM}' AND BillDate <= '${today}'
  UNION ALL
  SELECT '${ECOM}', LTRIM(RTRIM(SKU)), CAST(BookingDate AS date), CAST(ISNULL(Qty,0) AS float), CAST(ISNULL(ItemNetSale,0) AS float)
  FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate <= '${today}'
)
SELECT s.loc loc, s.bc bc,
  CAST(SUM(s.q) AS int) uL, CAST(SUM(s.v) AS int) vL,
  CAST(SUM(CASE WHEN s.dt >= '${d28}' THEN s.q ELSE 0 END) AS int) u28,
  CAST(SUM(CASE WHEN s.dt >= '${d28}' THEN s.v ELSE 0 END) AS int) v28,
  CAST(SUM(CASE WHEN s.dt >= '${d90}' THEN s.q ELSE 0 END) AS int) u90,
  CAST(SUM(CASE WHEN s.dt >= '${d90}' THEN s.v ELSE 0 END) AS int) v90,
  CAST(SUM(CASE WHEN s.dt >= '${mtd}' THEN s.q ELSE 0 END) AS int) um,
  CAST(SUM(CASE WHEN s.dt >= '${mtd}' THEN s.v ELSE 0 END) AS int) vm,
  CAST(SUM(CASE WHEN s.dt >= '${fy}' THEN s.q ELSE 0 END) AS int) uf,
  CAST(SUM(CASE WHEN s.dt >= '${fy}' THEN s.v ELSE 0 END) AS int) vf,
  CONVERT(varchar(10), MAX(CASE WHEN s.q > 0 THEN s.dt END), 23) last_sale,
  ISNULL(m.DesignNo,'') dn, ISNULL(m.DesignDesc,'') dd, ISNULL(m.CategoryName,'') cat,
  ISNULL(m.CoBrandName,'') cb, ISNULL(m.ColorName,'') col, ISNULL(m.Sizes,'') sz, ISNULL(m.ItemName,'') itm,
  CAST(ISNULL(m.Price,0) AS float) price, CAST(ISNULL(m.PrimeCost,0) AS float) cost,
  LTRIM(RTRIM(ISNULL(CAST(m.Rejection AS varchar(12)),''))) rej,
  LTRIM(RTRIM(ISNULL(CAST(m.NotforSale AS varchar(12)),''))) nfs
FROM s LEFT JOIN MasterData m ON m.Barcode = s.bc
WHERE ISNULL(s.bc,'') <> ''
GROUP BY s.loc, s.bc, m.DesignNo, m.DesignDesc, m.CategoryName, m.CoBrandName, m.ColorName, m.Sizes, m.ItemName,
  m.Price, m.PrimeCost, m.Rejection, m.NotforSale;

;WITH recv AS (
  SELECT m.LocationTo loc, d.Barcode bc, CAST(m.ReceiveDate AS date) dt, SUM(ISNULL(d.Qty,0)) qty
  FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo = m.ReceiveNo
  WHERE ISNULL(d.Barcode,'') <> '' AND m.ReceiveDate IS NOT NULL
  GROUP BY m.LocationTo, d.Barcode, CAST(m.ReceiveDate AS date)
  UNION ALL
  SELECT rm.Location loc, rd.Barcode bc, CAST(rm.RecDate AS date) dt, SUM(ISNULL(rd.Qty,0)) qty
  FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' AND ISNULL(rd.Barcode,'') <> '' AND ISNULL(rm.Location,'') <> '' AND rm.RecDate IS NOT NULL
  GROUP BY rm.Location, rd.Barcode, CAST(rm.RecDate AS date)
),
agg AS ( SELECT loc, bc, dt, SUM(qty) qty FROM recv GROUP BY loc, bc, dt HAVING SUM(qty) > 0 ),
oh AS (
  SELECT Location loc, Barcode bc, SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) u
  FROM FinishGoodsStockBalance GROUP BY Location, Barcode HAVING SUM(OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) > 0
),
ranked AS (
  SELECT a.loc, a.bc, a.dt, a.qty, o.u, SUM(a.qty) OVER (PARTITION BY a.loc, a.bc ORDER BY a.dt DESC ROWS UNBOUNDED PRECEDING) cum
  FROM agg a JOIN oh o ON o.loc = a.loc AND o.bc = a.bc
),
held AS (
  SELECT loc, bc, dt, DATEDIFF(DAY, dt, '${today}') age, CASE WHEN cum <= u THEN qty ELSE u - (cum - qty) END take FROM ranked WHERE (cum - qty) < u
)
SELECT loc, bc,
  CAST(SUM(CASE WHEN age <= 60 THEN take ELSE 0 END) AS int) a0,
  CAST(SUM(CASE WHEN age BETWEEN 61 AND 120 THEN take ELSE 0 END) AS int) a1,
  CAST(SUM(CASE WHEN age BETWEEN 121 AND 180 THEN take ELSE 0 END) AS int) a2,
  CAST(SUM(CASE WHEN age BETWEEN 181 AND 365 THEN take ELSE 0 END) AS int) a3,
  CAST(SUM(CASE WHEN age > 365 THEN take ELSE 0 END) AS int) a4
FROM held GROUP BY loc, bc;

SELECT LTRIM(RTRIM(x.bc)) bc, CONVERT(varchar(10), MIN(x.dt), 23) first_in FROM (
  SELECT d.Barcode bc, CAST(m.ReceiveDate AS date) dt FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo = m.ReceiveNo
  WHERE ISNULL(d.Barcode,'') <> '' AND m.ReceiveDate IS NOT NULL AND ISNULL(d.Qty,0) > 0
  UNION ALL
  SELECT rd.Barcode, CAST(rm.RecDate AS date) FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
  WHERE rm.ReceiveType = 'Receive' AND ISNULL(rd.Barcode,'') <> '' AND rm.RecDate IS NOT NULL AND ISNULL(rd.Qty,0) > 0
) x GROUP BY LTRIM(RTRIM(x.bc));

SELECT s.Location loc, LTRIM(RTRIM(ISNULL(NULLIF(m.CategoryName,''),''))) cat, CAST(SUM(CAST(ISNULL(s.Qty,0) AS float)) AS int) u
FROM SalesBI s LEFT JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.Location IN (${SHOP_IN}) AND s.BillDate >= '${lyFrom}' AND s.BillDate < '${lyTo}'
  AND ISNULL(m.CategoryName,'') <> ''
GROUP BY s.Location, LTRIM(RTRIM(ISNULL(NULLIF(m.CategoryName,''),'')));`,
    600_000,
  );

  const ci: Record<string, number> = {};
  EXPLORER_COLS.forEach((col, i) => {
    ci[col] = i;
  });

  // ---- locations, stock, master
  const locs: [string, string, string][] = [];
  const locIdx: Record<string, number> = {};
  explorer.dims.loc_code.forEach((code, i) => {
    const type = explorer.dims.loc_type[i];
    if (!KEEP.has(type)) return;
    locIdx[code] = locs.length;
    locs.push([code, explorer.dims.loc_name[i], type]);
  });
  if (locIdx[ECOM] === undefined) {
    locIdx[ECOM] = locs.length;
    locs.push([ECOM, "E-COMMERCE", "ecom"]);
  }

  const master = new Map<string, Master>();
  for (const row of explorer.rows) {
    const bc = raw(row[ci.barcode]);
    if (!bc || master.has(bc)) continue;
    master.set(bc, {
      dn: explorer.dims.design[Number(row[ci.design])] || "",
      dd: explorer.dims.design_desc[Number(row[ci.design])] || "",
      cat: explorer.dims.cat[Number(row[ci.cat])] || "",
      cb: explorer.dims.cobrand[Number(row[ci.cobrand])] || "",
      col: explorer.dims.colour[Number(row[ci.colour])] || "",
      sz: explorer.dims.size[Number(row[ci.size])] || "",
      itm: explorer.dims.item[Number(row[ci.item])] || "",
      price: num(row[ci.price]),
      cost: num(row[ci.cost]),
      rej: Number(row[ci.bgrade]) ? "1" : "",
      nfs: Number(row[ci.sellable]) ? "" : "1",
    });
  }

  const stock = new Map<string, number>();
  for (const row of explorer.rows) {
    const code = explorer.dims.loc_code[Number(row[ci.loc])];
    if (locIdx[code] === undefined) continue;
    if (!Number(row[ci.sellable]) || Number(row[ci.bgrade])) continue;
    const key = `${code}|${raw(row[ci.barcode])}`;
    stock.set(key, (stock.get(key) || 0) + num(row[ci.qty]));
  }

  // ---- sales windows (and the master fields for barcodes that have sold but hold nothing)
  const sales = new Map<string, Sale>();
  for (const row of (salesRows || []) as Raw[]) {
    const loc = raw(row.loc);
    const bc = raw(row.bc);
    if (!loc || !bc) continue;
    const key = `${loc}|${bc}`;
    const found = sales.get(key) || { uL: 0, vL: 0, u28: 0, v28: 0, u90: 0, v90: 0, um: 0, vm: 0, uf: 0, vf: 0, last: "" };
    found.uL += whole(row.uL);
    found.vL += whole(row.vL);
    found.u28 += whole(row.u28);
    found.v28 += whole(row.v28);
    found.u90 += whole(row.u90);
    found.v90 += whole(row.v90);
    found.um += whole(row.um);
    found.vm += whole(row.vm);
    found.uf += whole(row.uf);
    found.vf += whole(row.vf);
    const last = text(row.last_sale, 10);
    if (last > found.last) found.last = last;
    sales.set(key, found);
    if (!master.has(bc)) {
      master.set(bc, {
        dn: raw(row.dn),
        dd: raw(row.dd),
        cat: raw(row.cat),
        cb: raw(row.cb),
        col: raw(row.col),
        sz: raw(row.sz),
        itm: raw(row.itm),
        price: num(row.price),
        cost: num(row.cost),
        rej: raw(row.rej),
        nfs: raw(row.nfs),
      });
    }
  }

  const ages = new Map<string, number[]>();
  for (const row of (ageRows || []) as Raw[]) {
    ages.set(`${raw(row.loc)}|${raw(row.bc)}`, [whole(row.a0), whole(row.a1), whole(row.a2), whole(row.a3), whole(row.a4)]);
  }

  const firstArrival = new Map<string, string>();
  for (const row of (firstRows || []) as Raw[]) {
    const bc = raw(row.bc);
    const first = text(row.first_in, 10);
    if (bc && first) firstArrival.set(bc, first);
  }

  const ly: Record<string, Record<string, number>> = {};
  for (const row of (lyRows || []) as Raw[]) {
    const loc = raw(row.loc);
    const cat = raw(row.cat);
    if (!loc || !cat) continue;
    (ly[loc] ||= {})[cat] = (ly[loc][cat] || 0) + whole(row.u);
  }

  // ---- designs + items
  const designs: (string | number)[][] = [];
  const designIdx = new Map<string, number>();
  const items: (string | number)[][] = [];
  const itemIdx = new Map<string, number>();
  const designFirst = new Map<string, string>();
  for (const [bc, first] of firstArrival) {
    const m = master.get(bc);
    if (!m || !m.dn || !first) continue;
    const seen = designFirst.get(m.dn);
    if (!seen || first < seen) designFirst.set(m.dn, first);
  }

  const itemOf = (bc: string): number => {
    const seen = itemIdx.get(bc);
    if (seen !== undefined) return seen;
    const m = master.get(bc);
    if (!m || !m.dn || notSellable(m.cat, m.cb, m.itm)) {
      itemIdx.set(bc, -1);
      return -1;
    }
    let index = designIdx.get(m.dn);
    if (index === undefined) {
      const segment = segOf(cls, m.cat, m.cb);
      const first = designFirst.get(m.dn) || "";
      index = designs.length;
      designIdx.set(m.dn, index);
      designs.push([
        m.dn,
        m.dd || m.itm,
        m.cat || "(no category)",
        m.cb,
        m.itm,
        segment,
        discontinued.has(lc(m.itm)) ? 1 : 0,
        seasonOf(first, segment),
        first,
        clearance.has(m.dn) ? 1 : 0,
      ]);
    }
    itemIdx.set(bc, -1);
    const at = items.length;
    items.push([index, m.col, m.sz || "PCS", whole(m.price), whole(m.cost)]);
    itemIdx.set(bc, at);
    return at;
  };

  // ---- which (location, design) pairs matter: stock there now, or sold there this financial year
  const designOf = (bc: string) => master.get(bc)?.dn || "";
  const live = new Set<string>();
  for (const key of stock.keys()) {
    const [loc, bc] = key.split("|");
    const dn = designOf(bc);
    if (dn) live.add(`${loc}|${dn}`);
  }
  for (const [key, saleRow] of sales) {
    if (!saleRow.uf && !saleRow.u90) continue;
    const [loc, bc] = key.split("|");
    const dn = designOf(bc);
    if (dn) live.add(`${loc}|${dn}`);
  }

  // ---- rows
  const rows: (string | number)[][] = [];
  const keys = new Set<string>([...stock.keys(), ...sales.keys()]);
  for (const key of keys) {
    const split = key.indexOf("|");
    const loc = key.slice(0, split);
    const bc = key.slice(split + 1);
    const dn = designOf(bc);
    if (!dn || !live.has(`${loc}|${dn}`)) continue;
    const ii = itemOf(bc);
    if (ii < 0) continue;
    const on = Math.max(0, stock.get(key) || 0);
    const aged = ages.get(key);
    const s = sales.get(key);
    let bands = [0, 0, 0, 0, 0];
    let unknown = on;
    if (on && aged) {
      bands = [...aged];
      let sum = bands.reduce((total, value) => total + value, 0);
      if (sum > on) {
        // the receipts say more than the balance: trim the oldest
        let over = sum - on;
        for (let i = 4; i >= 0 && over > 0; i--) {
          const cut = Math.min(bands[i], over);
          bands[i] -= cut;
          over -= cut;
        }
        sum = on;
      }
      unknown = on - sum;
    }
    if (!on && !(s?.uL || 0)) continue;
    rows.push([
      locIdx[loc],
      ii,
      on,
      bands[0],
      bands[1],
      bands[2],
      bands[3],
      bands[4],
      unknown,
      whole(s?.uL),
      whole(s?.vL),
      whole(s?.u28),
      whole(s?.v28),
      whole(s?.u90),
      whole(s?.v90),
      whole(s?.um),
      whole(s?.vm),
      whole(s?.uf),
      whole(s?.vf),
      s?.last || "",
    ]);
  }

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    generated: iso.toISOString().slice(0, 16).replace("T", " "),
    today,
    fy_start: fy,
    win: { d28, d90, mtd, fy },
    age_bands: ["0-60", "61-120", "121-180", "181-365", "365+", "unknown"],
    stock_as_of: explorer.generated,
    clearance_name: clearanceName,
    clearance_designs: clearance.size,
    note: "Add-on reports feed. CARRIES PRIME COST - server only. units = SUM(Qty) net of returns incl. free items; values = NetSale incl GST. Age = the receipt the units on the shelf came from (newest receipts first). Season = estimate from first arrival.",
    locs,
    designs,
    items,
    rows,
    ly,
  };
}

export async function getAddonReports(): Promise<AddonFeed> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
