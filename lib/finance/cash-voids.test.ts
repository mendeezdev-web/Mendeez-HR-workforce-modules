import { describe, expect, it } from "vitest";
import { monthVoids } from "@/lib/finance/cash-voids";
import type { CashDoc } from "@/lib/types";

const v = (at: string, of_date: string, of_amount: number): CashDoc => ({ id: at + of_date, store: "A", type: "void", date: of_date, at, details: { of_date, of_amount } });

describe("monthVoids", () => {
  it("counts void records made this month per shop, with their amount and the ones for an earlier month", () => {
    const stores = { A: { entries: [v("2026-12-03 10:00:00", "2026-12-02", 500), v("2026-12-09 10:00:00", "2026-11-28", 1500), v("2026-11-20 10:00:00", "2026-11-19", 900), { id: "x", store: "A", type: "expense", date: "2026-12-01" } as CashDoc] } };
    expect(monthVoids(stores, "2026-12-01", [{ code: "A", name: "Shop A" }, { code: "B", name: "Shop B" }])).toEqual([
      { name: "Shop A", count: 2, amount: 2000, late: 1 },
      { name: "Shop B", count: 0, amount: 0, late: 0 },
    ]);
  });
});
