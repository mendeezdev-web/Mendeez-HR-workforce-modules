// Stock requests: a shop asks the warehouse for designs in particular colours and sizes. Pure functions. The stock list
// itself comes from the GTech lookup feed (lib/live/stock-lookup-feed.ts); the server looks every design up again when
// the request is saved, so nothing the browser sends is trusted for names or barcodes.
import { MAX_BARCODE_DESIGNS, MAX_BARCODE_LINES, MAX_STOCK_DESIGNS, MAX_STOCK_QTY, SEARCH_LIMIT } from "@/lib/constants";
import type { BarcodeLeft, BarcodeLine, BarcodeMatch, DemandDoc, StockRaise, StockSelection, StockVariant } from "@/lib/types";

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


/**
 * Reads a barcode list: a CSV file (Barcode, Quantity; a heading row is optional) or scanned / pasted lines, one
 * barcode a line with an optional quantity after a comma, tab, semicolon or space. No quantity means 1, and the same
 * barcode on several lines adds up, so scanning a piece three times asks for three. Runs in the browser and again on
 * the server.
 */
export function readBarcodeList(text: string): { ok: true; lines: BarcodeLine[] } | { ok: false; problems: string[] } {
  const total = new Map<string, number>();
  const problems: string[] = [];
  const rows = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/);
  let seenRow = false;
  rows.forEach((raw, i) => {
    const cells = raw.split(/[,;\t]|\s+/).map((c) => c.replace(/^["'=]+|["']+$/g, "").trim()).filter(Boolean);
    if (!cells.length) return;
    const [bc, qtyText] = cells;
    // a heading row (Barcode, Quantity): only as the first row with anything on it
    if (!seenRow && !/\d/.test(bc)) { seenRow = true; return; }
    seenRow = true;
    const at = `Line ${i + 1}`;
    if (/^\d+(\.\d+)?e\+?\d+$/i.test(bc)) { problems.push(`${at}: "${bc}" is a barcode Excel has shortened. Format the column as Text (or Number with 0 decimals) and save again.`); return; }
    if (!/^[A-Za-z0-9-]{4,30}$/.test(bc)) { problems.push(`${at}: "${bc.slice(0, 40)}" is not a barcode.`); return; }
    const qty = qtyText === undefined ? 1 : /^\d{1,4}$/.test(qtyText) ? Number(qtyText) : NaN;
    if (!Number.isInteger(qty) || qty < 0) { problems.push(`${at}: the quantity "${String(qtyText).slice(0, 20)}" is not a whole number.`); return; }
    if (qty === 0) return;
    total.set(bc, (total.get(bc) || 0) + qty);
  });
  for (const [bc, qty] of total) if (qty > MAX_STOCK_QTY) problems.push(`Barcode ${bc}: ${qty} pieces asked; the most for one size is ${MAX_STOCK_QTY}.`);
  if (!total.size && !problems.length) problems.push("No barcodes were found.");
  if (total.size > MAX_BARCODE_LINES) problems.push(`The list has ${total.size} barcodes; the most is ${MAX_BARCODE_LINES}.`);
  if (problems.length) return { ok: false, problems: problems.slice(0, 20).concat(problems.length > 20 ? [`and ${problems.length - 20} more`] : []) };
  return { ok: true, lines: [...total].map(([bc, qty]) => ({ bc, qty })) };
}

/** The server's check of the lines the browser sent: same limits, nothing else kept. */
export function checkBarcodeLines(input: unknown): BarcodeLine[] | null {
  if (!Array.isArray(input) || !input.length || input.length > MAX_BARCODE_LINES) return null;
  const seen = new Set<string>();
  const out: BarcodeLine[] = [];
  for (const raw of input) {
    const bc = String((raw as BarcodeLine)?.bc ?? "");
    const qty = Number((raw as BarcodeLine)?.qty);
    if (!/^[A-Za-z0-9-]{4,30}$/.test(bc) || seen.has(bc) || !Number.isInteger(qty) || qty < 1 || qty > MAX_STOCK_QTY) return null;
    seen.add(bc);
    out.push({ bc, qty });
  }
  return out;
}

/** How many pieces of one size of a colour the central warehouse holds now. */
export function warehouseHolds(variant: StockVariant, size: string, central: string): number {
  return Math.max(0, variant.loc[central]?.sz?.[size] ?? 0);
}

/**
 * Finds each barcode in the stock list and checks it against what the central warehouse holds. A barcode the warehouse
 * has none of (or that is not in the stock list) goes to `left` and is not sent; one asked for in a larger quantity than
 * the warehouse holds is cut down to that quantity. The picks are what stockDemandDoc takes, so a barcode request is
 * stored exactly like one picked by hand.
 */
export function barcodePicks(variants: StockVariant[], lines: BarcodeLine[], central: string) {
  const where = new Map<string, { variant: StockVariant; size: string }>();
  for (const variant of variants) for (const [size, bc] of Object.entries(variant.sizes)) if (bc && !where.has(bc)) where.set(bc, { variant, size });
  const byKey = new Map<string, { variant: StockVariant; lines: { size: string; qty: number }[] }>();
  const rows: BarcodeMatch[] = [];
  const left: BarcodeLeft[] = [];
  for (const line of lines) {
    const hit = where.get(line.bc);
    if (!hit) { left.push({ bc: line.bc, asked: line.qty, name: "", why: "unknown" }); continue; }
    const name = `${hit.variant.nm || hit.variant.d}${hit.variant.col ? ` · ${hit.variant.col}` : ""} · ${hit.size}`;
    const avail = warehouseHolds(hit.variant, hit.size, central);
    if (avail <= 0) { left.push({ bc: line.bc, asked: line.qty, name, why: "none" }); continue; }
    const qty = Math.min(line.qty, avail);
    if (!byKey.has(hit.variant.key)) byKey.set(hit.variant.key, { variant: hit.variant, lines: [] });
    byKey.get(hit.variant.key)!.lines.push({ size: hit.size, qty });
    rows.push({ bc: line.bc, qty, asked: line.qty, avail, design: hit.variant.d, name: hit.variant.nm || hit.variant.d, colour: hit.variant.col, size: hit.size });
  }
  return { picks: [...byKey.values()], rows, left, tooMany: byKey.size > MAX_BARCODE_DESIGNS };
}

/**
 * The pick-by-hand form checked the same way: each size cut down to what the central warehouse holds, sizes it has none
 * of dropped. `cut` says whether anything was changed.
 */
export function capToWarehouse(picks: { variant: StockVariant; lines: { size: string; qty: number }[] }[], central: string) {
  let cut = false;
  const out = [];
  for (const pick of picks) {
    const lines = [];
    for (const line of pick.lines) {
      const qty = Math.min(line.qty, warehouseHolds(pick.variant, line.size, central));
      if (qty !== line.qty) cut = true;
      if (qty > 0) lines.push({ size: line.size, qty });
    }
    if (lines.length) out.push({ variant: pick.variant, lines });
  }
  return { picks: out, cut };
}
