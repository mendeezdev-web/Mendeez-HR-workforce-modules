// Retail roster placements in Supabase (app_roster_months): one row per month, with the whole month in `doc`.
// Server-only. Reads and writes throw when Supabase cannot be reached, so a save never overwrites what it could not see.
import { dbSelect, dbUpsert } from "@/lib/api/db";

export const ROSTER_TABLE = "app_roster_months";

export type RosterMonthDoc = { at: string; shops: Record<string, { manager: string | null; staff: string[] }> };

/** Every saved month, keyed by 'YYYY-MM'. The shape the roster and commission readers already use. */
export async function listRosterMonths(): Promise<Record<string, RosterMonthDoc>> {
  const rows = await dbSelect<{ month: string; doc: RosterMonthDoc }>(ROSTER_TABLE, "select=month,doc&limit=1000");
  return Object.fromEntries(rows.map((row) => [row.month, row.doc]));
}

export async function saveRosterMonth(month: string, doc: RosterMonthDoc): Promise<void> {
  await dbUpsert(ROSTER_TABLE, [{ month, doc, updated_at: new Date().toISOString() }], "month");
}
