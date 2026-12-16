import { describe, expect, it } from "vitest";
import { orderWindows } from "./ecom-report-snapshot";

// Shopify compares created_at by date in the shop's timezone and treats "<D" as including D. The ranges must therefore
// cover every Pakistan day from the start to today exactly once.
function daysCovered(ranges: string[], today: string): string[] {
  const out: string[] = [];
  for (const r of ranges) {
    const from = /created_at:>=(\S+)/.exec(r)?.[1] ?? "";
    const to = /created_at:<=(\S+)/.exec(r)?.[1] ?? today;
    for (let d = from; d <= to; d = new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10)) out.push(d);
  }
  return out;
}

describe("orderWindows", () => {
  // 10:15 UTC is 15:15 in Pakistan, same date.
  const now = Date.parse("2026-12-07T10:15:42Z");

  it("covers every day from 120 days back to today exactly once, last range open-ended", () => {
    const ranges = orderWindows(120, 8, now);
    const days = daysCovered(ranges, "2026-12-07");
    expect(days[0]).toBe("2026-08-09");
    expect(days[days.length - 1]).toBe("2026-12-07");
    expect(new Set(days).size).toBe(days.length);
    expect(days).toHaveLength(121);
    expect(ranges[ranges.length - 1]).not.toContain("<=");
    for (const r of ranges) expect(r.startsWith("test:false created_at:>=")).toBe(true);
  });

  it("uses the Pakistan date after 19:00 UTC", () => {
    const late = Date.parse("2026-12-07T20:00:00Z"); // 01:00 on 8 Dec in Pakistan
    const days = daysCovered(orderWindows(30, 8, late), "2026-12-08");
    expect(days[0]).toBe("2026-11-08");
    expect(days[days.length - 1]).toBe("2026-12-08");
    expect(new Set(days).size).toBe(31);
  });

  it("never uses the exclusive '<' that Shopify reads as inclusive", () => {
    for (const r of orderWindows(30, 8, now)) expect(r).not.toMatch(/created_at:<[^=]/);
  });
});
