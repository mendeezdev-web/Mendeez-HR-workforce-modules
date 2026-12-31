import { describe, expect, it } from "vitest";
import type { TargetsDoc } from "@/lib/types";
import { applyPlan, approveMonthAsSet, decisionRecord, dropProposal, planOfMonth, planOfProposal, proposalPrint, supersede, validatePlan, planRetailTotal, withdrawDecision } from "./plan";

const MAP = { A: "Dolmen Mall", B: "Ocean Mall", E: "Ecom" };
const RECS = { period: "2027-01", stores: { A: 3_000_000, B: 2_000_000 }, ecom: 4_000_000 };

function doc(): TargetsDoc {
  return {
    store_map: MAP,
    months: {
      "2026-11": { status: "active", approved: true, retail: { total: 100, stores: [{ code: "A", target: 100, staff: [{ code: "x", name: "X", t100: 60 }, { code: "y", name: "Y", t100: 40 }] }] } },
      "2026-12": { status: "proposed", approved: true, retail: { total: 0, stores: [] } },
    },
  };
}

describe("validatePlan", () => {
  it("takes the recommendations from the projection, not the form", () => {
    const r = validatePlan({ period: "2027-01", tier: "rec", stores: { A: "2,900,000", B: "2000000" }, ecom: "3,500,000" }, RECS, MAP);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.stores.A).toEqual({ recommended: 3_000_000, decided: 2_900_000 });
    expect(r.value.ecom).toEqual({ recommended: 4_000_000, decided: 3_500_000 });
    expect(planRetailTotal(r.value)).toBe(4_900_000);
  });
  it("refuses a month other than the projection's proposal", () => {
    expect(validatePlan({ period: "2027-02", tier: "rec", stores: { A: "1" }, ecom: null }, RECS, MAP)).toEqual({ ok: false, error: "period" });
  });
  it("refuses an unknown tier, an unknown shop, and an empty or zero target", () => {
    expect(validatePlan({ period: "2027-01", tier: "max", stores: { A: "1" }, ecom: null }, RECS, MAP)).toEqual({ ok: false, error: "tier" });
    expect(validatePlan({ period: "2027-01", tier: "rec", stores: { Z: "1" }, ecom: null }, RECS, MAP)).toEqual({ ok: false, error: "store:Z" });
    expect(validatePlan({ period: "2027-01", tier: "rec", stores: { A: "0" }, ecom: null }, RECS, MAP)).toEqual({ ok: false, error: "amount:A" });
    expect(validatePlan({ period: "2027-01", tier: "rec", stores: {}, ecom: null }, RECS, MAP)).toEqual({ ok: false, error: "empty" });
  });
  it("leaves e-com alone when the field is blank", () => {
    const r = validatePlan({ period: "2027-01", tier: "low", stores: { A: "1" }, ecom: "  " }, RECS, MAP);
    expect(r.ok && r.value.ecom).toBeNull();
  });
});

describe("applyPlan", () => {
  const plan = () => {
    const r = validatePlan({ period: "2027-01", tier: "rec", stores: { A: "3100000", B: "1900000" }, ecom: "4000000" }, RECS, MAP);
    if (!r.ok) throw new Error("fixture");
    return r.value;
  };

  it("stores a future month as proposed and does not close the current one", () => {
    const next = applyPlan(doc(), plan(), { caller: "ceo", now: "2026-12-16 10:00", nowMonth: "2026-12", approver: true });
    const jan = (next.months as any)["2027-01"];
    expect(jan.status).toBe("proposed");
    expect(jan.approved).toBe(true);
    expect(jan.retail.total).toBe(5_000_000);
    expect(jan.ecom.target).toBe(4_000_000);
    expect((next.months as any)["2026-11"].status).toBe("active");
  });

  it("activates the current month and closes the previous active one", () => {
    const next = applyPlan(doc(), { ...plan(), period: "2026-12" }, { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true });
    expect((next.months as any)["2026-12"].status).toBe("active");
    expect((next.months as any)["2026-11"].status).toBe("closed");
  });

  it("records a change to a shop's target and keeps the earlier number", () => {
    const next = applyPlan(
      { ...doc(), months: { ...doc().months, "2027-01": { status: "proposed", approved: true, retail: { total: 0, stores: [{ code: "A", target: 2_500_000 }] } } } },
      plan(),
      { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true },
    );
    const row = ((next.months as any)["2027-01"].retail.stores as any[]).find((s) => s.code === "A");
    expect(row.target).toBe(3_100_000);
    expect(row.changes).toEqual([{ prev: 2_500_000, at: "x", by: "ceo" }]);
  });

  it("carries the staff split forward from the last month that has one, scaled, and marks it pending", () => {
    const next = applyPlan(doc(), plan(), { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true });
    const row = ((next.months as any)["2027-01"].retail.stores as any[]).find((s) => s.code === "A");
    expect(row.split_pending).toBe(true);
    expect(row.split_by).toBe("carried forward from 2026-11");
    expect(row.staff.map((s: any) => s.t100)).toEqual([1_860_000, 1_240_000]);
  });

  it("gives the last person the odd rupee, so the carried split adds up to the shop target", () => {
    const three = doc();
    three.months!["2026-11"] = { status: "active", approved: true, retail: { total: 90, stores: [{ code: "A", target: 90, staff: ["x", "y", "z"].map((code) => ({ code, name: code, t100: 30 })) }] } } as any;
    const next = applyPlan(three, { ...plan(), stores: { A: { recommended: null, decided: 3_200_000 } } }, { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true });
    const row = ((next.months as any)["2027-01"].retail.stores as any[]).find((s) => s.code === "A");
    expect(row.staff.map((s: any) => s.t100)).toEqual([1_066_667, 1_066_667, 1_066_666]);
  });

  it("refuses a shop code that is not in the store list, and writes nothing", () => {
    const bad = { ...plan(), stores: { ...plan().stores, Q: { recommended: null, decided: 1 } } };
    expect(() => applyPlan(doc(), bad, { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true })).toThrow(/not a store code/);
  });

  it("does not change the document it was given", () => {
    const original = doc();
    applyPlan(original, plan(), { caller: "ceo", now: "x", nowMonth: "2026-12", approver: true });
    expect((original.months as any)["2027-01"]).toBeUndefined();
  });
});

