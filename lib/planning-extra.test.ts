import { describe, expect, it, vi } from "vitest";
import { shapeCorrections, shapePairs } from "@/lib/planning-extra";

const h = vi.hoisted(() => ({ totals: {} as Record<string, number> }));
vi.mock("@/lib/live/planning-move-feed", () => ({ getMoveFeed: async () => ({ refreshed_at: "2026-12-31", totals: h.totals }) }));
const { getPlanningReports } = await import("@/lib/live/planning-reports");

describe("what sells together", () => {
  it("gives the share of each side's bills, and leaves out a pair whose bills are not known", () => {
    const got = shapePairs([
      { a: "Pant", b: "Pant", n: 200 },
      { a: "T Shirt", b: "T shirt", n: 400 },
      { a: "Pant", b: "T Shirt", n: 50 },
      { a: "Pant", b: "Polo", n: 90 },
      { a: "Pant", b: "T Shirt", n: 14 },
    ]);
    expect(got).toEqual([{ a: "Pant", b: "T Shirt", together: 50, billsA: 200, billsB: 400, shareA: 25, shareB: 12.5 }]);
    expect(shapePairs([])).toEqual([]);
  });
});

describe("stock corrections", () => {
  it("shows short without its minus sign, names the place and drops places with none", () => {
    const got = shapeCorrections([
      { loc: "00100020001", name: "Factory", short_qty: -5, short_value: -500, over_qty: 8, over_value: 800, last_date: "2026-11-06" },
      { loc: "00100010001", name: "X", short_qty: -10, short_value: -900, over_qty: 4, over_value: 300, last_date: null },
      { loc: "00100010024", name: "KARIM BLOCK", short_qty: 0, over_qty: 0 },
    ]);
    expect(got.map((r) => [r.name, r.short, r.shortValue, r.over, r.net, r.last])).toEqual([
      ["DHA Cricket Stadium", 10, 900, 4, -6, ""],
      ["Central warehouse", 5, 500, 8, 3, "2026-11-06"],
    ]);
    expect(shapeCorrections([])).toEqual([]);
  });
});

describe("Planning reports", () => {
  const labels = async (margin: boolean) => {
    const pack = await getPlanningReports(margin);
    return "tiles" in pack ? pack.tiles.map((t) => t.label) : [];
  };
  it("a total the feed does not hold has no tile, instead of a zero", async () => {
    h.totals = { on_hand_units: 5, dead_stock_value_pkr: 0 };
    expect(await labels(true)).toEqual(["Pieces on hand", "Dead stock value"]);
  });
  it("gross profit goes to a reader with finance or the CEO page, and to nobody else", async () => {
    h.totals = { on_hand_units: 5, gross_profit_12mo_pkr: 987654321 };
    expect(await labels(true)).toContain("Gross profit, 12 months");
    expect(JSON.stringify(await getPlanningReports(false))).not.toMatch(/987654321|margin|gross/i);
  });
});
