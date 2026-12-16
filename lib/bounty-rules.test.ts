import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "@/lib/constants";
import { bandLabel, judge, needsDecision, pctByAge, rulesFrom, statusOf, validDesignCode } from "@/lib/bounty-rules";

const R = DEFAULT_RULES;

describe("tiers", () => {
  it("pays 3% from 180 days, 5% from 365 days, nothing under 180", () => {
    expect(pctByAge(179, R)).toBe(0);
    expect(pctByAge(180, R)).toBe(3);
    expect(pctByAge(364, R)).toBe(3);
    expect(pctByAge(365, R)).toBe(5);
    expect(pctByAge(null, R)).toBe(0);
  });

  it("labels the band a design is in", () => {
    expect(bandLabel(200, R)).toBe("180–365 d");
    expect(bandLabel(400, R)).toBe("365+ d");
    expect(bandLabel(100, R)).toBe("under 180 d");
    expect(bandLabel(null, R)).toBe("—");
  });
});

describe("judge", () => {
  it("never pays an excluded class, whatever its age", () => {
    expect(judge({ onList: true, cls: "NOS", age: 500, held: 10, sellable: 10 }, R).reco).toBe(0);
  });

  it("takes a sold-out design off the list", () => {
    const out = judge({ onList: true, cls: "Old Stock", age: null, held: 0, sellable: 0 }, R);
    expect(out.reco).toBe(0);
    expect(out.why).toContain("take it off");
  });

  it("pays nothing when no unit a shop can sell is left", () => {
    expect(judge({ onList: true, cls: "Old Stock", age: 400, held: 12, sellable: 0 }, R).reco).toBe(0);
  });

  it("asks for a class before paying an unclassified design", () => {
    const out = judge({ onList: false, cls: "", age: 200, held: 5, sellable: 5 }, R);
    expect(out.reco).toBe(3);
    expect(out.why).toContain("needs a class");
  });

  it("pays the tier for a classified design", () => {
    expect(judge({ onList: true, cls: "Old Stock", age: 370, held: 5, sellable: 5 }, R).reco).toBe(5);
  });
});

describe("status and decisions", () => {
  it("reads live, sold out and no-sellable correctly", () => {
    expect(statusOf(5, 10, 10)).toBe("live");
    expect(statusOf(5, 10, 0)).toBe("nosell");
    expect(statusOf(3, 0, 0)).toBe("soldout");
    expect(statusOf(0, 10, 10)).toBe("zero");
    expect(statusOf(null, 10, 10)).toBe("off");
  });

  it("flags a design when the rule and the list disagree", () => {
    expect(needsDecision(3, 5)).toBe(true);
    expect(needsDecision(5, 5)).toBe(false);
    expect(needsDecision(null, 0)).toBe(false);
    expect(needsDecision(null, 3)).toBe(true);
  });
});

describe("rulesFrom", () => {
  it("uses the saved rules when present", () => {
    const rules = rulesFrom({ rules: { tiers: [{ min_age_days: 90, pct: 3 }] } as never });
    expect(rules.tiers).toEqual([{ min_age_days: 90, pct: 3 }]);
    expect(rules.exclude_classes).toEqual(DEFAULT_RULES.exclude_classes);
  });

  it("falls back to the default tiers when the saved ones are empty or broken", () => {
    expect(rulesFrom({ rules: { tiers: [] } as never }).tiers).toEqual(DEFAULT_RULES.tiers);
    expect(rulesFrom(null)).toEqual(DEFAULT_RULES);
  });
});

describe("design codes", () => {
  it("accepts the codes GTech uses and rejects junk", () => {
    expect(validDesignCode("BT-0002-033")).toBe(true);
    expect(validDesignCode("A")).toBe(false);
    expect(validDesignCode("<script>")).toBe(false);
  });
});
