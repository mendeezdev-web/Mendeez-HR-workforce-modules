import { describe, expect, it } from "vitest";
import { auditedFor, auditedMonths, planAudited } from "@/lib/finance-audited";
import { closedMonthsSheet, oldClosedMonths } from "@/lib/finance/old-closed-months";

const by = (v: number | null) => ({ by_month: { "2026-06": v } });
const july = { net_sales: 900, variable_cost: 300, margin: 600, foh: 50, gross_profit: 550, ebit: 120, finance_cost: 15, tax: 5, net_profit: 100, admin: 80, marketing: 70, selling: 280 };
const book = {
  fy2526: { company: { sale_incl_gst: by(1000), net_sales: by(950), gross_profit: by(500), operating_expenses: by(420), returns: by(33), net_profit: by(60) } },
  fy2627_months_shoaib: { "2026-07": { ...july, _closed: true }, "2026-08": { ...july }, note: undefined },
};

describe("the closed months of the old dashboard", () => {
  it("takes the months marked closed, and works out the operating profit only from two figures of the file", () => {
    expect(oldClosedMonths(book)).toEqual([
      { month: "2026-06", net_sales: 950, gross_profit: 500, operating_profit: 80, net: 60 },
      { month: "2026-07", net_sales: 900, material: 300, contribution: 600, cogs_overhead: 50, gross_profit: 550, admin: 80, selling: 280, marketing: 70, operating_profit: 120, financial_cost: 15, tax: 5, net: 100 },
    ]);
  });
  it("leaves out a month without its main figures, and reads nothing from another kind of file", () => {
    expect(oldClosedMonths({ fy2526: { company: { net_profit: by(60), net_sales: by(null) } } })).toEqual([]);
    for (const x of [null, [], "x", {}]) expect(oldClosedMonths(x)).toEqual([]);
  });
  it("passes the check of the import page: the months are added, the stored one stays, and what is not known is blank", () => {
    const stored = { monthly: { month: ["2026-05"], net_sales: [1], gross_profit: [1], operating_profit: [1], net: [1], returns: [7] } };
    const res = planAudited(stored, closedMonthsSheet(oldClosedMonths(book)), "sheet");
    if (!res.ok) throw new Error(res.error);
    expect(res.plan).toMatchObject({ added: ["2026-06", "2026-07"], changed: [], dropped: [] });
    const rows = auditedMonths(res.doc);
    expect(auditedFor(rows, "2026-05")).toMatchObject({ net: 1, returns: 7 });
    expect(auditedFor(rows, "2026-06")).toMatchObject({ net: 60, tax: null, returns: null });
    expect(auditedFor(rows, "2026-07")).toMatchObject({ net: 100, tax: 5 });
  });
});
