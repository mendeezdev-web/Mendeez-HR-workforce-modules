import { describe, expect, it } from "vitest";
import { mergeBillParts, monthParts, sumBillRows } from "./bill-sales";

describe("monthParts", () => {
  it("cuts the month so far into ranges, only the last one still open", () => {
    expect(monthParts(17, 4)).toEqual([
      { first: 1, last: 4, closed: true },
      { first: 5, last: 8, closed: true },
      { first: 9, last: 12, closed: true },
      { first: 13, last: 16, closed: true },
      { first: 17, last: 17, closed: false },
    ]);
  });
  it("covers every day once, with today always in an open range", () => {
    for (let today = 1; today <= 31; today++) {
      const parts = monthParts(today, 4);
      const days = parts.flatMap((p) => Array.from({ length: p.last - p.first + 1 }, (_, i) => p.first + i));
      expect(days).toEqual(Array.from({ length: today }, (_, i) => i + 1));
      expect(parts.filter((p) => !p.closed)).toHaveLength(1);
      expect(parts.at(-1)).toMatchObject({ last: today, closed: false });
    }
  });
});

describe("sumBillRows / mergeBillParts", () => {
  const a = sumBillRows([
    { LocationName: "DHA", NetSale: 100 },
    { LocationName: "DHA ", NetSale: 50 },
    { LocationName: "Emporium", NetSale: 500, Description: "GiftKarte top-up" },
    { LocationName: "Emporium", NetSale: 20 },
  ]);
  const b = sumBillRows([
    { LocationName: "Emporium", NetSale: 400 },
    { LocationName: "DHA", NetSale: -30 },
  ]);
  it("sums one range by shop and keeps GiftKarte apart", () => {
    expect(a.rows).toBe(4);
    expect(a.slices).toEqual([
      { name: "DHA", amount: 150, gift: false },
      { name: "GiftKarte", amount: 500, gift: true },
      { name: "Emporium", amount: 20, gift: false },
    ]);
  });
  it("an empty range is no rows, not an error", () => {
    expect(sumBillRows([])).toEqual({ rows: 0, slices: [] });
  });
  it("adds ranges together, biggest first, same total as one read of the whole month", () => {
    const merged = mergeBillParts([a, b, sumBillRows([])]);
    expect(merged).toEqual([
      { name: "GiftKarte", amount: 500, gift: true },
      { name: "Emporium", amount: 420, gift: false },
      { name: "DHA", amount: 120, gift: false },
    ]);
    expect(a.slices[0].amount).toBe(150); // merging does not change the parts it was given
  });
  it("refuses rows with no amount column", () => {
    expect(() => sumBillRows([{ LocationName: "DHA" }])).toThrow(/sales amount/);
  });
});
