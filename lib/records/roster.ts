// Retail roster placements in Supabase (app_roster_months): one row per month, with the whole month in `doc`.
// Server-only. Reads and writes throw when Supabase cannot be reached, so a save never overwrites what it could not see.
import { ROSTER_TABLE } from "@/lib/constants";
import type { RosterMonthDoc } from "@/lib/types";
import { dbSelect, dbUpsert } from "@/lib/api/db";

/** Every saved month, keyed by 'YYYY-MM'. The shape the roster and commission readers already use. */
export async function listRosterMonths(): Promise<Record<string, RosterMonthDoc>> {
  const rows = await dbSelect<{ month: string; doc: RosterMonthDoc }>(ROSTER_TABLE, "select=month,doc&limit=1000");
  return Object.fromEntries(rows.map((row) => [row.month, row.doc]));
}

export async function saveRosterMonth(month: string, doc: RosterMonthDoc): Promise<void> {
  await dbUpsert(ROSTER_TABLE, [{ month, doc, updated_at: new Date().toISOString() }], "month");
}

/** Saves several months in one write, for the sync from the old app's roster file. */
export async function saveRosterMonths(months: { month: string; doc: RosterMonthDoc }[]): Promise<void> {
  if (!months.length) return;
  const now = new Date().toISOString();
  await dbUpsert(ROSTER_TABLE, months.map(({ month, doc }) => ({ month, doc, updated_at: now })), "month");
}
