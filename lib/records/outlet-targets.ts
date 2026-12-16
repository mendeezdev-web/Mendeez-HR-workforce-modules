import type { StaffTarget } from "@/lib/types";
import { dbSelect, eq } from "@/lib/api/db";
import { readAppConfig } from "@/lib/live/app-config";

/**
 * A shop's target for a month. The targets document is the one store (the CEO's approval, the month targets screen and
 * My Outlet all write it). The old per-shop table is read only for a shop the document leaves at zero: nothing writes
 * it any more. Throws when the database cannot be read. It does not return an empty answer.
 */
export async function shopTarget(month: string, code: string) {
  const doc = await readAppConfig<{ months?: Record<string, { retail?: { stores?: { code?: string; target?: number }[] } } | undefined> }>("targets");
  const set = Number((doc?.months?.[month]?.retail?.stores || []).find((s) => String(s.code || "") === code)?.target) || 0;
  if (set > 0) return { target: set, source: "the month targets", staff: [] as StaffTarget[] };
  const rows = await dbSelect<{ target: number }>("app_outlet_targets", `select=target&month=${eq(month)}&shop_code=${eq(code)}`);
  const local = rows[0];
  if (local && Number(local.target) > 0) {
    return { target: Number(local.target), source: "an older number typed on this page", staff: [] as StaffTarget[] };
  }
  return { target: null as number | null, source: "no target typed for this month", staff: [] as StaffTarget[] };
}
