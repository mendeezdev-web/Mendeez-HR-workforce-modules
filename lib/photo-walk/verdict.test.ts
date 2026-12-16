import { describe, expect, it } from "vitest";
import type { WalkVerdict as Verdict } from "@/lib/types";
import { needsRetake, parseVerdict, rubricFor, stationScore } from "./verdict";

const good = {
  subject_ok: true,
  subject_seen: "shop front",
  usable: true,
  live: true,
  scores: { cleanliness: 4, lighting: 4, presentation: 4, order: 4 },
  issues: [],
  rechecks: [],
};

function verdict(over: Partial<Verdict> = {}): Verdict {
  return parseVerdict(JSON.stringify({ ...good, ...over })) as Verdict;
}

describe("parseVerdict", () => {
  it("reads the JSON object even when the model wraps it in text", () => {
    const v = parseVerdict("Here you go:\n```json\n" + JSON.stringify(good) + "\n```");
    expect(v?.subject_ok).toBe(true);
    expect(v?.scores.cleanliness).toBe(4);
  });

  it("returns null when there is no readable object", () => {
    expect(parseVerdict("I cannot see the picture.")).toBeNull();
    expect(parseVerdict("{ not json }")).toBeNull();
    expect(parseVerdict("")).toBeNull();
  });

  it("keeps scores within 1 to 5 and leaves missing ones null", () => {
    const v = parseVerdict(JSON.stringify({ scores: { cleanliness: 9, lighting: 0, presentation: "x" } }));
    expect(v?.scores).toEqual({ cleanliness: 5, lighting: 1, presentation: null, order: null });
  });

  it("turns an unknown severity into medium and drops issues with no text", () => {
    const v = parseVerdict(
      JSON.stringify({ issues: [{ severity: "urgent", category: "cleaning", text: "Floor wet" }, { severity: "high", text: "" }] }),
    );
    expect(v?.issues).toEqual([{ severity: "medium", category: "cleaning", text: "Floor wet" }]);
  });
});

describe("needsRetake", () => {
  it("accepts a good photo", () => {
    expect(needsRetake(verdict(), false)).toBeNull();
  });

  it("asks for a retake for a duplicate, whatever the verdict says", () => {
    expect(needsRetake(verdict(), true)).toMatch(/same picture/);
  });

  it("asks for a retake when the wrong thing is in shot, and says what it shows", () => {
    const msg = needsRetake(verdict({ subject_ok: false, subject_seen: "the counter" }), false);
    expect(msg).toContain("the counter");
  });

  it("asks for a retake when the photo is unusable or not live", () => {
    expect(needsRetake(verdict({ usable: false }), false)).toMatch(/Too dark or blurred/);
    expect(needsRetake(verdict({ live: false }), false)).toMatch(/screen or a photo/);
  });

  it("accepts with no verdict (the check did not run), so a walk never stalls", () => {
    expect(needsRetake(null, false)).toBeNull();
  });
});

describe("stationScore", () => {
  it("averages the four scores and turns 1 to 5 into 20 to 100", () => {
    expect(stationScore(verdict({ scores: { cleanliness: 5, lighting: 5, presentation: 5, order: 5 } }))).toBe(100);
    expect(stationScore(verdict({ scores: { cleanliness: 4, lighting: 4, presentation: null, order: null } }))).toBe(80);
  });

  it("is null with no verdict", () => {
    expect(stationScore(null)).toBeNull();
  });
});

describe("rubricFor", () => {
  it("mentions the reference picture only when there is one", () => {
    const withRef = rubricFor("facade", "2026-12-04", "street", "2026-12-01", []);
    const without = rubricFor("facade", "2026-12-04", "street", null, []);
    expect(withRef).toContain("reference picture");
    expect(withRef).toContain("2026-12-01");
    expect(without).not.toContain("reference picture");
  });

  it("asks for each open earlier finding to be re-checked", () => {
    const text = rubricFor("facade", "2026-12-04", "street", null, ["Broken sign light", "Cracked tile"]);
    expect(text).toContain("[1] Broken sign light");
    expect(text).toContain("[2] Cracked tile");
  });
});
