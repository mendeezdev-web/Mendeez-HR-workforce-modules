import { describe, expect, it } from "vitest";
import { addDays, isDay, monthStart } from "@/lib/services/dates";

describe("addDays", () => {
  it("moves across month and leap-year boundaries", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("monthStart", () => {
  it("returns the first day of the month shifted by the given months", () => {
    expect(monthStart("2026-03-15", 0)).toBe("2026-03-01");
    expect(monthStart("2026-03-15", -1)).toBe("2026-02-01");
    expect(monthStart("2026-01-10", -1)).toBe("2025-12-01");
  });
});

describe("isDay", () => {
  it("accepts only zero-padded YYYY-MM-DD", () => {
    expect(isDay("2026-12-03")).toBe(true);
    expect(isDay("2026-12-3")).toBe(false);
    expect(isDay("2026/12/03")).toBe(false);
    expect(isDay(undefined)).toBe(false);
  });
});
