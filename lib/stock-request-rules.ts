// Stock requests: a shop asks the warehouse for designs in particular colours and sizes. Pure functions. The stock list
// itself comes from the GTech lookup feed (lib/live/stock-lookup-feed.ts); the server looks every design up again when
// the request is saved, so nothing the browser sends is trusted for names or barcodes.
import type { DemandDoc } from "@/lib/demand-rules";

/** The part of a lookup variant this module reads. */
export type StockVariant = {
  key: string;
  d: string;
  col: string;
  nm: string;
  cat: string;
  bcs: string[];
  sizes: Record<string, string>;
  loc: Record<string, { q: number; sz: Record<string, number> }>;
};

export const MAX_STOCK_DESIGNS = 20;
export const MAX_STOCK_QTY = 999;
export const SEARCH_LIMIT = 40;

/**
 * Finds colour variants by design code, name, colour, category, or the start of a barcode. Variants with no size
 * cannot be requested (there is nothing to pick), so they are left out.
 */
export function searchVariants(variants: StockVariant[], query: string, limit = SEARCH_LIMIT): { rows: StockVariant[]; total: number } {
  const q = query.trim().toLowerCase();
  if (!q) return { rows: [], total: 0 };
  const hits = variants.filter((v) => {
    if (Object.keys(v.sizes).length === 0) return false;
    if (/^\d+$/.test(q)) return v.bcs.some((b) => b.startsWith(q));
    return `${v.d} ${v.nm} ${v.col} ${v.cat}`.toLowerCase().includes(q);
  });
  return { rows: hits.slice(0, limit), total: hits.length };
}

export type StockSelection = { key: string; lines: { size: string; qty: number }[] };

/**
 * Reads the quantity fields of the stock form. Each design is sent as key:<index> (its variant key) and each size as
 * q:<index>:<SIZE> (a whole number from 0 to MAX_STOCK_QTY). Designs with nothing entered are dropped.
 */
export function readStockSelections(entries: [string, string][]): { ok: true; value: StockSelection[] } | { ok: false; error: string } {
  const keys = new Map<number, string>();
  const qtys = new Map<number, Map<string, string>>();
  for (const [name, raw] of entries) {
    const k = /^key:(\d{1,3})$/.exec(name);
    if (k) {
      keys.set(Number(k[1]), raw.trim());
      continue;
    }
    const q = /^q:(\d{1,3}):([\s\S]{1,20})$/.exec(name);
    if (q) {
      const idx = Number(q[1]);
      if (!qtys.has(idx)) qtys.set(idx, new Map());
      qtys.get(idx)!.set(q[2], raw.trim());
    }
  }
  const out: StockSelection[] = [];
  for (const [idx, key] of [...keys.entries()].sort((a, b) => a[0] - b[0])) {
    const lines: { size: string; qty: number }[] = [];
    const sized = [...(qtys.get(idx) ?? new Map<string, string>()).entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [size, text] of sized) {
      if (text === "") continue;
      if (!/^\d{1,3}$/.test(text) || Number(text) > MAX_STOCK_QTY) return { ok: false, error: "stock-qty" };
      if (Number(text) === 0) continue;
      lines.push({ size, qty: Number(text) });
    }
    if (lines.length === 0) continue;
    out.push({ key, lines });
  }
  if (out.length === 0) return { ok: false, error: "stock-none" };
  if (out.length > MAX_STOCK_DESIGNS) return { ok: false, error: "stock-max" };
  return { ok: true, value: out };
}

export type StockRaise = { shop: { code: string; name: string }; by: { email: string; name: string }; at: string; note: string; priority: string };

/**
 * The request document for chosen variants. Each size line carries its barcode, as the existing stock requests do.
 * A size that is not on the variant is refused.
 */
export function stockDemandDoc(
  picks: { variant: StockVariant; lines: { size: string; qty: number }[] }[],
  raise: StockRaise,
): { ok: true; value: DemandDoc } | { ok: false; error: string } {
  const items = [];
  let total = 0;
  for (const { variant, lines } of picks) {
    const outLines = [];
    for (const line of lines) {
      const barcode = variant.sizes[line.size];
      if (barcode === undefined) return { ok: false, error: "stock-size" };
      outLines.push({ bc: barcode, qty: line.qty, size: line.size });
      total += line.qty;
    }
    items.push({
      cat: variant.cat,
      key: variant.key,
      qty: lines.reduce((n, l) => n + l.qty, 0),
      name: variant.nm || variant.d,
      lines: outLines,
      colour: variant.col,
      design: variant.d,
      barcode: variant.bcs[0] ?? "",
      barcodes: variant.bcs,
    });
  }
  if (total <= 0) return { ok: false, error: "stock-none" };
  const first = items[0];
  const doc: DemandDoc = {
    id: 0,
    kind: "stock",
    store_code: raise.shop.code,
    store_name: raise.shop.name,
    qty: total,
    priority: raise.priority || "normal",
    note: raise.note,
    status: "requested",
    raised_by: raise.by.email,
    raised_name: raise.by.name,
    created_at: raise.at,
    updated_at: raise.at,
    history: [{ at: raise.at, by: raise.by.email, action: "raised", status: "requested" }],
    items,
    lines: first.lines,
    barcode: first.barcode,
    cat: first.cat,
    colour: first.colour,
    design: first.design,
    name: first.name,
  } as DemandDoc;
  return { ok: true, value: doc };
}

export const STOCK_ERROR_TEXT: Record<string, string> = {
  "stock-none": "Add a quantity to at least one size.",
  "stock-qty": "Each quantity must be a whole number from 0 to 999.",
  "stock-max": `A stock request can hold at most ${MAX_STOCK_DESIGNS} designs. Split it into two requests.`,
  "stock-size": "A size on that design is no longer in the stock list. Search again.",
  "stock-design": "That design is no longer in the stock list. Search again.",
  "stock-feed": "The stock list could not be read just now, so nothing was sent. Try again in a few minutes.",
};
