// Thresholds for the finance control cards, red / amber / green per card. Stored as the app_config document
// `finance_controls` (imported from the old data/app/finance_controls.json, edited on /config). The defaults below are
// the old file's values, used only for a key the document does not set. Pure functions.

export type FinanceControls = {
  unbanked: { amber_deposit_pct: number; red_deposit_pct: number };
  card_slips: { amber_missing_days: number; red_missing_days: number };
  transfers: { amber_oldest_days: number; red_oldest_days: number };
  trajectory: { from_day: number; amber_pct: number; red_pct: number };
  giftkarte: { amber_days_after_month: number; red_days_after_month: number };
  policy_conflicts: { open: number; items: string[] };
  escalation_pkr: number;
};

export const FINANCE_CONTROLS_KEY = "finance_controls";

export const DEFAULT_FINANCE_CONTROLS: FinanceControls = {
  unbanked: { amber_deposit_pct: 85, red_deposit_pct: 60 },
  card_slips: { amber_missing_days: 1, red_missing_days: 3 },
  transfers: { amber_oldest_days: 4, red_oldest_days: 10 },
  trajectory: { from_day: 10, amber_pct: 95, red_pct: 90 },
  giftkarte: { amber_days_after_month: 30, red_days_after_month: 60 },
  policy_conflicts: { open: 0, items: [] },
  escalation_pkr: 50000,
};

function n(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Merges a stored document over the defaults, key by key. Anything that is not a number keeps its default. */
export function financeControls(doc: unknown): FinanceControls {
  const d = obj(doc);
  const D = DEFAULT_FINANCE_CONTROLS;
  const pick = <K extends keyof FinanceControls>(key: K) => obj(d[key]);
  const u = pick("unbanked");
  const c = pick("card_slips");
  const t = pick("transfers");
  const tr = pick("trajectory");
  const g = pick("giftkarte");
  const p = pick("policy_conflicts");
  return {
    unbanked: { amber_deposit_pct: n(u.amber_deposit_pct, D.unbanked.amber_deposit_pct), red_deposit_pct: n(u.red_deposit_pct, D.unbanked.red_deposit_pct) },
    card_slips: { amber_missing_days: n(c.amber_missing_days, D.card_slips.amber_missing_days), red_missing_days: n(c.red_missing_days, D.card_slips.red_missing_days) },
    transfers: { amber_oldest_days: n(t.amber_oldest_days, D.transfers.amber_oldest_days), red_oldest_days: n(t.red_oldest_days, D.transfers.red_oldest_days) },
    trajectory: { from_day: n(tr.from_day, D.trajectory.from_day), amber_pct: n(tr.amber_pct, D.trajectory.amber_pct), red_pct: n(tr.red_pct, D.trajectory.red_pct) },
    giftkarte: {
      amber_days_after_month: n(g.amber_days_after_month, D.giftkarte.amber_days_after_month),
      red_days_after_month: n(g.red_days_after_month, D.giftkarte.red_days_after_month),
    },
    policy_conflicts: {
      open: n(p.open, D.policy_conflicts.open),
      items: Array.isArray(p.items) ? p.items.map(String) : D.policy_conflicts.items,
    },
    escalation_pkr: n(d.escalation_pkr, D.escalation_pkr),
  };
}
