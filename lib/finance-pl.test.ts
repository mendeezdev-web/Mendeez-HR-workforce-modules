import { describe, expect, it } from "vitest";
import { buildPl, groupOf } from "@/lib/finance-pl";

const LINES = [
  { label: "Revenue", amount: 1000 },
  { label: "Other Income", amount: 50 },
  { label: "Cost of Sales", amount: 600 },
  { label: "Administrative Expenses", amount: 150 },
  { label: "Selling Expenses", amount: 100 },
  { label: "Marketing Expenses", amount: 25 },
  { label: "Financial Cost", amount: 20 },
  { label: "Taxation", amount: 5 },
];

describe("buildPl", () => {
  it("works out gross profit, margin and operating profit from the sections", () => {
    const pl = buildPl(LINES, null);
    expect(pl.grossProfit).toBe(400);
    expect(pl.grossMargin).toBeCloseTo(40);
    expect(pl.opex).toBe(275);
    expect(pl.operatingProfit).toBe(400 + 50 - 275);
    expect(pl.net).toBe(400 + 50 - 275 - 20 - 5);
  });

  it("agrees with the ledger's own net, which is income minus expense", () => {
    const pl = buildPl(LINES, null);
    const income = 1000 + 50;
    const expense = 600 + 150 + 100 + 25 + 20 + 5;
    expect(pl.net).toBe(income - expense);
  });

  it("applies the typed adjustment only when there is one", () => {
    expect(buildPl(LINES, null).netAfterAdjustment).toBeNull();
    expect(buildPl(LINES, -30).netAfterAdjustment).toBe(buildPl(LINES, null).net - 30);
  });

  it("gives no margin when there is no revenue, and no share of revenue", () => {
    const pl = buildPl([{ label: "Cost of Sales", amount: 10 }], null);
    expect(pl.grossMargin).toBeNull();
    expect(pl.rows[0].share).toBeNull();
  });

  it("keeps an unknown ledger section in the overhead, never dropping it from the net", () => {
    expect(groupOf("Something new")).toBe("opex");
    expect(buildPl([{ label: "Something new", amount: 40 }], null).net).toBe(-40);
  });
});
