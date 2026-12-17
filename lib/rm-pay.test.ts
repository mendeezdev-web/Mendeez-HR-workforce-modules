import { describe, expect, it } from "vitest";
import type { CommissionTerritory, RmPayDoc } from "@/lib/types";
import { rmPayRows, rmTierPcts, rmTiersDiffer } from "./rm-pay";

// The tiers as approved on 2026-10-30: 90% / 100% / 120% pay Rs 60,000 / 100,000 / 150,000, from November 2026.
const DOC: RmPayDoc = { from: "2026-11-01", tiers: [{ min_achievement_pct: 120, amount: 150_000 }, { min_achievement_pct: 100, amount: 100_000 }, { min_achievement_pct: 90, amount: 60_000 }] };

const region = (achievement: number | null, gate: boolean): CommissionTerritory => ({
  label: "South", manager: "A", net: 9, target: 10, achievement, shops_at_gate: gate ? 3 : 2, shops_needed: 3, gate_met: gate, tier_reached: null, pays: false,
});

describe("rmPayRows", () => {
  const pay = (achievement: number | null, gate = true, month = "2026-11") => rmPayRows({ south: region(achievement, gate) }, DOC, month)[0];

  it("pays the highest tier the achievement reaches", () => {
    expect(pay(89.9).amount).toBe(0);
    expect(pay(90).amount).toBe(60_000);
    expect(pay(99.9).amount).toBe(60_000);
    expect(pay(100).amount).toBe(100_000);
    expect(pay(119.9).amount).toBe(100_000);
    expect(pay(120).amount).toBe(150_000);
    expect(pay(180).tier).toBe(120);
  });
  it("pays nothing when the shop gate is not met, and says so", () => {
    const row = pay(104, false);
    expect(row.amount).toBe(0);
    expect(row.tier).toBe(100);
    expect(row.why).toMatch(/2 of the 3 shops/);
  });
  it("pays nothing before the start month", () => {
    expect(pay(130, true, "2026-10").amount).toBe(0);
    expect(pay(130, true, "2026-11").amount).toBe(150_000);
  });
  it("pays nothing with no target or no tiers", () => {
    expect(pay(null).amount).toBe(0);
    expect(rmPayRows({ south: region(130, true) }, { from: "2026-11-01", tiers: [] }, "2026-12")[0].amount).toBe(0);
    expect(rmPayRows(null, DOC, "2026-12")).toEqual([]);
    expect(rmPayRows({ south: region(130, true) }, null, "2026-12")).toEqual([]);
  });
});

describe("the tier percentages come from the pay tiers", () => {
  it("uses the pay tiers, highest first", () => {
    expect(rmTierPcts({ from: "x", tiers: [{ min_achievement_pct: 95, amount: 1 }, { min_achievement_pct: 110, amount: 2 }] }, [120, 100, 90])).toEqual([110, 95]);
  });
  it("falls back to the list in the targets document when the pay tiers are missing or empty", () => {
    expect(rmTierPcts(null, [90, 120, 100])).toEqual([120, 100, 90]);
    expect(rmTierPcts({ from: "x", tiers: [] }, [100])).toEqual([100]);
    expect(rmTierPcts(null, null)).toEqual([]);
  });
  it("tells when the two lists disagree", () => {
    expect(rmTiersDiffer(DOC, [90, 100, 120])).toBe(false);
    expect(rmTiersDiffer(DOC, [90, 100])).toBe(true);
    expect(rmTiersDiffer(DOC, [85, 100, 120])).toBe(true);
    expect(rmTiersDiffer(DOC, [])).toBe(false);
  });
});
