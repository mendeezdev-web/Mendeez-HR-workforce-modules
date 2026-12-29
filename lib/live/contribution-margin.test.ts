import { describe, expect, it, vi } from "vitest";

const asked = { sql: "" };
vi.mock("@/lib/api/gtech", () => ({
  gtechRows: async (sql: string) => {
    asked.sql = sql;
    return [
      { channel: "ecom", units: 100, net_sale: 1000, discount: 0, returns: 0, cogs: 450, units_no_cost: 12 },
      { channel: "retail", units: 300, net_sale: 5000, discount: 0, returns: 0, cogs: 2000, units_no_cost: 8 },
    ];
  },
}));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, make: () => unknown) => make() }));
const { getContributionMargin } = await import("@/lib/live/contribution-margin");

describe("contribution margin", () => {
  it("counts the units with no cost beside each margin, a zero cost as well as a missing barcode", async () => {
    const m = await getContributionMargin();
    expect(m?.by_channel.map((r) => [r.channel, r.margin_pct, r.units_no_cost])).toEqual([["ecom", 55, 12], ["retail", 60, 8]]);
    expect(m?.match_pct).toBe(95);
    expect(asked.sql).toContain("CASE WHEN ISNULL(m.PrimeCost, 0) <= 0 THEN s.qty ELSE 0 END) AS units_no_cost");
  });
});
