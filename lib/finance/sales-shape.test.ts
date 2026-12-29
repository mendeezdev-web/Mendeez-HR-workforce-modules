import { describe, expect, it } from "vitest";
import { ECOM_LOCATION } from "@/lib/constants";
import { shapeCategories, shapeStores } from "./sales-shape";

describe("shapeStores", () => {
  const { stores, totals } = shapeStores([
    { location: "00100010002", name: "Dolmen", bills: 100, units: 150, sales: 590000, ex_gst: 500000, cogs: 200000, units_no_cost: 3 },
    { location: ECOM_LOCATION, name: "E-Commerce", bills: 50, units: 50, sales: 410000, ex_gst: null, cogs: 100000, units_no_cost: 5 },
  ]);

  it("ranks by sales and computes the till measures", () => {
    expect(stores.map((s) => s.location)).toEqual(["00100010002", ECOM_LOCATION]);
    expect(stores[0]).toMatchObject({ atv: 5900, asp: 3933, upt: 1.5, share_pct: 59 });
  });

  it("takes shop margin on ex-GST sales", () => {
    expect(stores[0]).toMatchObject({ ex_gst: 500000, gp: 300000, gm_pct: 60 });
  });

  it("leaves the e-commerce margin blank instead of estimating GST", () => {
    expect(stores[1]).toMatchObject({ channel: "ecom", ex_gst: null, gp: null, gm_pct: null });
  });

  it("totals the shop margin without e-commerce, and reports the cost match", () => {
    expect(totals).toMatchObject({ sales: 1000000, retail_sales: 590000, retail_gp: 300000, retail_gm_pct: 60, ecom_sales: 410000, bills: 150 });
    expect(totals.match_pct).toBe(96);
  });

  it("counts the units with no cost beside each margin, shops apart from e-commerce", () => {
    expect(stores.map((s) => s.units_no_cost)).toEqual([3, 5]);
    expect(totals.retail_no_cost).toBe(3);
  });

  it("returns no margin when nothing sold", () => {
    expect(shapeStores([]).totals.retail_gm_pct).toBeNull();
  });
});

describe("shapeCategories", () => {
  it("adds the running share and the tier", () => {
    const rows = shapeCategories([
      { category: "Shirts", bills: 1, units: 10, sales: 700, retail_sales: 700, retail_ex_gst: 600, retail_cogs: 300, retail_no_cost: 4 },
      { category: null, bills: 1, units: 1, sales: 50, retail_sales: 0, retail_ex_gst: 0, retail_cogs: 0, retail_no_cost: 0 },
      { category: "Jeans", bills: 1, units: 2, sales: 250, retail_sales: 100, retail_ex_gst: 80, retail_cogs: 20, retail_no_cost: 0 },
    ]);
    expect(rows.map((r) => [r.category, r.tier, r.cumulative_share_pct])).toEqual([
      ["Shirts", "Supporting", 70],
      ["Jeans", "Long tail", 95],
      ["(unmapped)", "Long tail", 100],
    ]);
    expect(rows[0]).toMatchObject({ retail_gp: 300, retail_gm_pct: 50, retail_no_cost: 4 });
    expect(rows[2].retail_gm_pct).toBeNull();
  });
});

describe("exGstNote", () => {
  it("is quiet when shop sales without GST are sales / 1.18", async () => {
    const { exGstNote } = await import("./sales-shape");
    expect(exGstNote(1_000_000, 847_458)).toBe("");
    expect(exGstNote(1_000_000, 847_000)).toBe("");
  });
  it("speaks when lines are missing their value, and ignores tiny samples", async () => {
    const { exGstNote } = await import("./sales-shape");
    expect(exGstNote(1_000_000, 700_000)).toMatch(/70\.0% of sales/);
    expect(exGstNote(1_000_000, 1_000_000)).toMatch(/unproven/);
    expect(exGstNote(50_000, 10_000)).toBe("");
  });
});
