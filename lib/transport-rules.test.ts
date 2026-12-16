import { describe, expect, it } from "vitest";
import type { BillInput, BillLineRow } from "@/lib/types";
import { cleanBill, cleanRates, wholeRupees } from "./transport-rules";

const blankLine: BillLineRow = { date: "", ref: "", destination: "", amount: "", note: "" };
const goodLine: BillLineRow = { date: "2026-11-03", ref: "GP-1", destination: "Atrium Mall", amount: "1,500", note: "" };
const goodBill: BillInput = { month: "2026-11", vendor: "Abdullah", bill_no: "A-17", bill_date: "2026-11-30", total: "1500", note: "", lines: [goodLine, blankLine] };

describe("wholeRupees", () => {
  it("takes whole rupees with or without commas", () => {
    expect(wholeRupees("1,500")).toBe(1500);
    expect(wholeRupees(" 0 ")).toBe(0);
  });
  it("refuses decimals, signs, text, and amounts over a million", () => {
    expect(wholeRupees("12.5")).toBeNull();
    expect(wholeRupees("-3")).toBeNull();
    expect(wholeRupees("abc")).toBeNull();
    expect(wholeRupees("1000001")).toBeNull();
    expect(wholeRupees("")).toBeNull();
  });
});

describe("cleanRates", () => {
  it("keeps the filled rows and skips the blank ones", () => {
    const r = cleanRates([{ destination: "Atrium Mall", rate: "1200" }, { destination: "", rate: "" }, { destination: "Dolmen", rate: "1,800" }]);
    expect(r).toEqual({ ok: true, rates: [{ destination: "Atrium Mall", rate: 1200 }, { destination: "Dolmen", rate: 1800 }] });
  });
  it("accepts an empty card, so the card can be cleared", () => {
    expect(cleanRates([{ destination: "", rate: "" }])).toEqual({ ok: true, rates: [] });
  });
  it("asks for a destination when only a rate is typed", () => {
    expect(cleanRates([{ destination: "", rate: "900" }])).toEqual({ ok: false, error: "Rate row 1: say the destination." });
  });
  it("refuses a rate that is not whole rupees", () => {
    expect(cleanRates([{ destination: "Dolmen", rate: "9.5" }])).toEqual({ ok: false, error: "Rate row 1: the rate must be whole rupees, 0 or more." });
  });
  it("refuses the same destination twice, ignoring case", () => {
    const r = cleanRates([{ destination: "Dolmen", rate: "1" }, { destination: "dolmen", rate: "2" }]);
    expect(r).toEqual({ ok: false, error: "Rate row 2: dolmen is already on the card." });
  });
  it("strips angle brackets from the destination", () => {
    expect(cleanRates([{ destination: "<b>Dolmen</b>", rate: "5" }])).toEqual({ ok: true, rates: [{ destination: "bDolmen/b", rate: 5 }] });
  });
});

describe("cleanBill", () => {
  it("accepts a bill with one filled line and skips the blank one", () => {
    const r = cleanBill(goodBill);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.bill.lines).toHaveLength(1);
      expect(r.bill.lines[0]).toMatchObject({ amount: 1500, ref: "GP-1" });
      expect(r.bill.total).toBe(1500);
    }
  });
  it("uppercases the gate pass reference", () => {
    const r = cleanBill({ ...goodBill, lines: [{ ...goodLine, ref: "gp-22" }] });
    expect(r.ok && r.bill.lines[0].ref).toBe("GP-22");
  });
  it("needs a month, vendor and bill number", () => {
    expect(cleanBill({ ...goodBill, month: "2026-1" })).toEqual({ ok: false, error: "Month must be YYYY-MM." });
    expect(cleanBill({ ...goodBill, vendor: " " })).toEqual({ ok: false, error: "Say which transporter sent the bill." });
    expect(cleanBill({ ...goodBill, bill_no: "" })).toEqual({ ok: false, error: "Enter the bill number." });
  });
  it("refuses a bill date that is not a real date, and allows a blank one", () => {
    expect(cleanBill({ ...goodBill, bill_date: "2026-02-30" })).toEqual({ ok: false, error: "The bill date must be a date, or blank." });
    expect(cleanBill({ ...goodBill, bill_date: "" }).ok).toBe(true);
  });
  it("needs at least one line", () => {
    expect(cleanBill({ ...goodBill, lines: [blankLine] })).toEqual({ ok: false, error: "Add at least one bill line." });
  });
  it("refuses a line with no real date", () => {
    const r = cleanBill({ ...goodBill, lines: [{ ...goodLine, date: "03/11/2026" }] });
    expect(r).toEqual({ ok: false, error: "Line 1: the date must be a date (YYYY-MM-DD)." });
  });
  it("refuses a line with no destination and no gate pass", () => {
    const r = cleanBill({ ...goodBill, lines: [{ ...goodLine, ref: "", destination: "" }] });
    expect(r).toEqual({ ok: false, error: "Line 1: give the destination or the gate pass reference." });
  });
  it("refuses a line amount that is not whole rupees, and names the line", () => {
    const r = cleanBill({ ...goodBill, lines: [goodLine, { ...goodLine, amount: "12.50" }] });
    expect(r).toEqual({ ok: false, error: "Line 2: the amount must be whole rupees, 0 or more." });
  });
  it("refuses a bill total that is not whole rupees", () => {
    expect(cleanBill({ ...goodBill, total: "x" })).toEqual({ ok: false, error: "The bill total must be whole rupees, 0 or more." });
  });
});
