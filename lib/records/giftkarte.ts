// GiftKarte settlements in Supabase: one row per month of redemptions in app_giftkarte_settlements
// (id = period = 'YYYY-MM', the entry in `doc`). Writes are compare-and-set on `version`: a new month is inserted only
// if no row exists, and an existing month is updated only at the version the form was opened with.
// Server-only. Throws when Supabase cannot be read.
import { GIFTKARTE_TABLE } from "@/lib/constants";
import type { GiftkarteRecord, GiftkarteSettlement } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { mergeSettlement } from "@/lib/finance/giftkarte";

export async function listGiftkarteSettlements(): Promise<GiftkarteRecord[]> {
  return dbSelect<GiftkarteRecord>(GIFTKARTE_TABLE, "select=id,doc,version,updated_at,updated_by&order=id.desc");
}

/**
 * Saves one month. `seen` is the version the form showed (0 when the month had no entry).
 * Blank fields keep the stored values (lib/finance/giftkarte.ts mergeSettlement).
 * Returns false when someone saved first.
 */
export async function saveGiftkarteSettlement(entry: GiftkarteSettlement, seen: number, by: string): Promise<boolean> {
  if (seen === 0) {
    const existing = await dbSelect<{ id: string }>(GIFTKARTE_TABLE, `select=id&id=${eq(entry.month)}&limit=1`);
    if (existing.length) return false;
    const rows = await dbInsert<{ id: string }>(GIFTKARTE_TABLE, [{ id: entry.month, period: entry.month, doc: entry, updated_by: by }]);
    return rows.length === 1;
  }
  const stored = await dbSelect<{ doc: GiftkarteSettlement }>(GIFTKARTE_TABLE, `select=doc&id=${eq(entry.month)}&version=eq.${Number(seen)}&limit=1`);
  if (stored.length !== 1) return false;
  const doc = mergeSettlement(stored[0].doc, entry);
  const rows = await dbUpdate<{ id: string }>(GIFTKARTE_TABLE, `id=${eq(entry.month)}&version=eq.${Number(seen)}`, { doc, updated_by: by });
  return rows.length === 1;
}
