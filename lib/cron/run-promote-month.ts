import { notify } from "@/lib/cron/notify";
import { pakistanNow, planPromotion, type Targets } from "@/lib/cron/promote-month";
import { readAppConfigRow, supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";
import { invalidate } from "@/lib/services/cache";

export type PromoteResult =
  | { action: "none"; reason: string }
  | { action: "activated"; month: string; retail_total: number; ecom: number; closed: string[]; pushed: boolean };

// Reads the `targets` document, activates the month if it is approved, and writes it back only if nobody changed it
// since the read. The old job did the same with a SHA lock on data/targets.json; here the lock is updated_at.
export async function runPromoteMonth(now: Date = new Date()): Promise<PromoteResult> {
  const row = await readAppConfigRow<Targets>("targets");
  if (!row) return { action: "none", reason: "the targets document is not in app_config" };

  const { month, stamp } = pakistanNow(now);
  const plan = planPromotion(row.value, month, stamp);
  if (plan.action === "none") return plan;

  const res = await supabaseRequest(
    `${supabaseBase()}/rest/v1/app_config?key=eq.targets&updated_at=eq.${encodeURIComponent(row.updated_at)}&select=key`,
    () => ({
      method: "PATCH",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ value: plan.next, updated_by: "cron:promote-month", updated_at: new Date().toISOString() }),
    }),
  );
  if (!res.ok) throw new Error(`targets write failed (${res.status})`);
  const changed = (await res.json()) as unknown[];
  if (changed.length === 0) throw new Error("targets changed while activating; the next run will retry");
  invalidate("app-config:targets");

  const pushed = await notify(
    `${month} targets are live`,
    `Retail Rs ${(plan.retail / 1e6).toFixed(2)}M, e-com Rs ${(plan.ecom / 1e6).toFixed(2)}M${plan.closed.length ? `, closed ${plan.closed.join(", ")}` : ""}`,
    { tags: "dart" },
  );
  return { action: "activated", month, retail_total: plan.retail, ecom: plan.ecom, closed: plan.closed, pushed };
}
