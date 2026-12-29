import type { StaffTarget } from "@/lib/types";
import { dbSelect, eq } from "@/lib/api/db";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readTargetsConfig } from "@/lib/live/targets-config";

/**
 * A shop's target for a month. The targets document is the one store (the CEO's approval, the month targets screen and
 * My Outlet all write it), and only an approved month counts. The old per-shop table is read only for a finished month
 * that the document leaves at zero: nothing writes it any more, and nobody approved what is in it. Throws when the database cannot be read. It does not return an empty answer.
 */
export async function shopTarget(month: string, code: string) {
  const doc = (await readTargetsConfig()) as { months?: Record<string, { retail?: { stores?: { code?: string; target?: number }[] } } | undefined> } | null;
  const set = Number((doc?.months?.[month]?.retail?.stores || []).find((s) => String(s.code || "") === code)?.target) || 0;
  if (set > 0) return { target: set, source: "the month targets", staff: [] as StaffTarget[] };
  if (month >= pakistanNow(new Date()).month) {
    const source = doc?.months?.[month] ? "no target approved for this shop" : "target pending: Ata has not approved this month's targets yet";
    return { target: null as number | null, source, staff: [] as StaffTarget[] };
  }
  const rows = await dbSelect<{ target: number }>("app_outlet_targets", `select=target&month=${eq(month)}&shop_code=${eq(code)}`);
  const local = rows[0];
  if (local && Number(local.target) > 0) {
    return { target: Number(local.target), source: "an older number typed on this page", staff: [] as StaffTarget[] };
  }
  return { target: null as number | null, source: "no target typed for this month", staff: [] as StaffTarget[] };
}