describe("decisionRecord and supersede", () => {
  it("records the chosen number beside the suggested one", () => {
    const r = validatePlan({ period: "2027-01", tier: "rec", stores: { A: "2700000" }, ecom: null }, RECS, MAP);
    if (!r.ok) throw new Error("fixture");
    const rec = decisionRecord(r.value, 5_000_000, { by: "ceo", at: "t", note: " hold back " });
    expect(rec.id).toBe("plan:2027-01");
    expect(rec.recommended).toBe(5_000_000);
    expect(rec.decided).toBe(2_700_000);
    expect(rec.delta_pct).toBe(-46);
    expect(rec.note).toBe("hold back");
  });
  it("marks an earlier decision for the same month as superseded, and keeps it", () => {
    const list = [{ id: "plan:2027-01", superseded_at: undefined as string | undefined }, { id: "plan:2026-12" }];
    const after = supersede(list, "plan:2027-01", "now");
    expect(after[0].superseded_at).toBe("now");
    expect(after[1].superseded_at).toBeUndefined();
    expect(after).toHaveLength(2);
  });
});

describe("withdrawDecision", () => {
  type Rec = { id: string; superseded_at?: string; withdrawn_at?: string; note?: string };
  const log: Rec[] = [
    { id: "plan:2027-01", superseded_at: "old" },
    { id: "plan:2027-01" },
    { id: "plan:2026-12" },
  ];

  it("marks only the current decision for the month, and keeps it in the log", () => {
    const r = withdrawDecision(log, { id: "plan:2027-01", by: "ceo@x", at: "t1", note: " not agreed " });
    expect(r.found).toBe(true);
    expect(r.list).toHaveLength(3);
    const marked = r.list[1] as Record<string, unknown>;
    expect(marked.withdrawn_at).toBe("t1");
    expect(marked.withdrawn_by).toBe("ceo@x");
    expect(marked.withdrawn_note).toBe("not agreed");
    expect(marked.status).toBe("withdrawn");
    expect(r.list[0].withdrawn_at).toBeUndefined();
    expect(r.list[2].withdrawn_at).toBeUndefined();
  });

  it("reports not found when nothing current matches, and never withdraws twice", () => {
    expect(withdrawDecision(log, { id: "plan:2025-01", by: "a", at: "t", note: "" }).found).toBe(false);
    const once = withdrawDecision(log, { id: "plan:2027-01", by: "a", at: "t1", note: "" });
    expect(withdrawDecision(once.list, { id: "plan:2027-01", by: "a", at: "t2", note: "" }).found).toBe(false);
  });
});

