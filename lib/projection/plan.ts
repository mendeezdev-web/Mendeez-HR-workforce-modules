// Approving a month's sales plan: one decision sets every shop's target and the e-com target for a month, from one of
// the projection's tiers, with per-shop edits allowed. Pure. Port of applyPlan and the plan checks in
// finance-dashboard/api/ceo/decision.js. The shops' recommended numbers come from the stored projection, never from the form.

import { PLAN_MONTH, TIERS } from "@/lib/constants";
import type { CeoDecision, MonthTargets, PlanInput, PlanRecs, PlanRow, PlanTier, TargetProposal, TargetsDoc, ValidPlan } from "@/lib/types";

const whole = (text: string): number | null => {
  const t = text.replace(/,/g, "").trim();
  return /^\d{1,12}$/.test(t) ? Number(t) : null;
};

/** Checks the form against the projection and the store list. Returns the clean plan, or the first error code. */
export function validatePlan(
  input: PlanInput,
  recs: PlanRecs,
  storeMap: Record<string, string>,
): { ok: true; value: ValidPlan } | { ok: false; error: string } {
  if (!PLAN_MONTH.test(input.period) || input.period !== recs.period) return { ok: false, error: "period" };
  const tier = input.tier as PlanTier;
  if (!(TIERS as readonly string[]).includes(tier)) return { ok: false, error: "tier" };
  const codes = Object.keys(input.stores);
  if (codes.length === 0) return { ok: false, error: "empty" };
  const stores: Record<string, PlanRow> = {};
  for (const code of codes) {
    if (!storeMap[code]) return { ok: false, error: `store:${code}` };
    const decided = whole(input.stores[code]);
    if (decided == null || decided <= 0) return { ok: false, error: `amount:${code}` };
    stores[code] = { recommended: recs.stores[code] ?? null, decided };
  }
  let ecom: ValidPlan["ecom"] = null;
  if (input.ecom != null && input.ecom.trim() !== "") {
    const decided = whole(input.ecom);
    if (decided == null) return { ok: false, error: "ecom" };
    ecom = { recommended: recs.ecom, decided };
  }
  return { ok: true, value: { period: input.period, tier, stores, ecom } };
}

export function planRetailTotal(plan: ValidPlan): number {
  return Object.values(plan.stores).reduce((a, s) => a + s.decided, 0);
}

/** What a proposal would approve, as one text. The form carries it, so an approval never covers a number Ata did not see. */
export function proposalPrint(p: TargetProposal): string {
  const shops = Object.keys(p.stores).sort().map((code) => `${code}:${p.stores[code].target}`);
  return [...shops, `ecom:${p.ecom?.target ?? ""}`].join("|");
}

/** The proposal as a plan, ready to be applied by Ata's approval. */
export function planOfProposal(period: string, p: TargetProposal): ValidPlan {
  return {
    period,
    tier: "custom",
    stores: Object.fromEntries(Object.entries(p.stores).map(([code, v]) => [code, { recommended: null, decided: v.target }])),
    ecom: p.ecom ? { recommended: null, decided: p.ecom.target } : null,
  };
}

/** Takes a month's proposal out of the document: approved, or turned down. */
export function dropProposal(targets: TargetsDoc, period: string): TargetsDoc {
  const t = structuredClone(targets);
  if (t.proposed) delete t.proposed[period];
  return t;
}

/**
 * Keeps the numbers of somebody who does not approve targets beside the months, in `proposed`. No month is touched: not
 * its targets, not its status, not another month. Shops proposed earlier stay proposed; typing the approved number again
 * takes that shop out of the proposal.
 */
function propose(targets: TargetsDoc, plan: ValidPlan, opts: { caller: string; now: string; reason: string; source: string }): TargetsDoc {
  const t = structuredClone(targets);
  const mo = t.months?.[plan.period] as (MonthTargets & { approved?: boolean }) | undefined;
  const approved = (code: string) => (mo?.approved === true ? Number((mo.retail?.stores || []).find((s) => s.code === code)?.target) || 0 : 0);
  const earlier = t.proposed?.[plan.period];
  const stores = { ...(earlier?.stores ?? {}) };
  let ecom = earlier?.ecom ?? null;
  let changed = false;
  for (const [code, v] of Object.entries(plan.stores)) {
    if (v.decided === (stores[code]?.target ?? approved(code))) continue;
    changed = true;
    if (v.decided === approved(code)) delete stores[code];
    else stores[code] = { target: v.decided, by: opts.caller, at: opts.now };
  }
  if (plan.ecom) {
    const now = mo?.approved === true ? Number(mo.ecom?.target) || 0 : 0;
    if (plan.ecom.decided !== (ecom?.target ?? now)) {
      changed = true;
      ecom = plan.ecom.decided === now ? null : { target: plan.ecom.decided, by: opts.caller, at: opts.now };
    }
  }
  if (!changed) return t;
  t.proposed = { ...(t.proposed ?? {}) };
  if (Object.keys(stores).length || ecom) t.proposed[plan.period] = { by: opts.caller, at: opts.now, reason: opts.reason.trim().slice(0, 1000), source: opts.source, stores, ecom };
  else delete t.proposed[plan.period];
  return t;
}

