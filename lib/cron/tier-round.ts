// Where a tier's round of feed rebuilds starts and how far it goes. Pure, so the route can stay thin and this can be tested.
//
// A tier is a list of jobs. A run has a time budget and may stop before the end; the next call (chained at once, or the
// next schedule tick) goes on from the first job not reached, so every job gets its turn. A round that is carried over by
// chained calls must stop where it began: going on past that point wraps to the top and rebuilds the jobs the first call
// built a few minutes ago (their freshness limit has passed by then), which doubled the warm-up after a deploy.

export type RoundCursor = { next?: number; start?: number };

export type RoundPlan = {
  /** Index of the first job this call runs. */
  first: number;
  /** Index where the round began (kept in the cursor while the round is unfinished). */
  start: number;
  /** The most jobs this call may run. */
  limit: number;
};

const index = (value: unknown, n: number) => (Number.isInteger(value) && (value as number) >= 0 && (value as number) < n ? (value as number) : null);

/**
 * `saved` is the cursor left by the last call, `n` the number of jobs, `chain` 0 for a scheduled call and above 0 for a call
 * the previous one chained. A scheduled call starts a new round where the cursor points; a chained call finishes the round.
 */
export function planRound(saved: RoundCursor | undefined, n: number, chain: number): RoundPlan {
  const first = index(saved?.next, n) ?? 0;
  if (chain > 0) {
    const start = index(saved?.start, n);
    if (start !== null) {
      const left = (start - first + n) % n;
      // a cursor that says the round is already complete is not trusted: run a whole round, as a scheduled call would
      if (left > 0) return { first, start, limit: left };
    }
  }
  return { first, start: first, limit: n };
}

/** The cursor to save after a call that ran `done` jobs under `plan`: unfinished keeps the round's start, finished starts over. */
export function nextCursor(plan: RoundPlan, done: number, n: number): RoundCursor {
  if (done < plan.limit) return { next: (plan.first + done) % n, start: plan.start };
  return { next: 0 };
}
