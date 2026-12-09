// Approving a month's sales plan: one decision sets every shop's target and the e-com target for a month, from one of
// the projection's tiers, with per-shop edits allowed. Pure. Port of applyPlan and the plan checks in
// finance-dashboard/api/ceo/decision.js. The shops' recommended numbers come from the stored projection, never from the form.

export const TIERS = ["low", "rec", "high", "custom"] as const;
export type Tier = (typeof TIERS)[number];

export type PlanInput = {
  period: string; // YYYY-MM, must be the projection's proposal month
  tier: string;
  stores: Record<string, string>; // code -> the decided target, as typed
  ecom: string | null; // decided e-com target, or null to leave e-com as it is
};

export type PlanRecs = {
  period: string; // the projection's proposal month
  stores: Record<string, number | null>; // recommended per shop, from the projection's chosen tier
  ecom: number | null;
};

export type PlanRow = { recommended: number | null; decided: number };
export type ValidPlan = { period: string; tier: Tier; stores: Record<string, PlanRow>; ecom: { recommended: number | null; decided: number } | null };

const MONTH = /^\d{4}-\d{2}$/;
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
  if (!MONTH.test(input.period) || input.period !== recs.period) return { ok: false, error: "period" };
  const tier = input.tier as Tier;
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

export type TargetsDoc = Record<string, unknown> & {
  store_map?: Record<string, string>;
  months?: Record<string, Record<string, unknown>>;
};

/**
 * Writes an approved month into the targets document. A future month is stored as 'proposed' (the promote-month job
 * activates it on the 1st). The current month activates at once and closes the one before it. A shop's staff split is
 * carried forward from the latest month that has one, scaled to the new target, and marked as pending.
 */
// The loose shape of one month in the targets document, as far as applyPlan reads and writes it.
type TargetChange = { prev: number; at: string; by: string };
type StaffSplit = { code: string; name: string; t100?: number };
type StoreTarget = {
  code: string;
  name?: string;
  target?: number;
  recommended?: number | null;
  staff_count?: number;
  staff?: StaffSplit[];
  changes?: TargetChange[];
  set_by?: string;
  set_at?: string;
  split_by?: string;
  split_at?: string;
  split_pending?: boolean;
};
type MonthTargets = Record<string, unknown> & {
  status?: string;
  retail?: { total: number; stores: StoreTarget[] };
  ecom?: { target?: number; changes?: TargetChange[] } & Record<string, unknown>;
};

export function applyPlan(
  targets: TargetsDoc,
  plan: ValidPlan,
  opts: { caller: string; now: string; nowMonth: string; tierLabel?: string },
): TargetsDoc {
  const t = structuredClone(targets);
  if (!t.months) throw new Error("targets has no months");
  const map = t.store_map || {};
  for (const code of Object.keys(plan.stores)) {
    if (!map[code]) throw new Error(`"${code}" is not a store code in targets: nothing was applied`);
  }
  const { period, caller, now } = { ...opts, period: plan.period };
  const future = period > opts.nowMonth;
  if (!t.months[period]) {
    t.months[period] = { label: period, status: future ? "proposed" : "active", approved: true, approved_by: caller, retail: { total: 0, stores: [] }, ecom: { target: 0 } };
  }
  const mo = t.months[period] as MonthTargets;
  if (!future) {
    for (const [k, m] of Object.entries(t.months)) {
      if (MONTH.test(k) && k !== period && m && (m as { status?: string }).status === "active") (m as { status: string }).status = "closed";
    }
    mo.status = "active";
  } else if (mo.status !== "active") {
    mo.status = "proposed";
  }
  mo.approved = true;
  mo.approved_by = caller;
  mo.applied_at = now;
  mo.tier = plan.tier;
  mo.source = "projection";
  mo.retail = mo.retail || { total: 0, stores: [] };
  mo.retail.stores = mo.retail.stores || [];

  const rosterMonth = Object.keys(t.months)
    .filter((k) => MONTH.test(k) && k < period && (t.months![k] as MonthTargets).retail && ((t.months![k] as MonthTargets).retail!.stores || []).some((s) => (s.staff || []).length))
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
  return t;
}

export type CeoDecision = {
  id: string;
  kind: "plan";
  period: string;
  subject: "ALL";
  recommended: number | null;
  decided: number;
  tier: Tier;
  stores: Record<string, PlanRow>;
  ecom: ValidPlan["ecom"];
  delta_pct: number | null;
  status: "approved";
  note: string | null;
  by: string;
  at: string;
  superseded_at?: string;
};

/** The record of intent: the number chosen next to the number suggested. An earlier decision for the same month is kept, marked. */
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
