import sql from "mssql";
import { getPool } from "@/lib/api/gtech";
import { cached, TTL } from "@/lib/services/cache";

// G-Tech Data & Demand (port of the G-TECH DATA & DEMAND panel in finance-dashboard/ecom/index.html).
// WHO: the e-com module (the /ecom layout gates it). WHAT IT READS: GTech FinishGoodsStockBalance and MasterData, read
// only. Units and public sale prices only: no cost (PrimeCost) is selected anywhere in this file.
// The legacy page called a Cloudflare worker per outlet; here one query covers all outlets.

/** The ten outlets of the legacy tab, in its order. Codes are GTech location codes. */
export const GT_OUTLETS = [
  { id: "dha", name: "DHA Cricket Stadium", short: "DHA", loc: "00100010001" },
  { id: "warehouse", name: "The Warehouse (Badar)", short: "Badar", loc: "00100010002" },
  { id: "ocean", name: "Ocean Mall", short: "Ocean", loc: "00100010003" },
  { id: "atrium", name: "Mendeez Atrium Mall", short: "Atrium", loc: "00100010004" },
  { id: "tariq", name: "Tariq Road", short: "Tariq", loc: "00100010008" },
  { id: "lucky", name: "Lucky One Mall", short: "Lucky", loc: "00100010009" },
  { id: "squareone", name: "Square One Mall", short: "Sq.One", loc: "00100010017" },
  { id: "factory", name: "Factory", short: "Factory", loc: "00100020001" },
  { id: "ecommerce", name: "E-Commerce", short: "E-Com", loc: "00100010019" },
  { id: "dolmen", name: "Mendeez Dolmen Mall T.Road", short: "Dolmen", loc: "00100010023" },
] as const;

const LOCS_IN = GT_OUTLETS.map((o) => `'${o.loc}'`).join(",");
// On hand, the same formula the rest of this app uses for FinishGoodsStockBalance.
const ON_HAND = "OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold";
const TIMEOUT_MS = 90_000;

export type StockSummaryRow = { loc: string; skus: number; inStock: number; qty: number };

export type StockHit = {
  barcode: string;
  balanceQty: number;
  locCode: string;
  locationName: string;
  locationShort: string;
  ord: number;
  productName: string;
  size: string;
};

/** One line of the demand list. Built by the server, kept in the browser, sent back with each add. */
export type DemandLine = {
  barcode: string;
  productName: string;
  size: string;
  locCode: string;
  locationName: string;
  locationShort: string;
  ord: number;
  balanceQty: number;
  demandQty: number;
};

export type DemandResult = { ok: boolean; message: string; list: DemandLine[] };

export type InventoryHit = {
  loc: string;
  ord: number;
  barcode: string;
  name: string;
  size: string;
  price: number;
  balanceQty: number;
};

export function outletOf(loc: string) {
  return GT_OUTLETS.find((o) => o.loc === loc) || null;
}

function outletOrder(loc: string) {
  const i = GT_OUTLETS.findIndex((o) => o.loc === loc);
  return i < 0 ? 99 : i;
}

async function run(text: string, params: Record<string, string> = {}): Promise<Record<string, unknown>[]> {
  const pool = await getPool();
  const request = pool.request();
  request.timeout = TIMEOUT_MS;
  for (const [name, value] of Object.entries(params)) request.input(name, sql.NVarChar(80), value);
  const result = await request.query(text);
  return (result.recordsets?.[0] || []) as Record<string, unknown>[];
}

// Per-barcode master data, one row per barcode. The optional filter keeps the subquery small for a lookup.
function masterSql(extraWhere = "") {
  return `(
    SELECT LTRIM(RTRIM(Barcode)) bc,
      MAX(ISNULL(DesignDesc,'')) descr,
      MAX(ISNULL(ItemName,'')) article,
      MAX(NULLIF(LTRIM(RTRIM(Sizes)),'')) size,
      MAX(ISNULL(Price,0)) price
    FROM MasterData
    WHERE ISNULL(Barcode,'') <> '' ${extraWhere}
    GROUP BY LTRIM(RTRIM(Barcode))
  )`;
}

