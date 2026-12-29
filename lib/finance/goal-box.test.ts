import { describe, expect, it } from "vitest";
import { goalBox } from "@/lib/finance/goal-box";
import type { AuditedMonth } from "@/lib/types";

const m = (month: string, net: number | null): AuditedMonth => ({ month, net, netSales: null, grossProfit: null, operatingProfit: null, otherIncome: null, financialCost: null, tax: null, grossMargin: null, saleInclGst: null, discount: null, returns: null, salesTax: null });

describe("the CEO goal box", () => {
  it("measures the latest audited month against the goal, and names the months that wait for accounts", () => {
    const box = goalBox(10_000_000, [m("2026-05", 2_281_550), m("2026-04", -3_032_013)], "2026-08");
    expect(box.closed).toEqual({ month: "2026-05", net: 2_281_550, gap: 7_718_450 });
    expect(box.waiting).toEqual(["2026-06", "2026-07"]);
    expect(box.open).toBe("2026-08");
  });
  it("never gives the open month a net or a gap, even when the file already has a row for it", () => {
    const box = goalBox(10_000_000, [m("2026-05", 1), m("2026-06", 99_000_000)], "2026-06");
    expect(box.closed?.month).toBe("2026-05");
    expect(box.waiting).toEqual([]);
    expect(Object.keys(box)).toEqual(["closed", "waiting", "open"]);
  });
  it("skips a month whose net is blank, crosses the year end, and has no figure without accounts", () => {
    expect(goalBox(10, [m("2026-11", 4), m("2026-12", null)], "2027-02")).toEqual({ closed: { month: "2026-11", net: 4, gap: 6 }, waiting: ["2026-12", "2027-01"], open: "2027-02" });
    expect(goalBox(10, [], "2026-08")).toEqual({ closed: null, waiting: [], open: "2026-08" });
  });
});
