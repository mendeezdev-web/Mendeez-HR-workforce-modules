import { describe, expect, it } from "vitest";
import { closedMonths, fyMonths, fyOf, isFy, lastClosed } from "@/lib/finance/fiscal";

describe("financial year", () => {
  it("runs July to June", () => {
    expect(fyOf("2026-07")).toBe("2026-27");
    expect(fyOf("2026-12")).toBe("2026-27");
    expect(fyOf("2027-06")).toBe("2026-27");
    expect(fyOf("2026-06")).toBe("2025-26");
    expect(fyMonths("2026-27")[0]).toBe("2026-07");
    expect(fyMonths("2026-27")[11]).toBe("2027-06");
    expect(fyMonths("2026-27")).toHaveLength(12);
  });
  it("lists the finished months only, and the last few for the picker", () => {
    expect(closedMonths("2026-27", "2026-12")).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(closedMonths("2025-26", "2026-12")).toHaveLength(12);
    expect(lastClosed("2026-02", 3)).toEqual(["2026-01", "2025-12", "2025-11"]);
  });
  it("accepts only a real year label", () => {
    expect(isFy("2026-27")).toBe(true);
    expect(isFy("2026-28")).toBe(false);
    expect(isFy("x")).toBe(false);
  });
});
