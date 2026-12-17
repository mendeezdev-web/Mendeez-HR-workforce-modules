import { describe, expect, it } from "vitest";
import { ladderDescending, markApplied, planFromSuggestions } from "@/lib/discount-plan";

describe("discount plan", () => {
  it("sorts the ladder from the longest cover down", () => {
    expect(ladderDescending([{ share: 6 }, { share: 24 }, { share: 12 }]).map((s) => s.share)).toEqual([24, 12, 6]);
  });
  it("saves suggestions by offer and skips quiet full-price designs", () => {
    const r = planFromSuggestions([
      { design: "A", reco: "B2G1", now: "none" },
      { design: "B", reco: "none", now: "B2G1" },
      { design: "C", reco: "none", now: "none" },
      { design: "D", reco: "outlet", now: "none" },
      { design: "E", reco: "60", now: "none" },
    ], "x", "t");
    expect(r.b2g1).toEqual(["A"]);
    expect(r.full).toEqual(["B"]);
    expect(r.flat).toEqual({ D: "outlet", E: "60" });
    expect(r.applied_at).toBeNull();
  });
  it("marks applied once, never on a missing or legacy plan", () => {
    const rec = planFromSuggestions([], "x", "t");
    const one = markApplied({ current: rec }, "me", "now");
    expect(one.ok).toBe(true);
    if (one.ok) {
      expect(one.doc.current?.applied_at).toBe("now");
      expect(markApplied(one.doc, "me", "later")).toEqual({ ok: false, error: "already" });
    }
    expect(markApplied(null, "me", "n")).toEqual({ ok: false, error: "no-plan" });
    expect(markApplied({ current: { ...rec, legacy: true } }, "me", "n")).toEqual({ ok: false, error: "legacy" });
  });
});
