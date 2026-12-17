// Regional sales manager pay, worked out. Pure.
//
// The tiers (achievement from, rupees) live in ONE place: the finance pay tiers (app_config "rm_pay"). The commission
// feed takes its tier percentages from there too, so the tier a manager sees and the rupees finance pays cannot drift
// apart. The rupees are finance-only: they never travel in the commission feed.

import type { CommissionTerritory, RmPayDoc, RmPayRow } from "@/lib/types";

const pct = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * The tier percentages the commission feed uses, highest first: the ones on the finance pay tiers. `fallback` is the
 * older list inside the targets document, used only when the pay tiers cannot be read or hold no tier.
 */
export function rmTierPcts(doc: RmPayDoc | null | undefined, fallback: readonly number[] | null | undefined): number[] {
  const own = (doc?.tiers || []).map((t) => pct(t?.min_achievement_pct)).filter((v): v is number => v != null);
  const list = own.length ? own : (fallback || []).map(pct).filter((v): v is number => v != null);
  return [...new Set(list)].sort((a, b) => b - a);
}

/** True when the targets document's own list says something different. It is not used while the pay tiers can be read. */
export function rmTiersDiffer(doc: RmPayDoc | null | undefined, inTargets: readonly number[] | null | undefined): boolean {
  if (!inTargets || !inTargets.length) return false;
  const a = rmTierPcts(doc, null);
  const b = rmTierPcts(null, inTargets);
  return a.length !== b.length || a.some((v, i) => v !== b[i]);
}

/**
 * What each regional manager is paid for a month, from that month's territory results. Nothing before the month the
 * tiers apply from. A territory is paid the highest tier its achievement reaches, and only when enough of its shops
 * reached the shop gate.
 */
export function rmPayRows(regions: Record<string, CommissionTerritory> | null | undefined, doc: RmPayDoc | null | undefined, month: string): RmPayRow[] {
  if (!regions || !doc) return [];
  const from = String(doc.from || "").slice(0, 7);
  const tiers = [...(doc.tiers || [])]
    .filter((t) => pct(t?.min_achievement_pct) != null && Number.isFinite(Number(t.amount)))
    .sort((a, b) => b.min_achievement_pct - a.min_achievement_pct);
  return Object.entries(regions).map(([key, r]) => {
    const achievement = r.achievement == null ? null : Number(r.achievement);
    const base = { key, label: r.label || key, manager: r.manager || "", net: Number(r.net) || 0, target: Number(r.target) || 0, achievement, shopsAtGate: Number(r.shops_at_gate) || 0, shopsNeeded: Number(r.shops_needed) || 0 };
    if (!from || month < from) return { ...base, tier: null, amount: 0, why: `Regional pay starts from ${from || "a month that is not set"}.` };
    // The feed keeps achievement to one decimal, rounded down, so comparing it with a whole-number tier is exact.
    const tier = achievement == null ? null : tiers.find((t) => achievement >= t.min_achievement_pct) || null;
    if (!tier) return { ...base, tier: null, amount: 0, why: tiers.length ? `Below the first tier (${tiers[tiers.length - 1].min_achievement_pct}%).` : "No pay tiers are saved." };
    if (!r.gate_met) return { ...base, tier: tier.min_achievement_pct, amount: 0, why: `Reached the ${tier.min_achievement_pct}% tier, but only ${base.shopsAtGate} of the ${base.shopsNeeded} shops needed reached the shop gate. Nothing is paid.` };
    return { ...base, tier: tier.min_achievement_pct, amount: Math.round(Number(tier.amount)), why: `Reached the ${tier.min_achievement_pct}% tier with the shop gate met.` };
  });
}
