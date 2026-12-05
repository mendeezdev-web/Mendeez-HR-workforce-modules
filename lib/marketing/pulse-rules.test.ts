import { describe, expect, it } from "vitest";
import { addDay, pulseFor, spanOf, type DayRow } from "./pulse-rules";

const TODAY = "2026-12-05";

describe("addDay", () => {
  it("moves across months and years", () => {
    expect(addDay("2026-12-05", -1)).toBe("2026-12-04");
    expect(addDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDay("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("spanOf", () => {
  const rows: DayRow[] = [
    { d: "2026-12-01", orders: 10, revenue: 20000 },
    { d: "2026-12-02", orders: 5, revenue: 15000 },
    { d: "2026-12-03", orders: 0, revenue: 0 },
  ];
  it("sums the days inside the range, both ends included", () => {
    expect(spanOf(rows, "2026-12-02", "2026-12-03")).toEqual({ days: 2, orders: 5, revenue: 15000, aov: 3000 });
  });
  it("gives an AOV of zero when there are no orders", () => {
    expect(spanOf(rows, "2026-12-03", "2026-12-03")).toEqual({ days: 1, orders: 0, revenue: 0, aov: 0 });
  });
  it("returns an empty span when no rows fall in the range", () => {
    expect(spanOf(rows, "2025-01-01", "2025-01-31")).toEqual({ days: 0, orders: 0, revenue: 0, aov: 0 });
  });
});

describe("pulseFor", () => {
  // Yesterday is 4 Dec. The week is 27 Nov to 3 Dec: seven days at 7,000 revenue each.
  const week: DayRow[] = [];
  for (let i = 1; i <= 7; i++) week.push({ d: addDay(TODAY, -(i + 1)), orders: 7, revenue: 7000 });
  const yesterdayRow: DayRow = { d: "2026-12-04", orders: 14, revenue: 14000 };

  it("compares yesterday with the 7-day average", () => {
    const p = pulseFor([...week, yesterdayRow], TODAY);
    expect(p.yesterday).toEqual({ days: 1, orders: 14, revenue: 14000, aov: 1000 });
    expect(p.weekAvgRevenue).toBe(7000);
    expect(p.weekAvgOrders).toBe(7);
    expect(p.deltaPct).toBe(100);
  });
  it("leaves the delta empty when there is no week to compare with", () => {
    const p = pulseFor([yesterdayRow], TODAY);
    expect(p.deltaPct).toBeNull();
  });
  it("divides the week by 7 even when a day is missing", () => {
    // Six days at 7,000 is 42,000 over the 7-day window: the average is 6,000, not 7,000.
    const p = pulseFor(week.slice(1), TODAY);
    expect(p.weekAvgRevenue).toBe(6000);
  });
});
