import { describe, expect, it } from "vitest";
import { buildExceptions, flagOf, median, zScores } from "@/lib/finance/outliers";

const person = (name: string, discount: number, returns = 10000): import("@/lib/finance/outliers").PersonSales => ({ name, code: name, store: "S", gross: 1_000_000, discount, returns, bills: 50 });

describe("outliers", () => {
  it("median and z scores follow the old script", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    const { z } = zScores([5, 6, 7, 6, 30]);
    expect(z[4]).toBeGreaterThan(3);
    expect(zScores([5, 5, 5]).z).toEqual([0, 0, 0]);
    expect([flagOf(1.9), flagOf(2), flagOf(3)]).toEqual(["ok", "watch", "high"]);
  });
  it("flags the one person who discounts far above the rest, and leaves out small sellers", () => {
    const people = [person("A", 60000), person("B", 65000), person("C", 70000), person("D", 62000), person("E", 68000), person("X", 260000), { ...person("tiny", 99999), gross: 10000 }];
    const out = buildExceptions(people, []);
    expect(out.discount.map((x) => x.name)).toEqual(["X"]);
    expect(out.discount[0].flag).toBe("high");
    expect(out.people).toBe(6);
    expect(out.returns).toEqual([]);
  });
  it("flags a shop whose returns are far above the other shops", () => {
    const shops = [100, 110, 105, 95, 100, 400].map((r, i) => ({ code: `L${i}`, name: `Shop ${i}`, gross: 1_000_000, returns: r * 1000 }));
    const out = buildExceptions([], shops);
    expect(out.shopReturns.map((x) => x.name)).toEqual(["Shop 5"]);
  });
});
