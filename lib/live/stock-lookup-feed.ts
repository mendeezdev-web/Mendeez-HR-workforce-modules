import { getPool, gtechBatch } from "@/lib/api/gtech";

/**
 * Cross-location stock lookup for store managers - the port of
 * finance-dashboard/tools/refresh_stock_lookup.ps1, which wrote data/stock_lookup.json.
 *
 * THE HARD RULE (Ata, 2026-08-08): quantities only. No price, no PrimeCost, no computed value, no
 * sales history, so this emits the on-hand columns and nothing else.
 *
 * Locations are an explicit allow list (a deny list has to be right every time a new consignment
 * partner appears in GTech): the 9 retail floors + Factory + E-commerce, minus the non-sellable
 * holdings. Items follow the same exclusion as the outlet inventory so the two never disagree.
 */

const FRESH_MS = 5 * 60_000;

const EXCLUDE_NAMES = ["DEFECT STOCK", "SAMPLING", "PHOTOSHOOT", "EXHIBITION", "TWH INVENTORY"];
const EXCLUDE_PATS = ["SPAR", "HYDERI", "KIOSK", "PANDA", "BAGALLERY", "CLICKY", "GIFTKARTE", "BUYZILLA", "SUPER MARKET", "SUPERMARKET"];
const EX_SELL =
  " AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Fixture','Fixtures','Mannequin','Mannequins')";

export type LookupSlot = { q: number; sz: Record<string, number>; col?: Record<string, number> };
export type LookupDesign = { d: string; nm: string; cat: string; bcs: string[]; loc: Record<string, LookupSlot> };
export type LookupVariant = { key: string; d: string; col: string; nm: string; cat: string; bcs: string[]; sizes: Record<string, string>; loc: Record<string, { q: number; sz: Record<string, number> }> };
export type StockLookup = {
  refreshed_at: string;
  source: string;
  note: string;
  locations: Record<string, string>;
  designs: LookupDesign[];
  variants: LookupVariant[];
};

type Raw = Record<string, unknown>;

let cache: { at: number; feed: StockLookup } | null = null;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function build(): Promise<StockLookup> {
  await getPool();
  const [locRows, stockRows] = await gtechBatch(
    `SELECT DISTINCT LocationCode code, ISNULL(BranchName,'') name FROM LocationBI WHERE ISNULL(LocationCode,'')<>'';

SELECT f.Location loc, m.DesignNo design,
  MAX(LTRIM(RTRIM(m.DesignDesc))) nm, MAX(LTRIM(RTRIM(m.CategoryName))) cat,
  MAX(LTRIM(RTRIM(ISNULL(m.Sizes,'')))) sz, MAX(LTRIM(RTRIM(ISNULL(m.ColorName,'')))) col,
  MAX(f.Barcode) bc,
  CAST(SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) AS int) oh
FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
WHERE ISNULL(m.DesignNo,'')<>''${EX_SELL}
GROUP BY f.Location, m.DesignNo, m.Barcode
HAVING SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) > 0`,
    300_000,
  );

  /* ---- the allow list, built from the location master ---- */
  const locations: Record<string, string> = {};
  for (const raw of (locRows || []) as Raw[]) {
    const code = text(raw.code, 40);
    const name = text(raw.name, 80);
    if (!code || !name) continue; // unnamed: cannot vouch for it
    const up = name.toUpperCase();
    if (EXCLUDE_NAMES.includes(up)) continue;
    if (EXCLUDE_PATS.some((pat) => up.includes(pat))) continue;
    locations[code] = name;
  }
  const allowed = new Set(Object.keys(locations));

  const designs = new Map<string, LookupDesign>();
  const variants = new Map<string, LookupVariant>();
  for (const raw of (stockRows || []) as Raw[]) {
    const loc = text(raw.loc, 40);
    const design = text(raw.design, 60);
    if (!allowed.has(loc) || !design) continue;
    const oh = num(raw.oh);
    const barcode = text(raw.bc, 40);
    const size = text(raw.sz, 20);
    const colour = text(raw.col, 40);
    const nm = text(raw.nm, 160);
    const cat = text(raw.cat, 60);

    let entry = designs.get(design);
    if (!entry) {
      entry = { d: design, nm, cat, bcs: [], loc: {} };
      designs.set(design, entry);
    }
    if (barcode && !entry.bcs.includes(barcode)) entry.bcs.push(barcode);
    const slot = (entry.loc[loc] ||= { q: 0, sz: {}, col: {} });
    slot.q += oh;
    if (size) slot.sz[size] = (slot.sz[size] || 0) + oh;
    if (colour) slot.col![colour] = (slot.col![colour] || 0) + oh;

    const vkey = `${design}|${colour}`;
    let variant = variants.get(vkey);
    if (!variant) {
      variant = { key: vkey, d: design, col: colour, nm, cat, bcs: [], sizes: {}, loc: {} };
      variants.set(vkey, variant);
    }
    if (barcode && !variant.bcs.includes(barcode)) variant.bcs.push(barcode);
    const sizeKey = size.toUpperCase(); // GTech writes "Xl", "xl", "XL"
    if (sizeKey && !variant.sizes[sizeKey]) variant.sizes[sizeKey] = barcode;
    const vloc = (variant.loc[loc] ||= { q: 0, sz: {} });
    vloc.q += oh;
    if (sizeKey) vloc.sz[sizeKey] = (vloc.sz[sizeKey] || 0) + oh;
  }

  for (const entry of designs.values()) {
    for (const slot of Object.values(entry.loc)) if (slot.col && !Object.keys(slot.col).length) delete slot.col;
  }

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    refreshed_at: iso.toISOString().slice(0, 16).replace("T", " "),
    source: "Mandees2021 - FinishGoodsStockBalance + MasterData. QUANTITIES ONLY - no price, no cost, no value.",
    note: "Stock moves during the day. Confirm with the holding location before promising a transfer.",
    locations,
    designs: [...designs.values()].sort((a, b) => a.d.localeCompare(b.d)),
    variants: [...variants.values()].sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export async function getStockLookup(): Promise<StockLookup> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
