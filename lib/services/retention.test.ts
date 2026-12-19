import { describe, expect, it } from "vitest";
import { retentionCutoff, retentionDays } from "@/lib/services/retention";

describe("activity retention", () => {
  it("defaults to 90 days and accepts a number or 0", () => {
    expect(retentionDays(undefined)).toBe(90);
    expect(retentionDays("")).toBe(90);
    expect(retentionDays("30")).toBe(30);
    expect(retentionDays("0")).toBe(0);
    expect(retentionDays("nonsense")).toBe(90);
    expect(retentionDays("-5")).toBe(90);
  });
  it("works out the cut-off, or none when off", () => {
    const now = Date.parse("2026-12-18T00:00:00Z");
    expect(retentionCutoff(now, 90)).toBe("2026-09-19T00:00:00.000Z");
    expect(retentionCutoff(now, 0)).toBeNull();
  });
});
