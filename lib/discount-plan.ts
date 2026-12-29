// The Discount Plan's saved record, pure. The rules' suggestions can be saved as the plan, and a saved plan can be marked
// as applied once someone has entered it at the till. The record keeps the shape the price list already reads:
// b2g1 and full are lists of design numbers, flat maps a design to any other offer (a percent, or "outlet").
// The rules only suggest full price, Buy 2 Get 1, or holding what is on now. Any other offer is Ata's decision (by_ata).
import { isDeepStrictEqual } from "node:util";
import { OTHER_OFFERS } from "@/lib/constants";

export type PlanRecord = {
  b2g1: string[];
  full: string[];
  flat: Record<string, string>;
  saved_at: string | null;
  saved_by?: string;
  applied_at: string | null;
  applied_by?: string;
  legacy?: boolean;
  /** the offers Ata decided for single designs; saving the suggestions again keeps them */
  by_ata?: Record<string, { offer: string; by: string; at: string }>;
};
export type PlanDoc = { current?: PlanRecord } & Record<string, unknown>;
export type SuggestRow = { design: string; reco: string; now: string };

/** The ladder is read from the rules file; tiers are tried from the longest cover down, whatever order they were saved in. */
export function ladderDescending<T extends { share: number }>(steps: T[]): T[] {
  return [...steps].sort((a, b) => b.share - a.share);
}

export type Advice = { offer: string; flag: string; why: string };

/**
 * The advice as it may be shown: full price, Buy 2 Get 1, or hold. A design at full price that needs a cut gets Buy 2 Get 1,
 * the deepest one the rules may suggest. Anything else is a hold that asks Ata.
 */
export function allowedAdvice(advice: Advice, now: string): Advice & { ask: boolean } {
  if (advice.offer === "none" || advice.offer === "B2G1" || advice.offer === now) return { ...advice, ask: false };
  if (advice.offer !== "outlet" && now === "none") return { ...advice, offer: "B2G1", ask: false };
  return { offer: now, flag: "act", why: `Hold, and ask Ata: Buy 2 Get 1 is not enough here. ${advice.why}`, ask: true };
}

/**
 * What the rules suggest, as a plan record. Designs the rules leave at full price and not on a promo are left out. An offer
 * other than Buy 2 Get 1 is kept only when it is already on (a hold) or Ata decided it.
 */
export function planFromSuggestions(rows: SuggestRow[], by: string, at: string, ata: PlanRecord["by_ata"] = {}): PlanRecord {
  const b2g1: string[] = [];
  const full: string[] = [];
  const flat: Record<string, string> = Object.fromEntries(Object.entries(ata).map(([design, d]) => [design, d.offer]));
  for (const row of rows) {
    if (!row.design || ata[row.design]) continue;
    if (row.reco === "B2G1") b2g1.push(row.design);
    else if (row.reco === "none") {
      if (row.now !== "none") full.push(row.design);
    } else if (row.reco === row.now) flat[row.design] = row.reco;
  }
  return { b2g1, full, flat, saved_at: at, saved_by: by, applied_at: null, ...(Object.keys(ata).length ? { by_ata: ata } : {}) };
}

/**
 * Ata decides another offer for one design (a percent or the outlet), or takes that decision away again with "". The plan
 * then has to be entered at the till again, so it is not "applied" any more.
 */
export function withAtaOffer(doc: PlanDoc | null, design: string, offer: string, by: string, at: string): AppliedResult | { ok: false; error: "offer" } {
  const current = doc?.current;
  if (!current) return { ok: false, error: "no-plan" };
  if (current.legacy) return { ok: false, error: "legacy" };
  if (!design || (offer && !OTHER_OFFERS.includes(offer))) return { ok: false, error: "offer" };
  const by_ata = { ...(current.by_ata ?? {}) };
  const flat = { ...current.flat };
  delete by_ata[design];
  delete flat[design];
  if (offer) {
    by_ata[design] = { offer, by, at };
    flat[design] = offer;
  }
  const without = (list: string[]) => (offer ? list.filter((d) => d !== design) : list);
  return { ok: true, doc: { ...doc, current: { ...current, b2g1: without(current.b2g1), full: without(current.full), flat, by_ata, applied_at: null } } };
}

/** For the settings editor: true when two versions of the plan hold the same offers besides full price and Buy 2 Get 1. */
export const sameOtherOffers = (a: unknown, b: unknown) => {
  const of = (d: unknown) => {
    const c = (d as PlanDoc | null | undefined)?.current;
    return { flat: c?.flat ?? {}, by_ata: c?.by_ata ?? {} };
  };
  return isDeepStrictEqual(of(a), of(b));
};

export type AppliedResult = { ok: true; doc: PlanDoc } | { ok: false; error: "no-plan" | "legacy" | "already" };

/** Marks the saved plan as applied. The old hand-locked list cannot be marked: it has to be saved from the rules first. */
export function markApplied(doc: PlanDoc | null, by: string, at: string): AppliedResult {
  const current = doc?.current;
  if (!current) return { ok: false, error: "no-plan" };
  if (current.legacy) return { ok: false, error: "legacy" };
  if (current.applied_at) return { ok: false, error: "already" };
  return { ok: true, doc: { ...doc, current: { ...current, applied_at: at, applied_by: by } } };
}
