// Rules for the month targets screen. Pure, so they can be tested.

/**
 * Targets are set by the CEO (the ceo module) or a retail head: the "retail" role (Retail manager) with every shop in
 * view. Area and regional managers can open Retail but do not set targets.
 */
export function canSetMonthTargets(ceo: boolean, role: string | null | undefined, scoped: readonly string[] | null | undefined): boolean {
  return ceo || (role === "retail" && scoped == null);
}

/**
 * The months the screen may set: this month and the next two. A past month is never offered, because setting it would
 * make it the active month again and close the current one.
 */
export function monthTargetsWindow(current: string): string[] {
  const year = Number(current.slice(0, 4));
  const month = Number(current.slice(5, 7));
  return [0, 1, 2].map((step) => {
    const index = month - 1 + step;
    const y = year + Math.floor(index / 12);
    const m = (index % 12) + 1;
    return `${y}-${String(m).padStart(2, "0")}`;
  });
}

/** One seller's share when a shop target is split equally, to show on a page. The last seller's can differ: see splitTarget. */
export function equalShare(target: number, sellers: number): number {
  return sellers > 0 && target > 0 ? Math.round(target / sellers) : 0;
}

/** Ata's brief of 30 December 2026. Earlier months keep the split they were paid on, where the shares could be a rupee or two off. */
const EXACT_SPLIT_FROM = "2027-01";

/** A shop's target for `month` split equally in whole rupees. The last seller carries the difference, so the shares add up to the target. */
export function splitTarget(target: number, sellers: number, month: string): number[] {
  const each = equalShare(target, sellers);
  const exact = each > 0 && month >= EXACT_SPLIT_FROM;
  return Array.from({ length: Math.max(0, sellers) }, (_, i) => (exact && i === sellers - 1 ? target - each * (sellers - 1) : each));
}
