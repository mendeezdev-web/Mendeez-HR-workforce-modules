// Old-stock bounty rules (port of the rule in finance-dashboard/lib/bountyplan.js). Pure functions, no I/O.
// The rule itself lives in the saved plan (app_config "bounty_plan"). These defaults are only used when the saved plan
// has no rules of its own, and they match the defaults the old API wrote.

export const BOUNTY_PCTS = [0, 3, 5] as const;

export type BountyTier = { min_age_days: number; pct: number };
export type BountyRules = { tiers: BountyTier[]; exclude_classes: string[]; classes_allowed: string[] };

export const DEFAULT_RULES: BountyRules = {
  tiers: [
    { min_age_days: 365, pct: 5 },
    { min_age_days: 180, pct: 3 },
  ],
  exclude_classes: ["NOS", "New Arrival", "B-Category Not Available at Shops", "Rejection Not Available at Shops"],
  classes_allowed: ["Old Stock", "NOS", "New Arrival", "B-Category Not Available at Shops", "Rejection Not Available at Shops"],
};

export const CLASS_LABEL: Record<string, string> = {
  "Old Stock": "Old Stock",
  NOS: "NOS",
  "New Arrival": "New Arrival",
  "B-Category Not Available at Shops": "B-grade",
  "Rejection Not Available at Shops": "Rejection",
};

const DN_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/ ]{1,40}$/;

export function validDesignCode(dn: string) {
  return DN_RE.test(dn);
}

/** The rules from the saved plan, with the defaults filled in wherever the plan is silent or malformed. */
export function rulesFrom(plan: { rules?: Partial<BountyRules> } | null | undefined): BountyRules {
  const r = plan?.rules;
  if (!r) return DEFAULT_RULES;
  const tiers = Array.isArray(r.tiers)
    ? r.tiers.filter((t) => t && Number.isFinite(Number(t.min_age_days)) && Number.isFinite(Number(t.pct)))
        .map((t) => ({ min_age_days: Number(t.min_age_days), pct: Number(t.pct) }))
    : [];
  return {
    tiers: tiers.length ? tiers : DEFAULT_RULES.tiers,
    exclude_classes: Array.isArray(r.exclude_classes) ? r.exclude_classes.map(String) : DEFAULT_RULES.exclude_classes,
    classes_allowed: Array.isArray(r.classes_allowed) && r.classes_allowed.length ? r.classes_allowed.map(String) : DEFAULT_RULES.classes_allowed,
  };
}

export function minAge(rules: BountyRules) {
  return Math.min(...rules.tiers.map((t) => t.min_age_days));
}

export function pctByAge(age: number | null, rules: BountyRules) {
  if (age == null) return 0;
  const desc = [...rules.tiers].sort((a, b) => b.min_age_days - a.min_age_days);
  for (const tier of desc) if (age >= tier.min_age_days) return tier.pct;
  return 0;
}

/** "180–365 d", "365+ d", or "under 180 d" for a design's oldest unit. */
export function bandLabel(age: number | null, rules: BountyRules) {
  if (age == null) return "—";
  const asc = [...rules.tiers].sort((a, b) => a.min_age_days - b.min_age_days);
  for (let i = asc.length - 1; i >= 0; i--) {
    if (age >= asc[i].min_age_days) {
      const next = asc[i + 1];
      return next ? `${asc[i].min_age_days}–${next.min_age_days} d` : `${asc[i].min_age_days}+ d`;
    }
  }
  return `under ${minAge(rules)} d`;
}

export function isExcluded(cls: string, rules: BountyRules) {
  return !!cls && rules.exclude_classes.includes(cls);
}

export type Judged = {
  onList: boolean; // the design is on the saved plan
  cls: string; // "" when unclassified
  age: number | null; // oldest unit still held in a shop, warehouse or e-com
  held: number; // units held in those places
  sellable: number; // units a shop can actually sell (sellable, not B-grade)
};

/** What the rule says for one design, and why. */
export function judge(j: Judged, rules: BountyRules): { reco: number; why: string } {
  if (isExcluded(j.cls, rules)) return { reco: 0, why: `${j.cls} — never qualifies` };
  if (j.held === 0) return { reco: 0, why: j.onList ? "no aged stock left (sold out or moved) — take it off" : "—" };
  if (j.sellable === 0) return { reco: 0, why: "no stock a shop can sell — the units left are defect, sampling or consignment; take it off" };
  const reco = pctByAge(j.age, rules);
  if (!j.cls) {
    return { reco, why: reco ? `unclassified · ${bandLabel(j.age, rules)} old — needs a class before it can go live` : `unclassified · under ${minAge(rules)} days` };
  }
  return { reco, why: reco ? `${bandLabel(j.age, rules)} old → ${reco}%` : `under ${minAge(rules)} days — not yet` };
}

export type LiveStatus = "live" | "nosell" | "zero" | "soldout" | "off";

export function statusOf(livePct: number | null, held: number, sellable: number): LiveStatus {
  if (livePct != null && livePct > 0 && held > 0) return sellable === 0 ? "nosell" : "live";
  if (livePct === 0) return "zero";
  if (livePct != null && held === 0) return "soldout";
  return "off";
}

/** A design needs a decision when the rule says something other than what the list says. */
export function needsDecision(livePct: number | null, reco: number) {
  return livePct == null ? reco > 0 : reco !== livePct;
}
