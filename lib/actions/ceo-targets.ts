"use server";

import { CEO_TARGETS_PAGE } from "@/lib/constants";
import type { DecisionsDoc, LiveProjection, PlanRecs, TargetsDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { isCeoApprover } from "@/lib/powers";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { pakistanNow } from "@/lib/cron/promote-month";
import { applyPlan, approveMonthAsSet, decisionRecord, dropProposal, planOfMonth, planOfProposal, proposalPrint, supersede, validatePlan, withdrawDecision } from "@/lib/projection/plan";
import { invalidate, invalidatePrefix } from "@/lib/services/cache";
import { getLiveProjection } from "@/lib/live/projection-live";
import { forgetRoster } from "@/lib/live/retail-roster";

function back(flag: string, extra = ""): never {
  redirect(`${CEO_TARGETS_PAGE}?e=${encodeURIComponent(flag)}${extra}`);
}

/** The CEO screen, and Ata (POWERS.ceo_approver). A tech login opens the screen and may not approve on it. */
async function requireApprover() {
  const email = await requireModule("ceo");
  if (!isCeoApprover(email)) back("not-ata");
  return email;
}

// Approves one month's sales plan for every shop and e-com, from the projection's tiers, with per-shop edits. Module
// ceo only. The record of the decision is saved first, then the month is written into the targets document; both writes
// refuse to go through when the document changed since the page was opened. The shops' recommended numbers come from the
// live projection (the same cached computation the page showed), never from the form.
export async function approvePlan(formData: FormData) {
  const email = await requireApprover();
  let projection: LiveProjection | null = null;
  try {
    projection = await getLiveProjection();
  } catch {
    projection = null;
  }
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
    applied = applyPlan(targets.value, plan, { caller: email, now: now.stamp, nowMonth: now.month, approver: true });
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
  await recordConfigChange({ key: "targets", by: email, screen: "ceo-approval", before: targets.value, after: applied });
  redirect(`${CEO_TARGETS_PAGE}?ok=${encodeURIComponent(plan.period)}`);
}

// Approves a month exactly as it stands: for targets somebody set on a targets screen without being an approver. No
// number changes; the month gets the approval stamp and the decision log gets the approval. Module ceo only.
export async function approveSetMonth(formData: FormData) {
  const email = await requireApprover();
  const period = String(formData.get("period") ?? "");
  if (!/^\d{4}-\d{2}$/.test(period)) back("period");
  // The total the page showed. If someone changed a number since, the approval must not cover it unseen.
  const seen = Number(formData.get("total") ?? "");

  const now = pakistanNow(new Date());
  const targets = await readAppConfigRow<TargetsDoc>("targets");
  if (!targets) back("save");
  const month = targets.value.months?.[period] as { approved?: boolean; retail?: { total?: number } } | undefined;
  if (!month) back("nothing");
  if (month.approved) redirect(`${CEO_TARGETS_PAGE}?ok=${encodeURIComponent(period)}`);
  if ((Number(month.retail?.total) || 0) !== seen) back("changed");

  let applied: TargetsDoc;
  try {
    applied = approveMonthAsSet(targets.value, period, { caller: email, now: now.stamp });
  } catch {
    back("nothing");
  }
  let wrote: boolean;
  try {
    wrote = await writeAppConfigIf<TargetsDoc>("targets", applied, email, targets.updated_at);
  } catch {
    back("save");
  }
  if (!wrote) back("changed");
  await recordConfigChange({ key: "targets", by: email, screen: "ceo-approval", before: targets.value, after: applied });

  // The log is a record only: the approval is already on the month.
  try {
    const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
    const list = supersede((decisions?.value.decisions ?? []) as { id: string; superseded_at?: string }[], `plan:${period}`, now.stamp);
    const record = decisionRecord(planOfMonth(applied, period), null, { by: email, at: now.stamp, note: "Approved as set" });
    await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { decisions: [...list, record], updated: now.stamp }, email, decisions?.updated_at ?? null);
  } catch {
    // nothing to undo
  }
  invalidate("feed:target-progress");
  invalidate("feed:commission");
  invalidatePrefix("outlet:");
  redirect(`${CEO_TARGETS_PAGE}?ok=${encodeURIComponent(period)}`);
}

