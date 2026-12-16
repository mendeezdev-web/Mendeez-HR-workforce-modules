"use server";

import { MONTH_TARGETS_PAGE } from "@/lib/constants";
import type { DecisionsDoc, TargetsDoc, ValidPlan } from "@/lib/types";
import { redirect } from "next/navigation";
import { canOpen, person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { scopedCodes } from "@/lib/access-shops";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { forgetRoster } from "@/lib/live/retail-roster";
import { pakistanNow } from "@/lib/cron/promote-month";
import { applyPlan, decisionRecord, supersede } from "@/lib/projection/plan";
import { invalidate, invalidatePrefix } from "@/lib/services/cache";
import { canSetMonthTargets, monthTargetsWindow } from "@/lib/month-targets";

function back(month: string, flag: string): never {
  redirect(`${MONTH_TARGETS_PAGE}?month=${encodeURIComponent(month)}&e=${encodeURIComponent(flag)}`);
}

function whole(value: FormDataEntryValue | null): number | null | "bad" {
  const text = String(value ?? "").replace(/[,\s]/g, "");
  if (!text) return null;
  if (!/^\d{1,12}$/.test(text)) return "bad";
  return Number(text);
}

/**
 * Sets the shop targets (and the e-com target) for the current month or a coming month, typed on the targets screen.
 * Head office only: the CEO module, or a retail login that is not limited to some shops. The month is written into the
 * same targets document the CEO's approval writes, so My Outlet, the roster split and commission all read it. A blank
 * shop keeps the target it already has. Each shop's target is split equally over the sellers on that month's roster.
 */
export async function saveMonthTargets(formData: FormData) {
  const email = await requireUser();
  const month = String(formData.get("month") ?? "");
  const allowed = canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, await scopedCodes(email));
  if (!allowed) redirect(MONTH_TARGETS_PAGE);
  const now = pakistanNow(new Date());
  if (!monthTargetsWindow(now.month).includes(month)) back(now.month, "month");

  const row = await readAppConfigRow<TargetsDoc>("targets").catch(() => null);
  if (!row) back(month, "read");
  const map = row.value.store_map ?? {};

  const stores: ValidPlan["stores"] = {};
  for (const code of Object.keys(map)) {
    const value = whole(formData.get(`store.${code}`));
    if (value === "bad") back(month, `amount:${code}`);
    if (value != null && value > 0) stores[code] = { recommended: null, decided: value };
  }
  const ecomValue = whole(formData.get("ecom"));
  if (ecomValue === "bad") back(month, "ecom");
  if (!Object.keys(stores).length) back(month, "empty");

  const plan: ValidPlan = { period: month, tier: "custom", stores, ecom: ecomValue ? { recommended: null, decided: ecomValue } : null };
  let applied: TargetsDoc;
  try {
    applied = applyPlan(row.value, plan, { caller: email, now: now.stamp, nowMonth: now.month });
  } catch {
    back(month, "apply");
  }
  const monthRow = applied.months?.[month] as Record<string, unknown> | undefined;
  if (monthRow) monthRow.source = "typed on the targets screen";

  let wrote = false;
  try {
    wrote = await writeAppConfigIf<TargetsDoc>("targets", applied, email, row.updated_at);
  } catch {
    back(month, "save");
  }
  if (!wrote) back(month, "changed");
  await recordConfigChange({ key: "targets", by: email, screen: "month-targets", before: row.value, after: applied });

  // Keep a record of who set what, beside the CEO's approvals. The targets are already saved, so a failure here
  // does not undo them.
  try {
    const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
    const list = supersede((decisions?.value.decisions ?? []) as { id: string; superseded_at?: string }[], `plan:${month}`, now.stamp);
    const record = decisionRecord(plan, null, { by: email, at: now.stamp, note: String(formData.get("note") ?? "").slice(0, 1000) || "Typed on the targets screen" });
    await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { decisions: [...list, record], updated: now.stamp }, email, decisions?.updated_at ?? null);
  } catch {
    // The decision log is a record only.
  }

  invalidate("feed:target-progress");
  invalidate("feed:commission");
  invalidatePrefix("outlet:");
  forgetRoster();
  redirect(`${MONTH_TARGETS_PAGE}?month=${encodeURIComponent(month)}&ok=1`);
}
