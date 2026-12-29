// The one way a typed target reaches the targets document. The month targets screen and My Outlet's "Save target" both
// come through here, so a target is written in one place, with one set of checks and one record of who set it.

import { isDeepStrictEqual } from "node:util";
import type { DecisionsDoc, TargetsDoc, ValidPlan } from "@/lib/types";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { forgetRoster } from "@/lib/live/retail-roster";
import { pakistanNow } from "@/lib/cron/promote-month";
import { applyPlan, decisionRecord, supersede } from "@/lib/projection/plan";
import { invalidate, invalidatePrefix } from "@/lib/services/cache";
import { monthTargetsWindow } from "@/lib/month-targets";

export type MonthTargetsWrite = {
  email: string;
  month: string;
  /** Shop code to rupees. A shop left out keeps the target it has. */
  stores: Record<string, number>;
  ecom: number | null;
  note: string;
  /** Where it was typed, for the month's source line and the change history. */
  screen: "month-targets" | "my-outlet";
  /** True for Ata only (isCeoApprover). False keeps the numbers as a proposal, with the note as its reason. */
  approver: boolean;
};

const SOURCE: Record<MonthTargetsWrite["screen"], string> = {
  "month-targets": "typed on the targets screen",
  "my-outlet": "typed on My Outlet",
};

/** Returns "ok" (the target is live), "proposed" (it waits for Ata), or the reason nothing was saved. */
export async function writeMonthTargets(input: MonthTargetsWrite): Promise<"ok" | "proposed" | "reason" | "same" | "whole" | "month" | "empty" | "read" | "apply" | "save" | "changed"> {
  if (!input.approver && !input.note.trim()) return "reason";
  const now = pakistanNow(new Date());
  if (!monthTargetsWindow(now.month).includes(input.month)) return "month";
  const stores: ValidPlan["stores"] = {};
  for (const [code, value] of Object.entries(input.stores)) {
    if (Number.isFinite(value) && value > 0) stores[code] = { recommended: null, decided: Math.round(value) };
  }
  const typedEcom = !!input.ecom && input.ecom > 0;
  if (!Object.keys(stores).length && (input.approver || !typedEcom)) return "empty";

  const row = await readAppConfigRow<TargetsDoc>("targets").catch(() => null);
  if (!row) return "read";
  const plan: ValidPlan = { period: input.month, tier: "custom", stores, ecom: typedEcom ? { recommended: null, decided: Math.round(input.ecom!) } : null };
  // One shop typed on My Outlet must not approve a whole month that Ata has not approved yet.
  if (input.approver && input.screen === "my-outlet" && row.value.months?.[input.month]?.approved !== true) return "whole";
  let applied: TargetsDoc;
  try {
    applied = applyPlan(row.value, plan, { caller: input.email, now: now.stamp, nowMonth: now.month, approver: input.approver, source: SOURCE[input.screen], reason: input.note });
  } catch {
    return "apply";
  }

  if (!input.approver && isDeepStrictEqual(applied, row.value)) return "same";

  let wrote = false;
  try {
    wrote = await writeAppConfigIf<TargetsDoc>("targets", applied, input.email, row.updated_at);
  } catch {
    return "save";
  }
  if (!wrote) return "changed";
  await recordConfigChange({ key: "targets", by: input.email, screen: input.screen, before: row.value, after: applied });
  // A proposal changes nothing anybody is measured on, so no figure is worked out again and Ata's decision log stays as it is.
  if (!input.approver) return "proposed";

  // Keep a record of who set what, beside the CEO's approvals. The targets are already saved, so a failure here does
  // not undo them. A full-month save replaces the month's record; one shop typed on My Outlet does not, because that
  // record would then show one shop as the whole month's plan.
  if (input.screen === "month-targets") {
    try {
      const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
      const list = supersede((decisions?.value.decisions ?? []) as { id: string; superseded_at?: string }[], `plan:${input.month}`, now.stamp);
      const record = decisionRecord(plan, null, { by: input.email, at: now.stamp, note: input.note.slice(0, 1000) || "Typed on the targets screen" });
      await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { decisions: [...list, record], updated: now.stamp }, input.email, decisions?.updated_at ?? null);
    } catch {
      // The decision log is a record only.
    }
  }

  invalidate("feed:target-progress");
  invalidate("feed:commission");
  invalidatePrefix("outlet:");
  forgetRoster();
  return "ok";
}
