import { dbSelect, dbUpsert, eq } from "@/lib/api/db";

export type StaffTarget = { code: string; name: string; target: number };

/** Throws when the database cannot be read. It does not return an empty answer. */
export async function shopTarget(month: string, code: string) {
  const rows = await dbSelect<{ target: number }>("app_outlet_targets", `select=target&month=${eq(month)}&shop_code=${eq(code)}`);
  const local = rows[0];
  if (local && Number(local.target) > 0) {
    return { target: Number(local.target), source: "typed on this page", staff: [] as StaffTarget[] };
  }
  return { target: null as number | null, source: "no target typed for this month", staff: [] as StaffTarget[] };
}

export async function saveShopTarget(month: string, code: string, target: number, email: string): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad-month");
  if (!Number.isFinite(target) || target <= 0) throw new Error("bad-target");
  await dbUpsert(
    "app_outlet_targets",
    [
      {
        month,
        shop_code: code,
        target,
        set_at: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
        set_by: email,
      },
    ],
    "month,shop_code",
  );
}
