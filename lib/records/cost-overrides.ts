// Barcode costs in Supabase: app_cost_overrides (id = sku = barcode, the document in `doc`, `version` for saves).
// Server-only. Throws when Supabase cannot be read or written.
import { COST_OVERRIDES_TABLE, MAX_RESULTS } from "@/lib/constants";
import type { CostDoc, StoredCost } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

/** Barcodes that start with `prefix` (digits only), up to MAX_RESULTS. `capped` means there may be more: refine the search. */
export async function searchCosts(prefix: string): Promise<{ rows: StoredCost[]; capped: boolean }> {
  const rows = await dbSelect<StoredCost>(COST_OVERRIDES_TABLE, `select=id,doc,version&id=like.${encodeURIComponent(prefix)}*&order=id.asc&limit=${MAX_RESULTS}`);
  return { rows, capped: rows.length >= MAX_RESULTS };
}

/** The stored rows for a list of barcodes, keyed by barcode. */
export async function costsFor(barcodes: string[]): Promise<Map<string, StoredCost>> {
  const out = new Map<string, StoredCost>();
  if (barcodes.length === 0) return out;
  const list = barcodes.map((b) => encodeURIComponent(b)).join(",");
  const rows = await dbSelect<StoredCost>(COST_OVERRIDES_TABLE, `select=id,doc,version&id=in.(${list})&limit=${barcodes.length}`);
  for (const r of rows) out.set(r.id, r);
  return out;
}

/** True when the row was saved. False when its version moved on (someone else saved it first). */
export async function updateCost(barcode: string, doc: CostDoc, version: number, by: string): Promise<boolean> {
  const rows = await dbUpdate<{ id: string }>(COST_OVERRIDES_TABLE, `id=${eq(barcode)}&version=eq.${Number(version)}`, { doc, updated_by: by });
  return rows.length === 1;
}

/** Adds a new barcode. Throws if it already exists (the primary key refuses the second copy). */
export async function insertCost(doc: CostDoc, by: string): Promise<void> {
  await dbInsert(COST_OVERRIDES_TABLE, [{ id: doc.barcode, sku: doc.barcode, doc, updated_by: by }]);
}
