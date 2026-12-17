import { describe, expect, it } from "vitest";
import { auditedCostShare, plCaveat } from "@/lib/finance/pl-caveat";
import type { AuditedMonth, PlView } from "@/lib/types";

const audited = (month: string, netSales: number, grossProfit: number, net: number | null = null): AuditedMonth => ({ month, netSales, grossProfit, operatingProfit: null, otherIncome: null, financialCost: null, tax: null, net, grossMargin: null, saleInclGst: null, discount: null, returns: null, salesTax: null });
const pl = (revenue: number, costOfSales: number, net: number): PlView => ({ rows: [], revenue, otherIncome: 0, costOfSales, grossProfit: revenue - costOfSales, grossMargin: null, opex: 0, operatingProfit: 0, financialCost: 0, taxation: 0, net, adjustment: null, netAfterAdjustment: null });
const history = [audited("2026-03", 20_000_000, 12_000_000), audited("2026-04", 20_000_000, 12_000_000)];

describe("plCaveat", () => {
  it("measures the audited cost share over the last months", () => {
    expect(auditedCostShare(history)?.share).toBeCloseTo(40);
    expect(auditedCostShare([])).toBeNull();
  });
  it("warns when the ledger carries far less cost of sales than the audited accounts do", () => {
    const c = plCaveat({ month: "2026-12", isCurrent: true, pl: pl(23_000_000, 1_000_000, 10_000_000), audited: history });
    expect(c.level).toBe("warn");
    expect(c.text).toMatch(/only 4% of sales/);
    expect(c.text).toMatch(/audited accounts it was 40%/);
  });
  it("only notes that an open month is open when its cost looks normal", () => {
    expect(plCaveat({ month: "2026-12", isCurrent: true, pl: pl(20_000_000, 8_000_000, 2_000_000), audited: history }).level).toBe("info");
    expect(plCaveat({ month: "2026-11", isCurrent: false, pl: pl(20_000_000, 8_000_000, 2_000_000), audited: history }).level).toBe("");
  });
  it("compares with the audited month itself when the accounts have it", () => {
    const own = [...history, audited("2026-05", 27_871_451, 15_863_330, 2_281_550)];
    const c = plCaveat({ month: "2026-05", isCurrent: false, pl: pl(23_521_270, 1_175_832, 10_518_066), audited: own });
    expect(c.level).toBe("warn");
    expect(c.text).toMatch(/audited figure is the one to use/);
  });
  it("is cautious when nothing audited exists to compare with", () => {
    expect(plCaveat({ month: "2026-12", isCurrent: true, pl: pl(1_000_000, 10_000, 900_000), audited: [] }).level).toBe("warn");
  });
});
