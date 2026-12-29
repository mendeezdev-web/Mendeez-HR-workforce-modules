import { describe, expect, it } from "vitest";
import { checkInFlags, networkOf, type FlagFacts } from "@/lib/attendance-flags";

const at = (hhmm: string) => `2026-12-29T${hhmm}:00.000Z`;
const base: FlagFacts = { at: at("05:00"), lat: 24.8, lng: 67.03, acc: 20, ip: "39.50.1.1", earlier: [], refused: null, sharedWith: [] };
const kinds = (f: Partial<FlagFacts>) => checkInFlags({ ...base, ...f }).map((x) => x.k);
const before = (hhmm: string, lat: number, ip: string | null = "39.50.200.9", acc = 20) => ({ at: at(hhmm), lat, lng: 67.03, acc, ip });

describe("what is flagged on a check-in", () => {
  it("a network the person has not used; not a new address on the same one, not the first check-in ever", () => {
    expect(kinds({})).toEqual([]);
    expect(kinds({ earlier: [before("03:00", 24.8)] })).toEqual([]);
    expect(kinds({ earlier: [before("03:00", 24.8, "110.93.1.1")] })).toEqual(["network"]);
    expect(kinds({ ip: null, earlier: [before("03:00", 24.8, "110.93.1.1")] })).toEqual([]);
    expect(networkOf("::ffff:39.50.1.1")).toBe("39.50");
    expect(networkOf("2400:ADC5:1::9")).toBe("2400:adc5");
  });

  it("a jump no car could make; not a normal trip, not a small move, not a rough reading", () => {
    // 0.1 degrees of latitude is about 11 km
    expect(kinds({ earlier: [before("04:58", 24.9)] })).toEqual(["jump"]);
    expect(kinds({ earlier: [before("04:00", 24.9)] })).toEqual([]);
    expect(kinds({ earlier: [before("04:59", 24.82)] })).toEqual([]);
    expect(kinds({ earlier: [before("04:58", 24.83, "39.50.1.1", 500)] })).toEqual([]);
    // only the last reading counts, and a place where a check-in was just refused is one
    expect(kinds({ earlier: [before("04:58", 24.9), before("04:59", 24.8)] })).toEqual([]);
    expect(kinds({ refused: before("04:58", 24.9) })).toEqual(["jump"]);
  });

  it("one phone used by two people, with the other's name", () => {
    expect(checkInFlags({ ...base, sharedWith: ["Sara"] })).toEqual([{ k: "shared", note: "Same phone as Sara" }]);
  });
});
