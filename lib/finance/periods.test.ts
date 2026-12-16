import { describe, expect, it } from "vitest";
import { isPeriodKey, periodRange, pktToday } from "./periods";

// 2026-12-07 10:00 in Karachi is 05:00 UTC.
const NOW = new Date("2026-12-07T05:00:00Z");

describe("pktToday", () => {
  it("uses the Karachi date, not the UTC date", () => {
    expect(pktToday(new Date("2026-12-06T20:30:00Z"))).toBe("2026-12-07");
    expect(pktToday(new Date("2026-12-06T18:30:00Z"))).toBe("2026-12-06");
  });
});

describe("periodRange", () => {
  it("ends every rolling period yesterday", () => {
    expect(periodRange("yesterday", NOW)).toMatchObject({ start: "2026-12-06", end: "2026-12-06", empty: false });
    expect(periodRange("last7", NOW)).toMatchObject({ start: "2026-11-30", end: "2026-12-06" });
    expect(periodRange("last30", NOW)).toMatchObject({ start: "2026-11-07", end: "2026-12-06" });
  });

  it("runs month to date from the 1st to yesterday", () => {
    expect(periodRange("mtd", NOW)).toMatchObject({ start: "2026-12-01", end: "2026-12-06", empty: false });
  });

  it("marks month to date empty on the 1st", () => {
    expect(periodRange("mtd", new Date("2026-12-01T05:00:00Z")).empty).toBe(true);
  });

  it("takes the whole previous month, across a year end", () => {
    expect(periodRange("lm", NOW)).toMatchObject({ start: "2026-11-01", end: "2026-11-30" });
    expect(periodRange("lm", new Date("2027-01-10T05:00:00Z"))).toMatchObject({ start: "2026-12-01", end: "2026-12-31" });
  });
});

describe("isPeriodKey", () => {
  it("accepts only the known keys", () => {
    expect(isPeriodKey("mtd")).toBe(true);
    expect(isPeriodKey("today")).toBe(false);
    expect(isPeriodKey(undefined)).toBe(false);
  });
});
