import { describe, expect, it } from "vitest";
import { agingReport, bucketOf } from "./vendor-aging";
import type { VendorAgingData } from "@/lib/types";

const bill = (no: string, date: string, amount: number, vendor = "V1") => ({ vendor, no, date, posted: date, amount });
const data = (over: Partial<VendorAgingData> = {}): VendorAgingData => ({
  vendors: [{ code: "V1", name: "One", inactive: false }], openings: [], bills: [], credits: [], generated: "", ...over,
});

describe("bucketOf", () => {
  it("puts each edge day in the right bucket", () => {
    expect([0, 20, 21, 30, 31, 50, 51, 60, 61, 80, 81, 90, 91, 100, 101, 120, 121].map(bucketOf))
      .toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8]);
  });
});

describe("agingReport", () => {
  it("matches the balance to the newest bills first", () => {
    const r = agingReport(data({
      bills: [bill("PBD-1", "2026-09-01", 500), bill("PBD-2", "2026-12-10", 300), bill("PBD-3", "2026-11-20", 400)],
      credits: [{ vendor: "V1", date: "2026-12-15", amount: 600 }],
    }), "2026-12-22");
    expect(r.rows[0].payable).toBe(600);
    expect(r.rows[0].invoices.map((i) => [i.no, i.allocated])).toEqual([["PBD-2", 300], ["PBD-3", 300]]);
    expect(r.rows[0].buckets).toEqual([300, 0, 300, 0, 0, 0, 0, 0, 0]);
  });

  it("puts what no bill covers in 120+, and the buckets add up to the payable", () => {
    const r = agingReport(data({ openings: [{ vendor: "V1", amount: 1000 }], bills: [bill("PID-1", "2026-12-01", 200)] }), "2026-12-22");
    expect(r.rows[0]).toMatchObject({ payable: 1200, unallocated: 1000 });
    expect(r.rows[0].buckets.reduce((a, b) => a + b, 0)).toBe(1200);
    expect(r.rows[0].buckets[8]).toBe(1000);
  });

  it("does not count bills and payments that are already in the opening balance", () => {
    const r = agingReport(data({
      openings: [{ vendor: "V1", amount: 100 }],
      bills: [bill("PBF-1", "2022-06-01", 900)],
      credits: [{ vendor: "V1", date: "2022-07-01", amount: 50 }],
    }), "2026-12-22");
    expect(r.total).toBe(100);
  });

  it("leaves out settled and overpaid vendors, and anything after the as-of date", () => {
    const d = data({ bills: [bill("PBS-1", "2026-12-01", 100)], credits: [{ vendor: "V1", date: "2026-12-10", amount: 150 }] });
    expect(agingReport(d, "2026-12-22").rows).toEqual([]);
    expect(agingReport(d, "2026-12-05").total).toBe(100);
  });

  it("keeps an inactive vendor on the list while it is owed, marked, and drops it once it is settled", () => {
    const d = data({
      vendors: [{ code: "V1", name: "One", inactive: false }, { code: "V2", name: "Two", inactive: true }, { code: "V3", name: "Three", inactive: true }],
      bills: [bill("PBS-1", "2026-12-01", 100), bill("PBS-2", "2026-12-01", 70, "V2"), bill("PBS-3", "2026-12-01", 5, "V3")],
      credits: [{ vendor: "V3", date: "2026-12-02", amount: 5 }],
    });
    const r = agingReport(d, "2026-12-22");
    expect(r.rows.map((x) => [x.code, x.payable, x.inactive])).toEqual([["V1", 100, false], ["V2", 70, true]]);
    expect(r.total).toBe(170);
    expect(agingReport(d, "2026-12-22", "V2").rows.map((x) => x.code)).toEqual(["V2"]);
  });
});
