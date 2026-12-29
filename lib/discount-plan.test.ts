import { describe, expect, it } from "vitest";
import { allowedAdvice, ladderDescending, markApplied, planFromSuggestions, sameOtherOffers, withAtaOffer } from "@/lib/discount-plan";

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
      { design: "E", reco: "60%", now: "none" },
      { design: "F", reco: "40%", now: "40%" },
    ], "x", "t");
    expect(r.b2g1).toEqual(["A"]);
    expect(r.full).toEqual(["B"]);
    // the outlet and a new percent are not the rules' to give
    expect(r.flat).toEqual({ F: "40%" });
    expect(r.applied_at).toBeNull();
  });
  it("only ever suggests full price, Buy 2 Get 1 or a hold", () => {
    const say = (offer: string, now: string) => allowedAdvice({ offer, flag: "act", why: "Old." }, now);
    expect(say("none", "B2G1")).toMatchObject({ offer: "none", ask: false });
    expect(say("B2G1", "none")).toMatchObject({ offer: "B2G1", ask: false });
    expect(say("60%", "none")).toMatchObject({ offer: "B2G1", ask: false });
    expect(say("outlet", "none")).toMatchObject({ offer: "none", ask: true, why: expect.stringContaining("ask Ata") });
    expect(say("outlet", "40%")).toMatchObject({ offer: "40%", ask: true });
    expect(say("40%", "40%")).toMatchObject({ offer: "40%", ask: false });
  });
  it("Ata's offer for a design goes in the plan, stays when the suggestions are saved again, and can be taken off", () => {
    const plan = planFromSuggestions([{ design: "A", reco: "B2G1", now: "none" }], "x", "t");
    const one = withAtaOffer({ current: { ...plan, applied_at: "t" } }, "A", "40%", "Ata", "now");
    if (!one.ok) throw new Error(one.error);
    expect(one.doc.current).toMatchObject({ b2g1: [], flat: { A: "40%" }, by_ata: { A: { offer: "40%", by: "Ata" } }, applied_at: null });
    const again = planFromSuggestions([{ design: "A", reco: "B2G1", now: "none" }], "x", "t2", one.doc.current!.by_ata);
    expect(again).toMatchObject({ b2g1: [], flat: { A: "40%" } });
    const off = withAtaOffer(one.doc, "A", "", "Ata", "later");
    expect(off.ok && off.doc.current).toMatchObject({ flat: {}, by_ata: {} });
    expect(withAtaOffer({ current: plan }, "A", "99%", "Ata", "now")).toEqual({ ok: false, error: "offer" });
    expect(sameOtherOffers({ current: plan }, one.doc)).toBe(false);
    expect(sameOtherOffers({ current: plan }, { current: { ...plan, b2g1: [] } })).toBe(true);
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
