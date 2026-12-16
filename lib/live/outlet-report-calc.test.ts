import { describe, expect, it } from "vitest";
import { dayMetrics, dayTargetFor, growthPct, hourlySlots, perStaffPerDay, reachedHour, salesBefore, slotCurve } from "./outlet-report-calc";

describe("slotCurve", () => {
  it("averages each past day's share by slot, rounded to 3 decimals, skipping days with no sales", () => {
    const a = [{ h: 13, s: 100 }, { h: 15, s: 300 }, { h: 21, s: 600 }];
    const b = [{ h: 17, s: 500 }, { h: 22, s: 500 }];
    const { curve, curveDays } = slotCurve([a, undefined, [], b]);
    expect(curveDays).toBe(2);
    // 2 PM: (0.1 + 0) / 2; 4 PM: (0.4 + 0) / 2; 6 PM: (0.4 + 0.5) / 2; 8 PM same; close 1
    expect(curve).toEqual([0.05, 0.2, 0.45, 0.45, 1]);
  });

  it("is blank when no past day had sales", () => {
    expect(slotCurve([undefined, []])).toEqual({ curve: [null, null, null, null, null], curveDays: 0 });
  });
});

describe("hourlySlots", () => {
  // Malir Cantt, 3 Dec 2026, from the old app: day target 76,650 and the 3-decimal curve
  const curve = [0.037, 0.074, 0.179, 0.385, 1];
  const rows = [{ h: 15, s: 14560 }, { h: 16, s: 17059 }, { h: 21, s: 21049 }];

  it("matches the old app's slot targets, in-slot sales and differences for a finished day", () => {
    const out = hourlySlots(76650, curve, rows, 99);
    expect(out.slots.map((slot) => Math.round(slot.target || 0))).toEqual([2836, 5672, 13720, 29510, 76650]);
    expect(out.slots.map((slot) => slot.actual)).toEqual([0, 14560, 31619, 31619, 52668]);
    expect(out.slots.map((slot) => slot.gain)).toEqual([0, 14560, 17059, 0, 21049]);
    expect(Math.round(out.slots[2].diff || 0)).toBe(17899);
    expect(Math.round(out.slots[3].diff || 0)).toBe(2109);
    expect(out.ach).toBeCloseTo((52668 / 76650) * 100, 6);
    expect(out.remaining).toBe(76650 - 52668);
  });

  it("leaves slots that have not come yet pending, and measures achievement at the last reached slot", () => {
    const out = hourlySlots(76650, curve, rows, 20.5);
    expect(out.slots.map((slot) => slot.reached)).toEqual([true, true, true, true, false]);
    expect(out.slots[4].diff).toBeNull();
    expect(out.ach).toBeCloseTo((31619 / 76650) * 100, 6);
  });

  it("has no target without a day target", () => {
    const out = hourlySlots(null, curve, rows, 99);
    expect(out.slots.every((slot) => slot.target == null && slot.diff == null)).toBe(true);
    expect(out.ach).toBeNull();
    expect(out.remaining).toBeNull();
  });
});

describe("reachedHour", () => {
  it("counts a past day as complete and a future day as not started", () => {
    expect(reachedHour("2026-12-03", "2026-12-04", "2026-12-04 13:00")).toBe(99);
    expect(reachedHour("2026-12-05", "2026-12-04", "2026-12-04 13:00")).toBe(0);
    expect(reachedHour("2026-12-04", "2026-12-04", "2026-12-04 13:30")).toBe(13.5);
  });
});

describe("dayTargetFor", () => {
  it("spreads the month target by weekday weights and rounds to the rupee", () => {
    const equal = [1, 1, 1, 1, 1, 1, 1];
    expect(dayTargetFor(3100, equal, "2026-12-03")).toBe(100);
    const sundays = [1, 0, 0, 0, 0, 0, 0];
    // December 2026 has 4 Sundays
    expect(dayTargetFor(4000, sundays, "2026-12-06")).toBe(1000);
    expect(dayTargetFor(4000, sundays, "2026-12-07")).toBe(0);
    expect(dayTargetFor(0, equal, "2026-12-03")).toBeNull();
  });
});

describe("day-wise and KPI sums", () => {
  it("works out growth, blank when the comparison is zero or missing", () => {
    expect(growthPct(163141, 133378)).toBeCloseTo(22.31, 2);
    expect(growthPct(16, 23)).toBeCloseTo(-30.43, 2);
    expect(growthPct(5, 0)).toBeNull();
    expect(growthPct(null, 5)).toBeNull();
  });

  it("uses paid pieces for pieces per bill, with free pieces only in the second figure", () => {
    const m = dayMetrics({ s: 163141, b: 16, pu: 39, fu: 5 });
    expect(m.atv).toBeCloseTo(10196.31, 2);
    expect(m.upt).toBeCloseTo(2.4375, 4);
    expect(m.uptFree).toBeCloseTo(2.75, 4);
    expect(dayMetrics({ s: 0, b: 0, pu: 0, fu: 0 }).atv).toBeNull();
  });

  it("divides per staff per day by staff and the days with sales", () => {
    // Dolmen Mall, week 1 of November 2026 in the old app: 787,312 over 7 days and 3 staff = 37,491
    expect(Math.round(perStaffPerDay(787312, 3, 7) || 0)).toBe(37491);
    expect(perStaffPerDay(100, null, 7)).toBeNull();
    expect(perStaffPerDay(100, 3, 0)).toBeNull();
  });

  it("adds sales before an hour", () => {
    expect(salesBefore([{ h: 13, s: 5 }, { h: 14, s: 7 }], 14)).toBe(5);
  });
});
