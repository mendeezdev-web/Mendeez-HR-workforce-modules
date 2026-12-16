import { describe, expect, it } from "vitest";
import { isSunday, paceAgainstTarget, salesSummary, shopsYesterday, todayDates } from "./today";

describe("todayDates", () => {
  it("runs month to date to yesterday and lines up last month's same days", () => {
    expect(todayDates("2026-12-07")).toEqual({ today: "2026-12-07", yesterday: "2026-12-06", first: "2026-12-01", dayN: 6, lmFrom: "2026-11-01", lmTo: "2026-11-06" });
  });

  it("on the 1st, takes the whole of last month", () => {
    expect(todayDates("2026-12-01")).toMatchObject({ yesterday: "2026-11-30", first: "2026-11-01", dayN: 30, lmFrom: "2026-10-01", lmTo: "2026-10-30" });
  });

  it("cuts last month at its end", () => {
    expect(todayDates("2027-03-31")).toMatchObject({ dayN: 30, lmFrom: "2027-02-01", lmTo: "2027-02-28" });
  });
});

describe("salesSummary", () => {
  const d = todayDates("2026-12-07");
  const rows = [
    { d: "2026-12-06", ch: "retail" as const, bills: 10, sales: 1000 },
    { d: "2026-12-06", ch: "ecom" as const, bills: 5, sales: 500 },
    { d: "2026-12-02", ch: "retail" as const, bills: 3, sales: 300 },
    { d: "2026-11-03", ch: "retail" as const, bills: 9, sales: 1200 },
    { d: "2026-11-20", ch: "retail" as const, bills: 9, sales: 9999 },
  ];
  it("splits yesterday and month to date by channel and compares with the same days last month", () => {
    const s = salesSummary(rows, d);
    expect(s.yesterday).toEqual({ total: 1500, retail: 1000, ecom: 500, bills: 15 });
    expect(s.mtd.total).toBe(1800);
    expect(s.lastMonth.total).toBe(1200);
    expect(s.vsLastMonthPct).toBe(150);
  });
});

describe("paceAgainstTarget", () => {
  it("pro-rates the target to the days gone", () => {
    expect(paceAgainstTarget(300, 3000, 6, 30)).toEqual({ pct: 50, proRata: 600 });
  });
  it("gives no percentage without a target", () => {
    expect(paceAgainstTarget(300, 0, 6, 30).pct).toBeNull();
    expect(paceAgainstTarget(300, 3000, 6, 0).pct).toBeNull();
  });
});

describe("shopsYesterday", () => {
  const day = (filed: boolean, cash: number, card: number, dep: number, settle: number) => ({
    d: "2026-12-05", pos: { net: cash + card, cash, card }, dsr: { filed, dep, terminals: [{ settle }] },
  });
  it("flags what the report is missing and puts flagged shops first", () => {
    const rows = shopsYesterday(
      [
        { code: "A", name: "A", days: [day(true, 1000, 500, 1000, 500)] },
        { code: "B", name: "B", days: [day(false, 100, 0, 0, 0)] },
        { code: "C", name: "C", days: [day(true, 2000, 800, 0, 0)] },
        { code: "D", name: "D", days: [] },
      ],
      "2026-12-05",
    );
    expect(rows.map((r) => [r.code, r.flags])).toEqual([
      ["C", ["nothing banked", "no card settlement"]],
      ["B", ["not filed"]],
      ["A", []],
    ]);
  });
});

describe("shopsYesterday on a Sunday and for a closed shop", () => {
  const day = (d: string, filed: boolean, cash: number) => ({ d, pos: { net: cash, cash, card: 0 }, dsr: { filed, dep: 0, terminals: [] } });
  it("does not flag unbanked cash on a Sunday", () => {
    expect(isSunday("2026-12-06")).toBe(true);
    expect(shopsYesterday([{ code: "A", name: "A", days: [day("2026-12-06", true, 500)] }], "2026-12-06")[0].flags).toEqual([]);
    expect(shopsYesterday([{ code: "A", name: "A", days: [day("2026-12-05", true, 500)] }], "2026-12-05")[0].flags).toEqual(["nothing banked"]);
  });
  it("does not flag a shop with no sales and no report", () => {
    expect(shopsYesterday([{ code: "A", name: "A", days: [day("2026-12-05", false, 0)] }], "2026-12-05")[0].flags).toEqual([]);
  });
});
