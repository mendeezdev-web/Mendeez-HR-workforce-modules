// GiftKarte settlements in Supabase: one row per month of redemptions in app_giftkarte_settlements
// (id = period = 'YYYY-MM', the entry in `doc`). Writes are compare-and-set on `version`: a new month is inserted only
// if no row exists, and an existing month is updated only at the version the form was opened with.
// Server-only. Throws when Supabase cannot be read.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { mergeSettlement, type GiftkarteSettlement } from "@/lib/finance/giftkarte";

const TABLE = "app_giftkarte_settlements";

export type GiftkarteRecord = { id: string; doc: GiftkarteSettlement; version: number; updated_at: string; updated_by: string | null };

export async function listGiftkarteSettlements(): Promise<GiftkarteRecord[]> {
  return dbSelect<GiftkarteRecord>(TABLE, "select=id,doc,version,updated_at,updated_by&order=id.desc");
}

/**
 * Saves one month. `seen` is the version the form showed (0 when the month had no entry).
 * Blank fields keep the stored values (lib/finance/giftkarte.ts mergeSettlement).
 * Returns false when someone saved first.
 */
export async function saveGiftkarteSettlement(entry: GiftkarteSettlement, seen: number, by: string): Promise<boolean> {
  if (seen === 0) {
    const existing = await dbSelect<{ id: string }>(TABLE, `select=id&id=${eq(entry.month)}&limit=1`);
    if (existing.length) return false;
    const rows = await dbInsert<{ id: string }>(TABLE, [{ id: entry.month, period: entry.month, doc: entry, updated_by: by }]);
    return rows.length === 1;
  }
  const stored = await dbSelect<{ doc: GiftkarteSettlement }>(TABLE, `select=doc&id=${eq(entry.month)}&version=eq.${Number(seen)}&limit=1`);
  if (stored.length !== 1) return false;
  const doc = mergeSettlement(stored[0].doc, entry);
  const rows = await dbUpdate<{ id: string }>(TABLE, `id=${eq(entry.month)}&version=eq.${Number(seen)}`, { doc, updated_by: by });
  return rows.length === 1;
}