/**
 * Writes a plan into the targets document. Only with `approver: true` (Ata) does it reach the month: its targets, its
 * approval and, for the current month, its status. Without it the numbers are only proposed (see propose).
 */
export function applyPlan(
  targets: TargetsDoc,
  plan: ValidPlan,
  opts: { caller: string; now: string; nowMonth: string; tierLabel?: string; approver?: boolean; source?: string; reason?: string },
): TargetsDoc {
  for (const code of Object.keys(plan.stores)) {
    if (!targets.store_map?.[code]) throw new Error(`"${code}" is not a store code in targets: nothing was applied`);
  }
  if (opts.approver !== true) return propose(targets, plan, { caller: opts.caller, now: opts.now, reason: opts.reason ?? "", source: opts.source ?? "typed" });
  const t = structuredClone(targets);
  if (!t.months) throw new Error("targets has no months");
  const map = t.store_map || {};
  const { period, caller, now } = { ...opts, period: plan.period };
  const future = period > opts.nowMonth;
  if (!t.months[period]) {
    t.months[period] = { label: period, status: future ? "proposed" : "active", approved: false, retail: { total: 0, stores: [] }, ecom: { target: 0 } };
  }
  const mo = t.months[period] as MonthTargets;
  if (!future) {
    for (const [k, m] of Object.entries(t.months)) {
      if (PLAN_MONTH.test(k) && k !== period && m && (m as { status?: string }).status === "active") (m as { status: string }).status = "closed";
    }
    mo.status = "active";
  } else if (mo.status !== "active") {
    mo.status = "proposed";
  }
  mo.approved = true;
  mo.approved_by = caller;
  mo.approved_at = now;
  delete mo.approval_withdrawn;
  mo.applied_at = now;
  mo.tier = plan.tier;
  mo.source = opts.source || "projection";
  mo.retail = mo.retail || { total: 0, stores: [] };
  mo.retail.stores = mo.retail.stores || [];

  const rosterMonth = Object.keys(t.months)
    .filter((k) => PLAN_MONTH.test(k) && k < period && (t.months![k] as MonthTargets).retail && ((t.months![k] as MonthTargets).retail!.stores || []).some((s) => (s.staff || []).length))
    .sort()
    .pop();

  for (const [code, v] of Object.entries(plan.stores)) {
    let row = mo.retail.stores.find((s) => s.code === code);
    if (!row) {
      row = { code, name: map[code], staff_count: 0, staff: [] };
      mo.retail.stores.push(row);
    }
    if (Number(row.target) > 0 && Number(row.target) !== v.decided) {
      row.changes = [...(row.changes || []), { prev: Number(row.target), at: now, by: caller }];
    }
    row.target = v.decided;
    row.recommended = v.recommended;
    row.name = map[code];
    row.set_by = caller;
    row.set_at = now;
    if (!(row.staff || []).length && rosterMonth) {
      const prev = ((t.months[rosterMonth] as MonthTargets).retail!.stores || []).find((s) => s.code === code);
      if (prev && prev.staff && prev.staff.length) {
        const prevTotal = prev.staff.reduce((a: number, s) => a + (Number(s.t100) || 0), 0) || Number(prev.target) || 0;
        row.staff = prev.staff.map((s) => ({ code: s.code, name: s.name, t100: prevTotal > 0 ? Math.round((v.decided * (Number(s.t100) || 0)) / prevTotal) : 0 }));
        // whole rupees: the last person carries the difference, so the shares add up to the shop target
        if (prevTotal > 0) row.staff[row.staff.length - 1].t100! += v.decided - row.staff.reduce((a: number, s) => a + (Number(s.t100) || 0), 0);
        row.staff_count = row.staff.length;
        row.split_by = `carried forward from ${rosterMonth}`;
        row.split_at = now;
        row.split_pending = true;
      }
    }
  }
  mo.retail.total = mo.retail.stores.reduce((a: number, s) => a + (Number(s.target) || 0), 0);

  if (plan.ecom) {
    const prevEcom = Number(mo.ecom?.target) || 0;
    mo.ecom = { ...(mo.ecom || {}), target: plan.ecom.decided, recommended: plan.ecom.recommended, status: "approved", approved_by: caller, set_at: now };
    if (prevEcom > 0 && prevEcom !== plan.ecom.decided) mo.ecom.changes = [...(mo.ecom.changes || []), { prev: prevEcom, at: now, by: caller }];
  }

  // Ata has decided these shops, so what somebody proposed for them is answered. Other shops stay proposed.
  const waiting = t.proposed?.[period];
  if (waiting) {
    for (const code of Object.keys(plan.stores)) delete waiting.stores[code];
    if (plan.ecom) waiting.ecom = null;
    if (!Object.keys(waiting.stores).length && !waiting.ecom) delete t.proposed![period];
  }
  return t;
}

