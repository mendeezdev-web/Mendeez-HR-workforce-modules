import { describe, expect, it } from "vitest";
import { isMondayMorningPkt, judgeFeeds, pendingAlerts } from "./feed-health";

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

describe("isMondayMorningPkt", () => {
  // Pakistan is UTC+5 with no DST: 07:00 PKT Monday 7 Dec 2026 is 02:00 UTC that day.
  it("is true on a Monday morning in Pakistan time", () => {
    expect(isMondayMorningPkt(new Date("2026-12-07T02:00:00Z"))).toBe(true);
  });
  it("is true early on Monday PKT even though it is still Sunday in UTC", () => {
    expect(isMondayMorningPkt(new Date("2026-12-06T21:00:00Z"))).toBe(true); // 02:00 PKT Monday
  });
  it("is false on a Monday afternoon, so the heartbeat sends once", () => {
    expect(isMondayMorningPkt(new Date("2026-12-07T08:00:00Z"))).toBe(false); // 13:00 PKT
  });
  it("is false on other days", () => {
    expect(isMondayMorningPkt(new Date("2026-12-06T02:00:00Z"))).toBe(false); // Sunday morning
    expect(isMondayMorningPkt(new Date("2026-12-08T02:00:00Z"))).toBe(false); // Tuesday morning
  });
});

describe("pendingAlerts", () => {
  it("pushes each failing feed once a day", () => {
    const first = pendingAlerts(null, "2026-12-07", ["Retail"]);
    expect(first.send).toEqual(["Retail"]);
    const again = pendingAlerts(first.next, "2026-12-07", ["Retail", "E-com"]);
    expect(again.send).toEqual(["E-com"]);
    expect(again.next.sent).toEqual(["Retail", "E-com"]);
  });
  it("starts over on a new day", () => {
    expect(pendingAlerts({ date: "2026-12-06", sent: ["Retail"] }, "2026-12-07", ["Retail"]).send).toEqual(["Retail"]);
  });
  it("sends nothing when all is well", () => {
    expect(pendingAlerts(null, "2026-12-07", []).send).toEqual([]);
  });
});
