import { describe, expect, it } from "vitest";
import { shapeInventory } from "./inventory";

describe("shapeInventory", () => {
  const inv = shapeInventory(
    [
      { category: "Pant", skus: 100, units: 1000, value: 600000 },
      { category: "Jacket", skus: 50, units: 300, value: 300000 },
      { category: null, skus: 5, units: 10, value: 100000 },
    ],
    [
      { category: "Pant", cogs30: 300000, cogs90: 600000 },
      { category: "Jacket", cogs30: 50000, cogs90: 300000 },
      { category: "Belt", cogs30: 10000, cogs90: 30000 },
    ],
    [
      { code: "W", name: "Warehouse", skus: 120, units: 900, value: 750000 },
      { code: "S1", name: "", skus: 40, units: 300, value: 250000 },
    ],
    155,
  );

  it("works out cover on 30-day and 90-day cost", () => {
    const pant = inv.categories.find((c) => c.category === "Pant")!;
    expect(pant).toMatchObject({ cover30: 2, cover90: 3, over_policy: false, share_pct: 60 });
    const jacket = inv.categories.find((c) => c.category === "Jacket")!;
    expect(jacket).toMatchObject({ cover30: 6, cover90: 3, over_policy: true });
  });

  it("flags stock with no sales instead of giving it a cover", () => {
    expect(inv.categories.find((c) => c.category === "(unmapped)")).toMatchObject({ cover30: null, cover90: null, no_sales: true, over_policy: true });
  });

  it("totals cover on all cost of goods sold, including categories with no stock left", () => {
    expect(inv.total).toMatchObject({ value: 1000000, cogs30: 360000, cogs90_per_month: 310000, cover30: 2.8, cover90: 3.2, skus: 155 });
  });

  it("orders by value and names unnamed locations by code", () => {
    expect(inv.categories.map((c) => c.category)).toEqual(["Pant", "Jacket", "(unmapped)"]);
    expect(inv.locations[1]).toMatchObject({ name: "S1", share_pct: 25 });
  });
});
