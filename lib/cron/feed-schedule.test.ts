import { describe, expect, it } from "vitest";
import { TIERS } from "@/lib/cron/feed-schedule";

describe("feed schedule", () => {
  it("builds the feeds the Retail page reads first in the today tier", () => {
    const names = TIERS.today.jobs().map((j) => j.name);
    const retail = ["retail-sale", "retail-period:", "retail-compare"];
    const lastRetail = Math.max(...names.map((n, i) => (retail.some((r) => n.startsWith(r)) ? i : -1)));
    expect(names[0]).toBe("retail-sale");
    // every one of them comes before the first job that is not a Retail page feed
    const firstOther = names.findIndex((n) => !retail.some((r) => n.startsWith(r)));
    expect(lastRetail).toBeLessThan(firstOther);
  });

  it("has no job name twice in a tier", () => {
    for (const tier of Object.values(TIERS)) {
      const names = tier.jobs().map((j) => j.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
