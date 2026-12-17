// The Discount Plan's saved record, pure. The rules' suggestions can be saved as the plan, and a saved plan can be marked
// as applied once someone has entered it at the till. The record keeps the shape the price list already reads:
// b2g1 and full are lists of design numbers, flat maps a design to any other offer (a percent, or "outlet").

export type PlanRecord = {
  b2g1: string[];
  full: string[];
  flat: Record<string, string>;
  saved_at: string | null;
  saved_by?: string;
  applied_at: string | null;
  applied_by?: string;
  legacy?: boolean;
};
export type PlanDoc = { current?: PlanRecord } & Record<string, unknown>;
export type SuggestRow = { design: string; reco: string; now: string };

/** The ladder is read from the rules file; tiers are tried from the longest cover down, whatever order they were saved in. */
export function ladderDescending<T extends { share: number }>(steps: T[]): T[] {
  return [...steps].sort((a, b) => b.share - a.share);
}

/** What the rules suggest, as a plan record. Designs the rules leave at full price and not on a promo are left out. */
export function planFromSuggestions(rows: SuggestRow[], by: string, at: string): PlanRecord {
  const b2g1: string[] = [];
  const full: string[] = [];
  const flat: Record<string, string> = {};
  for (const row of rows) {
    if (!row.design) continue;
    if (row.reco === "B2G1") b2g1.push(row.design);
    else if (row.reco === "none") {
      if (row.now !== "none") full.push(row.design);
    } else flat[row.design] = row.reco;
  }
  return { b2g1, full, flat, saved_at: at, saved_by: by, applied_at: null };
}

export type AppliedResult = { ok: true; doc: PlanDoc } | { ok: false; error: "no-plan" | "legacy" | "already" };

/** Marks the saved plan as applied. The old hand-locked list cannot be marked: it has to be saved from the rules first. */
export function markApplied(doc: PlanDoc | null, by: string, at: string): AppliedResult {
  const current = doc?.current;
  if (!current) return { ok: false, error: "no-plan" };
  if (current.legacy) return { ok: false, error: "legacy" };
  if (current.applied_at) return { ok: false, error: "already" };
  return { ok: true, doc: { ...doc, current: { ...current, applied_at: at, applied_by: by } } };
}