/**
 * Approves a month exactly as it stands in the document: no number changes, only the approval stamp. For a month that
 * somebody set without being an approver, before such numbers became proposals. Throws when it has no shop targets.
 */
export function approveMonthAsSet(targets: TargetsDoc, month: string, opts: { caller: string; now: string }): TargetsDoc {
  const t = structuredClone(targets);
  const mo = t.months?.[month] as MonthTargets | undefined;
  if (!mo || !(mo.retail?.stores || []).some((s) => Number(s.target) > 0)) throw new Error(`no targets for ${month}`);
  mo.approved = true;
  mo.approved_by = opts.caller;
  mo.approved_at = opts.now;
  delete mo.approval_withdrawn;
  if (mo.ecom && Number(mo.ecom.target) > 0) mo.ecom = { ...mo.ecom, status: "approved", approved_by: opts.caller };
  return t;
}

/** The month as a plan, for the decision log when it is approved as set. */
export function planOfMonth(targets: TargetsDoc, month: string): ValidPlan {
  const mo = (targets.months?.[month] || {}) as MonthTargets;
  const stores: ValidPlan["stores"] = {};
  for (const s of mo.retail?.stores || []) {
    if (Number(s.target) > 0) stores[s.code] = { recommended: (s.recommended as number | null | undefined) ?? null, decided: Number(s.target) };
  }
  const ecom = Number(mo.ecom?.target) > 0 ? { recommended: ((mo.ecom as Record<string, unknown>).recommended as number | null | undefined) ?? null, decided: Number(mo.ecom!.target) } : null;
  const tier = (TIERS as readonly string[]).includes(String(mo.tier)) ? (mo.tier as PlanTier) : "custom";
  return { period: month, tier, stores, ecom };
}

/**
 * The record of intent: the number chosen next to the number suggested. An earlier decision for the same month is kept,
 * marked.
 */
export function decisionRecord(plan: ValidPlan, recommendedTotal: number | null, opts: { by: string; at: string; note: string }) {
  const decided = planRetailTotal(plan);
  const record: CeoDecision = {
    id: `plan:${plan.period}`,
    kind: "plan",
    period: plan.period,
    subject: "ALL",
    recommended: recommendedTotal,
    decided,
    tier: plan.tier,
    stores: plan.stores,
    ecom: plan.ecom,
    delta_pct: recommendedTotal ? Number((((decided / recommendedTotal) - 1) * 100).toFixed(1)) : null,
    status: "approved",
    note: opts.note.trim().slice(0, 1000) || null,
    by: opts.by,
    at: opts.at,
  };
  return record;
}

export function supersede<T extends { id: string; superseded_at?: string }>(list: T[], id: string, at: string): T[] {
  return list.map((d) => (d.id === id && !d.superseded_at ? { ...d, superseded_at: at } : d));
}

/**
 * Marks the current decision with this id as withdrawn. The record stays in the log, marked. It does not touch the
 * targets: withdrawing is a record of intent, and the month's numbers stay as they were approved.
 */
export function withdrawDecision<T extends { id: string; superseded_at?: string; withdrawn_at?: string }>(
  list: T[],
  opts: { id: string; by: string; at: string; note: string },
): { list: T[]; found: boolean } {
  let found = false;
  const note = opts.note.trim().slice(0, 1000) || null;
  const out = list.map((d) => {
    if (found || d.id !== opts.id || d.superseded_at || d.withdrawn_at) return d;
    found = true;
    return { ...d, status: "withdrawn", withdrawn_at: opts.at, withdrawn_by: opts.by, withdrawn_note: note } as T;
  });
  return { list: out, found };
}
