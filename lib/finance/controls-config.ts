// Thresholds for the finance control cards, red / amber / green per card. Stored as the app_config document
// `finance_controls` (imported from the old data/app/finance_controls.json, edited on /config). The defaults below are
// the old file's values, used only for a key the document does not set. Pure functions.

import { DEFAULT_FINANCE_CONTROLS } from "@/lib/constants";
import type { FinanceControls } from "@/lib/types";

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
  const oo = pick("open_orders");
  const sa = pick("self_audit");
  const pw = pick("photo_walk");
  const rr = pick("reward_reviews");
  const vo = pick("voids");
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
    open_orders: { amber_unanswered: n(oo.amber_unanswered, D.open_orders.amber_unanswered), red_unanswered: n(oo.red_unanswered, D.open_orders.red_unanswered) },
    self_audit: { amber_on_time_pct: n(sa.amber_on_time_pct, D.self_audit.amber_on_time_pct), red_on_time_pct: n(sa.red_on_time_pct, D.self_audit.red_on_time_pct) },
    photo_walk: { red_defects_over_days: n(pw.red_defects_over_days, D.photo_walk.red_defects_over_days) },
    reward_reviews: { amber_open: n(rr.amber_open, D.reward_reviews.amber_open), red_open: n(rr.red_open, D.reward_reviews.red_open) },
    voids: { amber_per_shop: n(vo.amber_per_shop, D.voids.amber_per_shop), red_per_shop: n(vo.red_per_shop, D.voids.red_per_shop) },
    escalation_pkr: n(d.escalation_pkr, D.escalation_pkr),
  };
}
