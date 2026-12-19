import { describe, expect, it } from "vitest";
import { nextCursor, planRound, type RoundCursor } from "@/lib/cron/tier-round";

/** Runs a whole round the way the route does: each call may do `budget` jobs, then chains. Returns the job indexes run, in order. */
function simulate(n: number, budget: number, saved: RoundCursor | undefined) {
  const ran: number[] = [];
  let cursor = saved;
  for (let chain = 0; chain < 9; chain++) {
    const plan = planRound(cursor, n, chain);
    let done = 0;
    for (; done < plan.limit && done < budget; done++) ran.push((plan.first + done) % n);
    cursor = nextCursor(plan, done, n);
    if (plan.limit - done <= 0) break;
  }
  return { ran, cursor };
}

describe("tier round", () => {
  it("starts a scheduled call where the cursor points, or at the top without one", () => {
    expect(planRound(undefined, 35, 0)).toEqual({ first: 0, start: 0, limit: 35 });
    expect(planRound({ next: 12 }, 35, 0)).toEqual({ first: 12, start: 12, limit: 35 });
    expect(planRound({ next: 99 }, 35, 0)).toEqual({ first: 0, start: 0, limit: 35 });
  });

  it("lets a chained call finish only what the round has not reached", () => {
    expect(planRound({ next: 34, start: 0 }, 35, 1)).toEqual({ first: 34, start: 0, limit: 1 });
    // a round that began in the middle and wrapped
    expect(planRound({ next: 30, start: 10 }, 35, 1)).toEqual({ first: 30, start: 10, limit: 15 });
  });

  it("runs a whole round when a chained call finds no usable start", () => {
    expect(planRound({ next: 5 }, 35, 1)).toEqual({ first: 5, start: 5, limit: 35 });
    expect(planRound({ next: 5, start: 5 }, 35, 1)).toEqual({ first: 5, start: 5, limit: 35 });
  });

  it("keeps the round's start while it is unfinished and starts over when it is done", () => {
    const plan = planRound(undefined, 35, 0);
    expect(nextCursor(plan, 34, 35)).toEqual({ next: 34, start: 0 });
    expect(nextCursor(plan, 35, 35)).toEqual({ next: 0 });
  });

  it("builds every job exactly once across chained calls (the wrap that doubled the warm-up)", () => {
    const { ran, cursor } = simulate(35, 34, undefined);
    expect(ran).toHaveLength(35);
    expect(new Set(ran).size).toBe(35);
    expect(cursor).toEqual({ next: 0 });
  });

  it("does the same when the round begins in the middle of the list", () => {
    const { ran } = simulate(35, 20, { next: 10 });
    expect(ran).toHaveLength(35);
    expect(new Set(ran).size).toBe(35);
    expect(ran[0]).toBe(10);
  });
});
