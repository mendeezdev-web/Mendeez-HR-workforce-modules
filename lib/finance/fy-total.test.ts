import { describe, expect, it } from "vitest";
import { fyTotal } from "@/lib/finance/fy-total";
import type { PlView } from "@/lib/types";

const m = (revenue: number, grossProfit: number, net: number) => ({ revenue, grossProfit, net, otherIncome: 0, costOfSales: revenue - grossProfit, opex: 0, operatingProfit: net, financialCost: 0, taxation: 0 }) as unknown as PlView;

describe("fyTotal", () => {
  it("adds months and works margin on the total", () => {
    const t = fyTotal([m(100, 40, 10), m(300, 60, 20)]);
    expect(t).toMatchObject({ revenue: 400, grossProfit: 100, net: 30, costOfSales: 300 });
    expect(t.grossMargin).toBe(25);
  });
  it("has no margin without revenue", () => {
    expect(fyTotal([]).grossMargin).toBeNull();
  });
});
