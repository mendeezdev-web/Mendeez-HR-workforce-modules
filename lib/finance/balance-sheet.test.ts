import { describe, expect, it } from "vitest";
import { auditedBalanceSheet } from "./balance-sheet";

describe("auditedBalanceSheet", () => {
  it("keeps the last snapshots and the known lines, leaving gaps blank", () => {
    const bs = auditedBalanceSheet({
      balance_sheet: { date: ["2026-01-31", "2026-03-31", "2026-04-30"], trade_debtors: [1, 2, 3], cash: [10, null, 30], other: [9, 9, 9] },
    });
    expect(bs?.dates).toEqual(["2026-03-31", "2026-04-30"]);
    expect(bs?.lines).toEqual([
      { key: "trade_debtors", label: "Trade debtors (receivables)", values: [2, 3] },
      { key: "cash", label: "Cash and bank", values: [null, 30] },
    ]);
  });

  it("returns null without a balance sheet", () => {
    expect(auditedBalanceSheet(null)).toBeNull();
    expect(auditedBalanceSheet({ balance_sheet: { date: [] } })).toBeNull();
  });
});
