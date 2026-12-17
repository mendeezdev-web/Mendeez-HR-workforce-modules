// Cash entries voided this month, per shop, for the finance control card. A void is its own record (type "void", the
// time it was made in `at`, the voided entry's day in `details.of_date`, its amount in `details.of_amount`), so the
// count is of void records made since the month began. "late" = the voided entry was dated before the month began.
import type { CashDoc } from "@/lib/types";

export type VoidRow = { name: string; count: number; amount: number; late: number };

export function monthVoids(stores: Record<string, { entries: CashDoc[] }>, monthFrom: string, shops: { code: string; name: string }[]): VoidRow[] {
  return shops.map((shop) => {
    const made = (stores[shop.code]?.entries || []).filter((e) => e.type === "void" && String(e.at || "").slice(0, 10) >= monthFrom);
    return {
      name: shop.name,
      count: made.length,
      amount: made.reduce((s, e) => s + (Number((e.details as Record<string, unknown> | undefined)?.of_amount) || 0), 0),
      late: made.filter((e) => String((e.details as Record<string, unknown> | undefined)?.of_date || "") < monthFrom).length,
    };
  });
}