// Per (outlet, barcode) on-hand units.
function stockSql(extraWhere = "") {
  return `(
    SELECT Location AS loc, LTRIM(RTRIM(Barcode)) bc, CAST(SUM(${ON_HAND}) AS float) bal
    FROM FinishGoodsStockBalance
    WHERE Location IN (${LOCS_IN}) AND ISNULL(Barcode,'') <> '' ${extraWhere}
    GROUP BY Location, LTRIM(RTRIM(Barcode))
  )`;
}

/** Live stock per outlet: how many barcodes, how many in stock, and the units. Read when the tab opens. */
export async function getGtechStockSummary(): Promise<StockSummaryRow[]> {
  return cached("production:gtech:stock-summary", TTL.stock, queryStockSummary, { persist: true });
}

async function queryStockSummary(): Promise<StockSummaryRow[]> {
  const rows = await run(`
    SELECT x.loc, COUNT(*) skus, SUM(CASE WHEN x.bal > 0 THEN 1 ELSE 0 END) inStock, CAST(SUM(x.bal) AS float) qty
    FROM ${stockSql()} x
    GROUP BY x.loc`);
  return rows.map((r) => ({
    loc: String(r.loc || ""),
    skus: Number(r.skus) || 0,
    inStock: Number(r.inStock) || 0,
    qty: Number(r.qty) || 0,
  }));
}

const strip = (s: string) => s.replace(/^0+/, "");

/** Stock of one barcode in every outlet. Matches the way the legacy page did: exact, or equal once leading zeros are dropped. */
export async function getBarcodeStock(barcode: string): Promise<StockHit[]> {
  const bc = barcode.trim();
  return cached(`production:gtech:barcode:${bc}`, TTL.stock, () => queryBarcodeStock(bc));
}

/** Same read, never cached. Use before allocating stock to a demand line, so the figure is not up to 5 minutes old. */
export async function getBarcodeStockLive(barcode: string): Promise<StockHit[]> {
  return queryBarcodeStock(barcode.trim());
}

async function queryBarcodeStock(barcode: string): Promise<StockHit[]> {
  const bc = barcode.trim();
  const tail = strip(bc) || bc;
  const pat = `%${tail}`;
  const rows = await run(
    `SELECT f.loc, f.bc, f.bal, ISNULL(m.descr,'') descr, ISNULL(m.article,'') article, ISNULL(m.size,'') size
     FROM ${stockSql("AND LTRIM(RTRIM(Barcode)) LIKE @pat")} f
     LEFT JOIN ${masterSql("AND LTRIM(RTRIM(Barcode)) LIKE @pat")} m ON m.bc = f.bc`,
    { pat },
  );
  const out: StockHit[] = [];
  for (const r of rows) {
    const hitBc = String(r.bc || "").trim();
    if (!(hitBc === bc || strip(hitBc) === strip(bc))) continue;
    const loc = String(r.loc || "");
    const outlet = outletOf(loc);
    if (!outlet) continue;
    out.push({
      barcode: hitBc,
      balanceQty: Number(r.bal) || 0,
      locCode: loc,
      locationName: outlet.name,
      locationShort: outlet.short,
      ord: outletOrder(loc),
      productName: String(r.descr || r.article || "") || "—",
      size: String(r.size || "") || "—",
    });
  }
  return out;
}

/**
 * Adds `pcs` pieces of one barcode to the demand list, the legacy way:
 * - keep one piece in every outlet (a balance of 1 can still be taken);
 * - fill from the outlet with the most remaining first, spill to the next;
 * - refuse when the outlets cannot cover the pieces asked for.
 * Pure: the list it returns is the new list; nothing is stored on the server.
 */