// Ata's answer to targets somebody else typed: approve them, which makes them the month's targets, or turn them down,
// which only removes the proposal. `seen` is the numbers the page showed; when one changed since, nothing is saved.
export async function decideProposal(formData: FormData) {
  const email = await requireApprover();
  const period = String(formData.get("period") ?? "");
  if (!/^\d{4}-\d{2}$/.test(period)) back("period");
  const approve = String(formData.get("answer") ?? "") === "approve";

  const now = pakistanNow(new Date());
  const targets = await readAppConfigRow<TargetsDoc>("targets").catch(() => null);
  if (!targets) back("save");
  const proposal = targets.value.proposed?.[period];
  if (!proposal) back("noproposal");
  if (proposalPrint(proposal) !== String(formData.get("seen") ?? "")) back("changed");
  if (approve && period < now.month) back("over");

  const plan = planOfProposal(period, proposal);
  let after: TargetsDoc;
  try {
    after = approve
      ? applyPlan(targets.value, plan, { caller: email, now: now.stamp, nowMonth: now.month, approver: true, source: `proposed by ${proposal.by}` })
      : dropProposal(targets.value, period);
  } catch {
    back("save");
  }
  let wrote: boolean;
  try {
    wrote = await writeAppConfigIf<TargetsDoc>("targets", after, email, targets.updated_at);
  } catch {
    back("save");
  }
  if (!wrote) back("changed");
  await recordConfigChange({ key: "targets", by: email, screen: approve ? "ceo-approval" : "ceo-turned-down", before: targets.value, after });
  if (!approve) redirect(`${CEO_TARGETS_PAGE}?no=${encodeURIComponent(period)}`);

  // The log is a record only: the targets are already approved. It holds the whole month as it now stands, because a
  // proposal can be one shop only.
  try {
    const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
    const list = supersede((decisions?.value.decisions ?? []) as { id: string; superseded_at?: string }[], `plan:${period}`, now.stamp);
    const record = decisionRecord(planOfMonth(after, period), null, { by: email, at: now.stamp, note: `Proposed by ${proposal.by}: ${proposal.reason}` });
    await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { decisions: [...list, record], updated: now.stamp }, email, decisions?.updated_at ?? null);
  } catch {
    // nothing to undo
  }
  invalidate("feed:target-progress");
  invalidate("feed:commission");
  invalidatePrefix("outlet:");
  forgetRoster();
  redirect(`${CEO_TARGETS_PAGE}?ok=${encodeURIComponent(period)}`);
}

// Withdraws an approved plan from the decision log: marked withdrawn with who and why, and kept in the log. The targets
// document is NOT changed, so the month keeps the numbers it was approved with. Module ceo only.
export async function withdrawPlan(formData: FormData) {
  const email = await requireApprover();
  const period = String(formData.get("period") ?? "");
  if (!/^\d{4}-\d{2}$/.test(period)) back("period");
  const note = String(formData.get("note") ?? "");

  const now = pakistanNow(new Date());
  const decisions = await readAppConfigRow<DecisionsDoc>("ceo_decisions");
  if (!decisions) back("nothing");
  const { list, found } = withdrawDecision(
    decisions.value.decisions as { id: string; superseded_at?: string; withdrawn_at?: string }[],
    { id: `plan:${period}`, by: email, at: now.stamp, note },
  );
  if (!found) back("nothing");

  let saved: boolean;
  try {
    saved = await writeAppConfigIf<DecisionsDoc>("ceo_decisions", { ...decisions.value, decisions: list, updated: now.stamp }, email, decisions.updated_at ?? null);
  } catch {
    back("save");
  }
  if (!saved) back("changed");
  redirect(`${CEO_TARGETS_PAGE}?w=${encodeURIComponent(period)}`);
}
