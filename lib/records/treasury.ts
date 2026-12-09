// The treasury register in Supabase: one row, id 'treasury', in app_treasury (the document in `doc`).
// Saves are compare-and-set on `version`: an update applies only if nobody saved since the form was opened.
// Server-only. Throws when Supabase cannot be read.
import { TREASURY_ID, TREASURY_TABLE } from "@/lib/constants";
import type { TreasuryDoc } from "@/lib/types";
import { dbSelect, dbUpdate, eq } from "@/lib/api/db";

export async function readTreasury(): Promise<{ doc: TreasuryDoc; version: number; updated_at: string; updated_by: string | null } | null> {
  const rows = await dbSelect<{ doc: TreasuryDoc; version: number; updated_at: string; updated_by: string | null }>(
    TREASURY_TABLE,
    `select=doc,version,updated_at,updated_by&id=${eq(TREASURY_ID)}&limit=1`,
  );
  return rows[0] ?? null;
}

/** True when the row was saved. False when the version is no longer the one the form read (someone else saved first). */
export async function saveTreasury(doc: TreasuryDoc, version: number, by: string): Promise<boolean> {
  const rows = await dbUpdate<{ id: string }>(TREASURY_TABLE, `id=${eq(TREASURY_ID)}&version=eq.${Number(version)}`, { doc, updated_by: by });
  return rows.length === 1;
}
