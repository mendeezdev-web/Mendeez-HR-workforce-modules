import { describe, expect, it } from "vitest";
import { bridgeDoc, bridgeRows, mergeOld, saveBridge } from "@/lib/finance/gst-bridge";
import type { AuditedMonth } from "@/lib/types";

const may: AuditedMonth = { month: "2026-05", netSales: 27871451, grossProfit: 15863330, operatingProfit: null, otherIncome: null, financialCost: null, tax: null, net: 2281550, grossMargin: null, saleInclGst: 29521593, discount: 0, returns: 0, salesTax: 1650142 };

describe("gst bridge", () => {
  it("reads the old dashboard's file shape and ignores damage", () => {
    const d = bridgeDoc({ default_net_gst_ratio: 0.056, months: { "2026-05": { output: 3701562, input: 2051420, source: "Shoaib" }, bad: { output: 1 }, "2026-06": { output: -5, input: "x" } } });
    expect(Object.keys(d.months)).toEqual(["2026-05", "2026-06"]);
    expect(d.months["2026-06"]).toMatchObject({ output: 0, input: 0 });
    expect(bridgeDoc(null).default_net_gst_ratio).toBe(0.056);
  });
  it("May 2026 bridges to the audited net sales exactly", () => {
    const doc = bridgeDoc({ months: { "2026-05": { output: 3701562, input: 2051420 } } });
    const [row] = bridgeRows([may], doc, { "2026-05": 23521270 });
    expect(row.netSales).toBe(27871451);
    expect(row.check).toBe(0);
    expect(row.ledgerGap).toBe(23521270 - 27871451);
    // the ledger plus 18% GST lands within half a percent of the audited net sales
    expect(row.ledgerWithGst).toBe(Math.round(23521270 * 1.18));
    expect(Math.abs(row.gstGap as number) / 27871451).toBeLessThan(0.005);
  });
  it("uses the saved ratio for an open month, marked as an estimate, and stops once finance types the GST", () => {
    const sales = { "2026-05": 1, "2026-06": 20_000_000 };
    const typed = { "2026-05": { output: 3701562, input: 2051420 } };
    const [june, mayRow] = bridgeRows([may], bridgeDoc({ default_net_gst_ratio: 0.056, months: typed }), {}, sales);
    expect(june).toMatchObject({ month: "2026-06", saleInclGst: 20_000_000, netSales: 18_880_000, open: true, estimate: true, output: null, input: null, check: null });
    // an audited month keeps the audited sale and is never an estimate
    expect(mayRow).toMatchObject({ saleInclGst: 29521593, netSales: 27871451, check: 0, open: false, estimate: false });
    const [after] = bridgeRows([may], bridgeDoc({ months: { ...typed, "2026-06": { output: 3_000_000, input: 1_000_000 } } }), {}, sales);
    expect(after).toMatchObject({ netSales: 18_000_000, open: true, estimate: false });
    // audited, but its GST was not typed: still blank, because the accounts are the figure
    expect(bridgeRows([may], bridgeDoc(null), {}, sales).find((r) => r.month === "2026-05")).toMatchObject({ netSales: null, estimate: false });
  });
  it("leaves a month blank when a part is missing", () => {
    const rows = bridgeRows([may], bridgeDoc(null), {});
    expect(rows[0]).toMatchObject({ netSales: null, check: null, ledgerRevenue: null });
  });
  it("saves typed figures and refuses nonsense", () => {
    const r = saveBridge(bridgeDoc(null), "2026-06", "3,097,137", "1724037", "finance1", "t");
    expect(r.ok && r.doc.months["2026-06"]).toMatchObject({ output: 3097137, input: 1724037, updated_by: "finance1" });
    expect(saveBridge(bridgeDoc(null), "June", 1, 1, "f", "t")).toEqual({ ok: false, error: "month" });
    expect(saveBridge(bridgeDoc(null), "2026-13", 1, 1, "f", "t")).toEqual({ ok: false, error: "month" });
    // a blank box is not a zero
    expect(saveBridge(bridgeDoc(null), "2026-06", "", "5", "f", "t")).toEqual({ ok: false, error: "money" });
    expect(saveBridge(bridgeDoc(null), "2026-06", "0", "5", "f", "t").ok).toBe(true);
    expect(saveBridge(bridgeDoc(null), "2026-06", -1, 1, "f", "t")).toEqual({ ok: false, error: "money" });
    expect(saveBridge(bridgeDoc(null), "2026-06", "abc", 1, "f", "t")).toEqual({ ok: false, error: "money" });
  });
  it("brings across only months finance has not typed", () => {
    const mine = saveBridge(bridgeDoc(null), "2026-06", 1, 1, "f", "t");
    if (!mine.ok) throw new Error("x");
    const merged = mergeOld(mine.doc, bridgeDoc({ months: { "2026-05": { output: 9, input: 8 }, "2026-06": { output: 100, input: 100 } } }), "f", "t");
    expect(merged.added).toEqual(["2026-05"]);
    expect(merged.doc.months["2026-06"].output).toBe(1);
  });
});
