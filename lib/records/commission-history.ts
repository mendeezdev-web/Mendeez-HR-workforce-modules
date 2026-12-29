// Closed pay months in Supabase (app_commission_history, scripts/sql/commission-history.sql): one row per month, the
// final statement. Closing the newest month again replaces it and keeps the old one in app_commission_recloses. Server-only.
import type { ClosedMonth, ClosedMonthHead, CommissionTerritory, ReclosedMonth } from "@/lib/types";
import { dbInsert, dbRpc, dbSelect, eq } from "@/lib/api/db";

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

/** Replaces a closed month's statement and keeps the old one. False when someone else closed it again since `was`. */
export async function replaceClosedMonth(row: Omit<ClosedMonth, "closed_at">, was: string, reason: string): Promise<boolean> {
  return dbRpc<boolean>("app_commission_reclose", { p_month: row.month, p_was: was, p_by: row.closed_by, p_reason: reason, p_rates_from: row.rates_from, p_summary: row.summary, p_feed: row.feed, p_ledger: row.ledger });
}

/** Every time this month was closed again, newest first, with the totals before. Empty when the log cannot be read. */
export async function listRecloses(month: string): Promise<ReclosedMonth[]> {
  try {
    return await dbSelect<ReclosedMonth>("app_commission_recloses", `select=replaced_at,replaced_by,reason,closed_at,closed_by,summary&month=${eq(month)}&order=replaced_at.desc&limit=20`);
  } catch (e) {
    console.warn("[commission-history] second closes not read:", e instanceof Error ? e.message : e);
    return [];
  }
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