export function allocateDemand(list: DemandLine[], barcode: string, pcs: number, hits: StockHit[]): DemandResult {
  const bc = barcode.trim();
  if (!hits.length) return { ok: false, message: `Barcode ${bc} is not in stock data for any outlet.`, list };

  const found = hits.map((hit) => {
    const maxDemand = hit.balanceQty === 1 ? 1 : Math.max(0, hit.balanceQty - 1);
    const already = list
      .filter((line) => line.barcode === hit.barcode && line.locCode === hit.locCode)
      .reduce((sum, line) => sum + line.demandQty, 0);
    return { hit, remaining: Math.max(0, maxDemand - already) };
  });

  const total = found.reduce((sum, f) => sum + f.remaining, 0);
  if (total === 0) return { ok: false, message: `Barcode ${bc}: nothing left to demand.`, list };
  if (pcs > total) return { ok: false, message: `Only ${total} pcs of ${bc} can be demanded (you asked for ${pcs}).`, list };

  const next: DemandLine[] = [];
  let need = pcs;
  const split: { short: string; take: number }[] = [];
  for (const f of found.filter((x) => x.remaining > 0).sort((a, b) => b.remaining - a.remaining)) {
    if (need <= 0) break;
    const take = Math.min(need, f.remaining);
    next.push({
      barcode: f.hit.barcode,
      productName: f.hit.productName,
      size: f.hit.size,
      locCode: f.hit.locCode,
      locationName: f.hit.locationName,
      locationShort: f.hit.locationShort,
      ord: f.hit.ord,
      balanceQty: f.hit.balanceQty,
      demandQty: take,
    });
    split.push({ short: f.hit.locationShort, take });
    need -= take;
  }

  const message = split.length === 1
    ? `Added ${pcs} pcs of ${bc} from ${split[0].short}.`
    : `Added ${pcs} pcs of ${bc}, split: ${split.map((s) => `${s.short} ${s.take}`).join(", ")}.`;
  return { ok: true, message, list: [...list, ...next] };
}

/** Keeps only well-formed lines from what the browser sent back. */
export function sanitizeDemandList(input: unknown): DemandLine[] {
  if (!Array.isArray(input)) return [];
  const out: DemandLine[] = [];
  for (const raw of input.slice(0, 500)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const demandQty = Number(r.demandQty);
    const balanceQty = Number(r.balanceQty);
    if (!Number.isFinite(demandQty) || demandQty < 1 || !Number.isFinite(balanceQty)) continue;
    out.push({
      barcode: String(r.barcode || "").slice(0, 40),
      productName: String(r.productName || "").slice(0, 160),
      size: String(r.size || "").slice(0, 40),
      locCode: String(r.locCode || "").slice(0, 20),
      locationName: String(r.locationName || "").slice(0, 80),
      locationShort: String(r.locationShort || "").slice(0, 40),
      ord: Number(r.ord) || 0,
      balanceQty,
      demandQty: Math.floor(demandQty),
    });
  }
  return out;
}

/** Stock search across all outlets by barcode or product name. Capped; `truncated` says when the cap was hit. */
export async function searchGtechInventory(term: string): Promise<{ rows: InventoryHit[]; truncated: boolean }> {
  const key = term.trim().slice(0, 60);
  return cached(`production:gtech:search:${key}`, TTL.stock, () => querySearchInventory(key));
}

async function querySearchInventory(term: string): Promise<{ rows: InventoryHit[]; truncated: boolean }> {
  const pat = `%${term.trim().slice(0, 60)}%`;
  const LIMIT = 5000;
  const raw = await run(
    `SELECT TOP ${LIMIT + 1} f.loc, f.bc, f.bal, ISNULL(m.descr,'') descr, ISNULL(m.article,'') article, ISNULL(m.size,'') size, ISNULL(m.price,0) price
     FROM ${stockSql()} f
     LEFT JOIN ${masterSql()} m ON m.bc = f.bc
     WHERE f.bc LIKE @pat OR m.descr LIKE @pat OR m.article LIKE @pat`,
    { pat },
  );
  const rows: InventoryHit[] = raw.slice(0, LIMIT).map((r) => {
    const loc = String(r.loc || "");
    return {
      loc,
      ord: outletOrder(loc),
      barcode: String(r.bc || "").trim(),
      name: String(r.descr || r.article || "") || "—",
      size: String(r.size || "") || "—",
      price: Number(r.price) || 0,
      balanceQty: Number(r.bal) || 0,
    };
  });
  rows.sort((a, b) => {
    const stockA = a.balanceQty > 0 ? 0 : 1;
    const stockB = b.balanceQty > 0 ? 0 : 1;
    return stockA - stockB || a.ord - b.ord || a.barcode.localeCompare(b.barcode);
  });
  return { rows, truncated: raw.length > LIMIT };
}
