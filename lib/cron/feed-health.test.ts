import { describe, expect, it } from "vitest";
import { judgeFeeds } from "./feed-health";

const TODAY = "2026-12-04";

describe("judgeFeeds", () => {
  it("passes when both feeds have today's or yesterday's latest day", () => {
    const checks = judgeFeeds({ today: TODAY, retailMax: TODAY, ecomLatest: "2026-12-03" });
    expect(checks.every((c) => c.ok)).toBe(true);
  });
  it("fails a feed whose latest day is older than yesterday", () => {
    const checks = judgeFeeds({ today: TODAY, retailMax: "2026-12-01", ecomLatest: TODAY });
    expect(checks[0].ok).toBe(false);
    expect(checks[0].detail).toContain("2026-12-01");
    expect(checks[1].ok).toBe(true);
  });
  it("fails a feed that errored, and says why", () => {
    const checks = judgeFeeds({ today: TODAY, retailMax: null, retailError: "connection refused", ecomLatest: TODAY });
    expect(checks[0]).toEqual({ name: "Retail sales (GTech)", ok: false, detail: "could not be read (connection refused)" });
  });
  it("fails a feed that returned no days", () => {
    const checks = judgeFeeds({ today: TODAY, retailMax: TODAY, ecomLatest: null });
    expect(checks[1].ok).toBe(false);
    expect(checks[1].detail).toBe("returned no days");
  });
  it("uses the date only, so a day boundary is not a failure", () => {
    expect(judgeFeeds({ today: "2026-01-01", retailMax: "2025-12-31", ecomLatest: "2025-12-31" }).every((c) => c.ok)).toBe(true);
  });
});
