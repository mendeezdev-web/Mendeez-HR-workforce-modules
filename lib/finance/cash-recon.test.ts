import { describe, expect, it } from "vitest";
import { shapeCashRecon } from "./cash-recon";

const row = (loc: string, collected: number, deposited: number, expenses = 0, float = 0) => ({
  loc, name: `Shop ${loc}`, cash_collected: collected, deposited, to_ho: 0, to_agency: 0, expenses, days_reported: 30, last_day: "2026-12-06", float_now: float,
});

describe("shapeCashRecon", () => {
  const { shops, totals } = shapeCashRecon([
    row("A", 100000, 90000, 5000, 3000),
    row("B", 400000, 150000, 0, 20000),
    row("C", 200000, 140000),
    row("D", 40000, 0),
  ]);

  it("flags shops the way the old feed did", () => {
    expect(Object.fromEntries(shops.map((s) => [s.code, s.flag]))).toEqual({ A: "ok", B: "investigate", C: "watch", D: "low_volume" });
  });

  it("counts expenses out of the unbanked gap", () => {
    expect(shops.find((s) => s.code === "A")).toMatchObject({ banked: 90000, unbanked: 5000, deposit_pct: 90 });
  });

  it("totals the shops and counts the ones to investigate", () => {
    expect(totals).toMatchObject({ cash_collected: 740000, banked: 380000, deposit_pct: 51.4, float_now: 23000, stores_reporting: 4, stores_investigate: 1 });
  });

  it("orders by cash collected", () => {
    expect(shops.map((s) => s.code)).toEqual(["B", "C", "A", "D"]);
  });
});
