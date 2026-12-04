// The cost overrides form: the unit cost (and retail price where known) for each barcode. Stored in app_cost_overrides
// (id = sku = barcode, doc = { barcode, cost, retail }). Plain data and pure functions.
//
// Rules: a barcode is 1 to 20 digits. Cost is required and is never estimated: a blank cost is refused. Retail may be
// blank (the old file has no retail price for one barcode). Both are whole rupees, zero or more.

export type CostDoc = { barcode: string; cost: number | null; retail: number | null };

export const MAX_RESULTS = 50;
export const MAX_SEARCH_LENGTH = 20;

export function normaliseBarcode(text: string): string | null {
  const t = text.trim();
  return /^\d{1,20}$/.test(t) ? t : null;
}

/** Whole rupees, zero or more. Blank is null. Returns "invalid" for anything else. */
export function parseRupees(text: string): number | null | "invalid" {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d{1,12}$/.test(t)) return "invalid";
  return Number(t);
}

export type RowResult = { ok: true; value: CostDoc } | { ok: false; error: string };

/** Reads one row from the form. `cost` is required; `retail` may be blank. */
export function readCostRow(input: { barcode: string; cost: string; retail: string }): RowResult {
  const barcode = normaliseBarcode(input.barcode);
  if (!barcode) return { ok: false, error: "barcode" };
  const cost = parseRupees(input.cost);
  if (cost === "invalid" || cost === null) return { ok: false, error: `cost:${barcode}` };
  const retail = parseRupees(input.retail);
  if (retail === "invalid") return { ok: false, error: `retail:${barcode}` };
  return { ok: true, value: { barcode, cost, retail } };
}

/** The rows that differ from what is stored. Rows that did not change are skipped and never written. */
export function changedRows(
  posted: { barcode: string; version: number; cost: string; retail: string }[],
  stored: Map<string, { doc: CostDoc; version: number }>,
): { changes: { barcode: string; version: number; value: CostDoc }[]; error?: string } {
  const changes: { barcode: string; version: number; value: CostDoc }[] = [];
  for (const p of posted) {
    const row = readCostRow(p);
    if (!row.ok) return { changes: [], error: row.error };
    const now = stored.get(row.value.barcode);
    if (!now) return { changes: [], error: `missing:${row.value.barcode}` };
    const same = now.doc.cost === row.value.cost && now.doc.retail === row.value.retail;
    if (!same) changes.push({ barcode: row.value.barcode, version: p.version, value: row.value });
  }
  return { changes };
}

export const COST_ERROR_TEXT: Record<string, string> = {
  barcode: "A barcode is 1 to 20 digits, with no spaces or letters.",
  changed: "This barcode was changed by someone else after you opened the list. Nothing was saved for it. Search again and check the new values.",
  exists: "That barcode already has a cost. Edit it in the list instead.",
  save: "The save failed. Nothing was changed for the rows that did not save. Check that Supabase is reachable and try again.",
  nothing: "No row was changed.",
  saved: "Saved.",
};

export function costErrorText(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("cost:")) return `Barcode ${code.slice(5)}: the cost is required and must be whole rupees, zero or more. Nothing was saved for it.`;
  if (code.startsWith("retail:")) return `Barcode ${code.slice(7)}: the retail price must be whole rupees, or blank. Nothing was saved for it.`;
  if (code.startsWith("missing:")) return `Barcode ${code.slice(8)} is not in the list any more. Nothing was saved for it.`;
  return COST_ERROR_TEXT[code] ?? "";
}
