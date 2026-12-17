import { describe, expect, it } from "vitest";
import { CLASS_CHOICES, classifyAccounts } from "@/lib/gl-classify";

const loose = new Map([["01020040010027", "Advance against marketing - UAE"], ["01010040010001", "CWIP Fixed Assets (Inventory)"]]);
const doc = { count: 1, _source: "x", accounts: { "00000101005002": { c1: "Non-Current Assets", c2: "Investments", c3: "Investments", desc: "Investments", sort: 1000, stmt: "BS" } } };

describe("classify accounts", () => {
  it("places accounts in the chosen class and keeps the rest of the document", () => {
    const r = classifyAccounts(doc, [{ code: "01020040010027", sort: 1100 }], loose, "f@x", "t");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.accounts?.["01020040010027"]).toMatchObject({ sort: 1100, stmt: "BS", c1: "Current Assets", desc: "Advance against marketing - UAE", added_by: "f@x" });
    expect(r.doc.accounts?.["00000101005002"]).toEqual(doc.accounts["00000101005002"]);
    expect(r.doc._source).toBe("x");
    expect(r.doc.count).toBe(2);
    expect(doc.count).toBe(1);   // the original is not changed
  });
  it("refuses nothing picked, an unknown class, an account not unplaced, and one already placed", () => {
    expect(classifyAccounts(doc, [], loose, "f", "t")).toEqual({ ok: false, error: "none" });
    expect(classifyAccounts(doc, [{ code: "01020040010027", sort: 1 }], loose, "f", "t")).toEqual({ ok: false, error: "section", code: "01020040010027" });
    expect(classifyAccounts(doc, [{ code: "99999999999999", sort: 1100 }], loose, "f", "t")).toEqual({ ok: false, error: "unknown", code: "99999999999999" });
    const placed = new Map([["00000101005002", "Investments"]]);
    expect(classifyAccounts(doc, [{ code: "00000101005002", sort: 1100 }], placed, "f", "t")).toEqual({ ok: false, error: "placed", code: "00000101005002" });
  });
  it("one account twice in a save is refused", () => {
    expect(classifyAccounts(doc, [{ code: "01020040010027", sort: 1100 }, { code: "01020040010027", sort: 1000 }], loose, "f", "t").ok).toBe(false);
  });
  it("offers the balance sheet classes before the P&L ones", () => {
    expect(CLASS_CHOICES[0].stmt).toBe("BS");
    expect(CLASS_CHOICES.at(-1)?.stmt).toBe("PL");
  });
});
