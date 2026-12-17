// Closed pay months in Supabase (app_commission_history, scripts/sql/commission-history.sql): one row per month, the
// final statement, written once. Server-only.
import type { ClosedMonth, ClosedMonthHead, CommissionTerritory } from "@/lib/types";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";

const TABLE = "app_commission_history";

/** The closed months, newest first, without the statements. Null when the table cannot be read (not created yet). */
export async function listClosedMonths(): Promise<ClosedMonthHead[] | null> {
  try {
    return await dbSelect<ClosedMonthHead>(TABLE, "select=month,closed_at,closed_by,rates_from,summary&order=month.desc&limit=240");
  } catch (e) {
    console.warn("[commission-history] not read:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** One closed month with its statement, or null when it is not closed. Throws when the table cannot be read. */
export async function getClosedMonth(month: string): Promise<ClosedMonth | null> {
  const rows = await dbSelect<ClosedMonth>(TABLE, `select=*&month=${eq(month)}&limit=1`);
  return rows[0] || null;
}

/** Stores a month's final statement. The month is the primary key, so a second close of the same month throws. */
export async function insertClosedMonth(row: Omit<ClosedMonth, "closed_at">): Promise<void> {
  await dbInsert(TABLE, [row]);
}

/** The regional results of each closed month, newest first, without the rest of the statement. Null when unreadable. */
export async function listClosedRegions(limit = 12): Promise<{ month: string; closed_at: string; regions: Record<string, CommissionTerritory> | null }[] | null> {
  try {
    return await dbSelect(TABLE, `select=month,closed_at,regions:feed->regions&order=month.desc&limit=${Math.max(1, Math.min(60, Math.round(limit)))}`);
  } catch (e) {
    console.warn("[commission-history] regions not read:", e instanceof Error ? e.message : e);
    return null;
  }
}
