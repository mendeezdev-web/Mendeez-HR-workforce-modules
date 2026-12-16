import { describe, expect, it } from "vitest";
import type { BankDebit, BillForTotals } from "@/lib/types";
import { matchBillsToBank, transportByMonth, transportByVendor } from "./transport";

function bill(over: Partial<BillForTotals>): BillForTotals {
  return { id: "b1", month: "2026-11", vendor: "Swift", no: "1", status: "draft", total: 100, payable: 90, paidOn: "", paidAmount: null, paidRef: "", ...over };
}

describe("transportByMonth", () => {
  it("splits each month into to check, owed and paid", () => {
    const bills = [
      bill({ id: "a", status: "draft", total: 100, payable: 90 }),
      bill({ id: "b", status: "disputed", total: 50, payable: 0 }),
      bill({ id: "c", status: "verified", total: 200, payable: 180 }),
      bill({ id: "d", status: "paid", total: 300, payable: 300, paidOn: "2026-12-02", paidAmount: 295 }),
      bill({ id: "e", month: "2026-10", status: "paid", total: 70, payable: 70 }),
    ];
    const { months, all } = transportByMonth(bills, { "2026-11": 640, "2026-09": 25 });
    expect(months.map((m) => m.month)).toEqual(["2026-11", "2026-10", "2026-09"]);
    const nov = months[0];
    expect(nov).toMatchObject({ bills: 4, billed: 650, payable: 570, toCheck: 150, toCheckBills: 2, owed: 180, owedBills: 1, paid: 295, paidBills: 1, paidNoAmount: 0, logged: 640 });
    expect(months[1]).toMatchObject({ paidBills: 1, paid: 0, paidNoAmount: 1, logged: 0 });
    expect(months[2]).toMatchObject({ bills: 0, logged: 25 });
    expect(all).toMatchObject({ bills: 5, billed: 720, paid: 295, paidNoAmount: 1, logged: 665 });
  });

  it("never counts a paid bill without a recorded amount as paid money", () => {
    const { all } = transportByMonth([bill({ status: "paid", payable: 500 })], {});
    expect(all.paid).toBe(0);
    expect(all.paidNoAmount).toBe(1);
  });
});

describe("transportByVendor", () => {
  it("groups by transporter, largest billed first, and names a blank one", () => {
    const rows = transportByVendor([bill({ vendor: "A", total: 10 }), bill({ vendor: "B", total: 30 }), bill({ vendor: "A", total: 25 }), bill({ vendor: "", total: 1 })]);
    expect(rows.map((r) => [r.vendor, r.billed])).toEqual([["A", 35], ["B", 30], ["(no transporter named)", 1]]);
  });
});

describe("matchBillsToBank", () => {
  const line = (id: string, date: string, debit: number): BankDebit => ({ id, date, description: `line ${id}`, debit, account: "HBL 1234" });

  it("matches the same amount near the payment date and uses each bank line once", () => {
    const bills = [
      bill({ id: "x", status: "paid", paidOn: "2026-12-02", paidAmount: 5000 }),
      bill({ id: "y", status: "paid", paidOn: "2026-12-03", paidAmount: 5000 }),
    ];
    const m = matchBillsToBank(bills, [line("1", "2026-12-02", 5000), line("2", "2026-12-06", 5000)]);
    expect(m.get("x")).toMatchObject({ state: "matched", line: { id: "1" } });
    expect(m.get("y")).toMatchObject({ state: "matched", line: { id: "2" } });
  });

  it("takes the nearest line and ignores lines outside the window or of another amount", () => {
    const b = [bill({ id: "x", status: "paid", paidOn: "2026-12-10", paidAmount: 800 })];
    expect(matchBillsToBank(b, [line("far", "2026-12-25", 800), line("near", "2026-12-12", 800), line("off", "2026-12-10", 801)]).get("x")).toMatchObject({ line: { id: "near" } });
    expect(matchBillsToBank(b, [line("early", "2026-12-06", 800), line("late", "2026-12-21", 800)]).get("x")).toEqual({ state: "not-found" });
  });

  it("does not match a paid bill without a payment record, and leaves unpaid bills out", () => {
    const m = matchBillsToBank([bill({ id: "old", status: "paid" }), bill({ id: "v", status: "verified", paidAmount: 100, paidOn: "2026-12-01" })], [line("1", "2026-12-01", 100)]);
    expect(m.get("old")).toEqual({ state: "no-payment" });
    expect(m.has("v")).toBe(false);
  });
});
