import { describe, expect, it } from "vitest";
import { crossCheck, effectivePct, isSpecialType, normBill, phoneKey, problemRows, type GBill } from "@/lib/special-discount-check";
import type { SdEntry } from "@/lib/special-discount";

const TODAY = "2026-12-19";

const entry = (o: Partial<SdEntry> = {}): SdEntry => ({
  id: "SD-1", shop: "00100010004", date: "2026-12-10", customer: "Ayaan", phone: "0325 6631580", bill: "SMAT-101226-0007", pct: 25, amount: 1000, category: "vip",
  reason: "VIP customer", approval_text: "approved by the CEO", approval_slip: "", by: "shop", at: "2026-12-10 12:00", review: null, ...o,
});
const bill = (o: Partial<GBill> = {}): GBill => ({ bill: "SMAT-101226-0007", shop: "00100010004", date: "2026-12-10", gross: 4000, disc: 1000, manual: 0, customer: "Ayaan", phone: "03256631580", dtype: "No Discount", ...o });

describe("helpers", () => {
  it("compares bill numbers without spaces or case, and phones by their last ten digits", () => {
    expect(normBill(" smat-101226-0007 ")).toBe("SMAT-101226-0007");
    expect(phoneKey("+92 325 6631580")).toBe("3256631580");
    expect(phoneKey("123")).toBe("");
  });
  it("works out the effective discount from the sale lines", () => {
    expect(effectivePct({ gross: 4000, disc: 1000 })).toBe(25);
    expect(effectivePct({ gross: 0, disc: 0 })).toBe(0);
  });
  it("treats the usual types as ordinary and anything else, or the manual field, as special", () => {
    for (const t of ["No Discount", "Buy 2 Get 1 Free", "Buy 1 Get 1 Free", "On Amount Get 1 Item Free", "Voucher Discount", "Voucher Discount Amount", "Credit Card Discount", ""]) expect(isSpecialType({ dtype: t, manual: 0 })).toBe(false);
    for (const t of ["Other", "Special Promotions", "Relative", "Group Discount", "Staff Discount"]) expect(isSpecialType({ dtype: t, manual: 0 })).toBe(true);
    expect(isSpecialType({ dtype: "No Discount", manual: 25 })).toBe(true);
  });
});

describe("log entries against GTech", () => {
  it("is a match when the bill is there at the same shop with about the same discount", () => {
    const [row] = crossCheck([entry()], [], [bill()], TODAY).logged;
    expect(row.status).toBe("match");
  });

  it("waits for a recent entry whose bill is not in GTech yet, and reports an older one", () => {
    expect(crossCheck([entry({ date: "2026-12-18" })], [], [], TODAY).logged[0].status).toBe("waiting");
    expect(crossCheck([entry({ date: "2026-12-10" })], [], [], TODAY).logged[0].status).toBe("not_found");
  });

  it("reports the same number at another shop", () => {
    expect(crossCheck([entry()], [], [bill({ shop: "00100010003" })], TODAY).logged[0].status).toBe("wrong_shop");
  });

  it("reports a percent or an amount that does not fit", () => {
    const pct = crossCheck([entry()], [], [bill({ disc: 400 })], TODAY).logged[0];
    expect(pct.status).toBe("differs");
    expect(pct.note).toContain("10% off");
    const amount = crossCheck([entry({ amount: 2500 })], [], [bill()], TODAY).logged[0];
    expect(amount.status).toBe("differs");
    expect(amount.note).toContain("Rs 1000");
  });

  it("allows a small difference", () => {
    expect(crossCheck([entry()], [], [bill({ disc: 1060 })], TODAY).logged[0].status).toBe("match");
  });

  it("lists only the rows to look at", () => {
    const rows = crossCheck([entry(), entry({ id: "SD-2", bill: "X-1", date: "2026-12-01" })], [], [bill()], TODAY).logged;
    expect(problemRows(rows).map((r) => r.entry.id)).toEqual(["SD-2"]);
  });
});

describe("GTech bills against the log", () => {
  const other = bill({ bill: "SMAT-081126-0010", date: "2026-12-12", dtype: "Special Promotions", phone: "03001112222", customer: "Someone" });

  it("lists a special-type bill with no log entry", () => {
    expect(crossCheck([], [other], [], TODAY).unlogged.map((b) => b.bill)).toEqual(["SMAT-081126-0010"]);
  });

  it("does not list a bill the log has by number", () => {
    expect(crossCheck([entry({ bill: "smat-081126-0010" })], [other], [], TODAY).unlogged).toEqual([]);
  });

  it("does not list a bill the log has under a paper number: same shop, same phone, same or next day", () => {
    const e = entry({ bill: "PAPER-7", phone: "0300 1112222", date: "2026-12-13" });
    expect(crossCheck([e], [other], [], TODAY).unlogged).toEqual([]);
    expect(crossCheck([entry({ bill: "PAPER-7", phone: "0300 1112222", date: "2026-12-16" })], [other], [], TODAY).unlogged).toHaveLength(1);
    expect(crossCheck([entry({ bill: "PAPER-7", phone: "0300 1112222", date: "2026-12-13", shop: "00100010003" })], [other], [], TODAY).unlogged).toHaveLength(1);
  });

  it("ignores bills of the usual types and lists the manual-field ones", () => {
    const usual = bill({ bill: "A", dtype: "Buy 2 Get 1 Free" });
    const manual = bill({ bill: "B", dtype: "No Discount", manual: 25 });
    expect(crossCheck([], [usual, manual], [], TODAY).unlogged.map((b) => b.bill)).toEqual(["B"]);
  });

  it("puts the newest first", () => {
    const a = bill({ bill: "A", date: "2026-12-01", dtype: "Other" });
    const b = bill({ bill: "B", date: "2026-12-15", dtype: "Other" });
    expect(crossCheck([], [a, b], [], TODAY).unlogged.map((x) => x.bill)).toEqual(["B", "A"]);
  });
});