describe("targets typed by somebody other than Ata", () => {
  const typed = (period: string, stores: Record<string, number>, ecom: number | null = null) => ({
    period,
    tier: "custom" as const,
    stores: Object.fromEntries(Object.entries(stores).map(([c, v]) => [c, { recommended: null, decided: v }])),
    ecom: ecom == null ? null : { recommended: null, decided: ecom },
  });
  const by = { caller: "retail-head", now: "2026-12-17 09:00", nowMonth: "2026-12", source: "typed on the targets screen", reason: "New shop front" };
  const ata = { caller: "ceo", now: "2026-12-18 10:00", nowMonth: "2026-12", approver: true };
  const approved = () => applyPlan(doc(), typed("2026-12", { A: 3_000_000, B: 2_000_000 }, 4_000_000), ata);

  it("is a proposal by default: no month changes when nobody says the caller approves", () => {
    for (const month of ["2026-12", "2027-01"]) {
      const next = applyPlan(approved(), typed(month, { A: 3_500_000 }, 4_200_000), by);
      expect(next.months).toEqual(approved().months);
      expect(next.proposed![month]).toEqual({
        by: "retail-head",
        at: "2026-12-17 09:00",
        reason: "New shop front",
        source: "typed on the targets screen",
        stores: { A: { target: 3_500_000, by: "retail-head", at: "2026-12-17 09:00" } },
        ecom: { target: 4_200_000, by: "retail-head", at: "2026-12-17 09:00" },
      });
    }
  });

  it("keeps only the numbers that differ, and drops a shop typed back to its approved target", () => {
    const one = applyPlan(approved(), typed("2026-12", { A: 3_500_000, B: 2_000_000 }, 4_000_000), by);
    expect(Object.keys(one.proposed!["2026-12"].stores)).toEqual(["A"]);
    expect(one.proposed!["2026-12"].ecom).toBeNull();
    const two = applyPlan(one, typed("2026-12", { B: 2_100_000 }), { ...by, caller: "other" });
    expect(two.proposed!["2026-12"].stores).toMatchObject({ A: { by: "retail-head" }, B: { target: 2_100_000, by: "other" } });
    const back = applyPlan(one, typed("2026-12", { A: 3_000_000 }), by);
    expect(back.proposed!["2026-12"]).toBeUndefined();
    expect(applyPlan(approved(), typed("2026-12", { A: 3_000_000 }), by)).toEqual(approved());
  });

  it("refuses a shop that is not in the store list", () => {
    expect(() => applyPlan(doc(), typed("2026-12", { Z: 1 }), by)).toThrow(/not a store code/);
  });

  it("becomes the target only when Ata's approval applies it, and is then no longer waiting", () => {
    const waiting = applyPlan(approved(), typed("2026-12", { A: 3_500_000 }), by);
    const done = applyPlan(waiting, planOfProposal("2026-12", waiting.proposed!["2026-12"]), ata);
    const dec = (done.months as any)["2026-12"];
    expect(dec.retail.total).toBe(5_500_000);
    expect(dec).toMatchObject({ approved: true, approved_by: "ceo" });
    expect(dec.retail.stores.find((x: any) => x.code === "A").changes.at(-1)).toEqual({ prev: 3_000_000, at: ata.now, by: "ceo" });
    expect(done.proposed).toEqual({});
  });

  it("Ata's own number for one shop answers that shop and leaves the others waiting", () => {
    const waiting = applyPlan(approved(), typed("2026-12", { A: 3_500_000, B: 2_500_000 }), by);
    const done = applyPlan(waiting, typed("2026-12", { A: 3_200_000 }), ata);
    expect(Object.keys(done.proposed!["2026-12"].stores)).toEqual(["B"]);
  });

  it("turning it down removes the proposal and nothing else", () => {
    const waiting = applyPlan(approved(), typed("2027-01", { A: 1 }), by);
    expect(dropProposal(waiting, "2027-01")).toEqual({ ...approved(), proposed: {} });
  });

  it("the print of a proposal changes with every number, so an approval cannot cover an unseen one", () => {
    const print = (stores: Record<string, number>, ecom: number | null) => proposalPrint(applyPlan(doc(), typed("2027-01", stores, ecom), by).proposed!["2027-01"]);
    const base = print({ A: 1, B: 3 }, 5);
    expect(print({ B: 3, A: 1 }, 5)).toBe(base);
    // the same total, other shops
    expect(print({ A: 3, B: 1 }, 5)).not.toBe(base);
    expect(print({ A: 1, B: 3 }, 6)).not.toBe(base);
    expect(print({ A: 1, B: 3 }, null)).not.toBe(base);
  });

  it("approving a month set before this rule changes no number and stamps the approver", () => {
    const old = approved();
    Object.assign((old.months as any)["2026-12"], { approved: false, set_by: "retail-head" });
    const done = approveMonthAsSet(old, "2026-12", { caller: "ceo2", now: "2026-12-17 10:00" });
    expect((done.months as any)["2026-12"]).toMatchObject({ approved: true, approved_by: "ceo2", retail: { total: 5_000_000 } });
    expect(planOfMonth(done, "2026-12").stores.A.decided).toBe(3_000_000);
    expect(() => approveMonthAsSet(doc(), "2027-05", { caller: "ceo", now: "t" })).toThrow(/no targets/);
  });
});
