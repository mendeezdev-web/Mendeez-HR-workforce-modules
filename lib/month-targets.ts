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

/** One seller's share when a shop target is split equally, the same rounding the roster placement uses. */
export function equalShare(target: number, sellers: number): number {
  return sellers > 0 && target > 0 ? Math.round(target / sellers) : 0;
}
