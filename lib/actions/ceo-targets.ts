"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { pakistanNow } from "@/lib/cron/promote-month";
import { applyPlan, decisionRecord, supersede, validatePlan, type TargetsDoc, type PlanRecs } from "@/lib/projection/plan";
import type { StoredProjection } from "@/lib/projection/stored";

const PAGE = "/ceo/targets";

function back(flag: string, extra = ""): never {
  redirect(`${PAGE}?e=${encodeURIComponent(flag)}${extra}`);
}

type DecisionsDoc = { decisions: Record<string, unknown>[]; updated?: string };

// Approves one month's sales plan for every shop and e-com, from the projection's tiers, with per-shop edits. Module
// ceo only. The record of the decision is saved first, then the month is written into the targets document; both writes
// refuse to go through when the document changed since the page was opened. The shops' recommended numbers come from the
// stored projection, never from the form.
export async function approvePlan(formData: FormData) {
  const email = await requireModule("ceo");
  const projection = await readAppConfigRow<StoredProjection>("projection");
  if (!projection?.value?.proposal) back("noprojection");
  const proposal = projection.value.proposal;

  const tier = String(formData.get("tier") ?? "");
  const tierKey = (["low", "rec", "high"] as const).find((t) => t === tier) ?? "rec";
  const stores: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    const m = /^store\.([0-9A-Za-z]{1,20})$/.exec(name);
    if (m) stores[m[1]] = String(value);
  }
  const ecomText = String(formData.get("ecom") ?? "");

  const targets = await readAppConfigRow<TargetsDoc>("targets");
  if (!targets) back("save");
  const recs: PlanRecs = {
    period: proposal.month,
    stores: proposal.tiers[tierKey].stores,
    ecom: proposal.tiers[tierKey].ecom ?? null,
  };
  const checked = validatePlan({ period: String(formData.get("period") ?? ""), tier, stores, ecom: ecomText }, recs, targets.value.store_map ?? {});
  if (!checked.ok) back(checked.error);
  const plan = checked.value;

  const now = pakistanNow(new Date());
  const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
  const list = supersede((decisions?.value.decisions ?? []) as { id: string; superseded_at?: string }[], `plan:${plan.period}`, now.stamp);
  const record = decisionRecord(plan, proposal.tiers.rec.network, { by: email, at: now.stamp, note: String(formData.get("note") ?? "") });
  let saved: boolean;
  try {
    saved = await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { decisions: [...list, record], updated: now.stamp }, email, decisions?.updated_at ?? null);
  } catch {
    back("save");
  }
  if (!saved) back("changed");

  // The decision is saved. Now the month reaches the targets document the managers see.
  let applied: TargetsDoc;
  try {
    applied = applyPlan(targets.value, plan, { caller: email, now: now.stamp, nowMonth: now.month });
  } catch {
    back("apply");
  }
  let wrote: boolean;
  try {
    wrote = await writeAppConfigIf<TargetsDoc>("targets", applied, email, targets.updated_at);
  } catch {
    back("apply");
  }
  if (!wrote) back("apply", "&again=1");
  redirect(`${PAGE}?ok=${encodeURIComponent(plan.period)}`);
}
