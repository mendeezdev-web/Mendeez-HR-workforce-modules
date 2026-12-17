import { describe, expect, it } from "vitest";
import type { MoveLine } from "@/lib/types";
import { PLAN_CHECKS, auditPlanLines, formatIssue } from "./plan-audit";

const line = (over: Partial<MoveLine> = {}): MoveLine => ({
  seq: 1, stage: "replenish", stage_order: 4, from_loc: "WH", from_name: "Warehouse", to_loc: "S1", to_name: "Shop 1", barcode: "B1", design_no: "D1", design_desc: "Shirt",
  category: "Shirts", item_name: "Shirt", colour: "Red", size: "M", units: 5, value_pkr: 0, days_at_source: 0, why: "", note: "", ...over,
});
const ctx = (over: Record<string, unknown> = {}) => ({
  shops: new Set(["S1", "S2"]),
  held: new Map([["WH|B1", 10]]),
  capacity: new Map([["S1", 100]]),
  onHand: new Map([["S1", 50]]),
  colourSold90: new Map<string, number>(),
  nonSellable: (l: MoveLine) => /hanger|paper/i.test(l.category),
  name: (c: string) => c,
  ...over,
});
const checks = (lines: MoveLine[], c = ctx()) => auditPlanLines(lines, c as never).issues.map((i) => i.check);

describe("auditPlanLines", () => {
  it("passes a clean plan", () => {
    const r = auditPlanLines([line()], ctx() as never);
    expect(r.issues).toEqual([]);
    expect(PLAN_CHECKS.length).toBeGreaterThanOrEqual(11);
  });
  it("finds repeated lines, moves to where the stock already is, no barcode, no size and zero pieces", () => {
    expect(checks([line(), line()])).toContain("plan-duplicate-lines");
    expect(checks([line({ to_loc: "WH" })])).toContain("plan-self-transfer");
    expect(checks([line({ barcode: "" })])).toContain("plan-missing-barcode");
    expect(checks([line({ size: "" })])).toContain("plan-missing-size");
    expect(checks([line({ units: 0 })])).toContain("zero-unit-move");
  });
  it("finds a pull-back from a colour that still sells at that shop, and not one that does not", () => {
    const pull = line({ stage: "pull-back", from_loc: "S1", to_loc: "WH", barcode: "B2" });
    const sells = ctx({ held: new Map([["S1|B2", 9]]), colourSold90: new Map([["S1|D1|Red", 4]]) });
    expect(checks([pull], sells)).toContain("size-set-violation");
    expect(checks([pull], ctx({ held: new Map([["S1|B2", 9]]) }))).not.toContain("size-set-violation");
  });
  it("finds packaging in the plan and rejects or B-grade sent to a shop (not to the factory)", () => {
    expect(checks([line({ category: "Paper Bags" })])).toContain("plan-nonsellable");
    expect(checks([line({ design_no: "D1B" })])).toContain("plan-rejects-to-shop");
    expect(checks([line({ item_name: "Shirt-B" })])).toContain("plan-rejects-to-shop");
    expect(checks([line({ design_desc: "Reject lot" })])).toContain("plan-rejects-to-shop");
    expect(checks([line({ design_no: "D1B", to_loc: "FACTORY" })])).not.toContain("plan-rejects-to-shop");
  });
  it("finds a source asked for more than it holds, and ignores one outside the tracked stock", () => {
    expect(checks([line({ units: 7 }), line({ units: 7, to_loc: "S2" })])).toContain("plan-over-committed");
    expect(checks([line({ from_loc: "ELSEWHERE", units: 999 })])).not.toContain("plan-over-committed");
  });
  it("a shop sent over its ceiling is an issue; one already over that gets nothing in is only a note", () => {
    const bust = auditPlanLines([line({ units: 5 })], ctx({ onHand: new Map([["S1", 98]]), held: new Map([["WH|B1", 50]]) }) as never);
    expect(bust.issues.map((i) => i.check)).toEqual(["plan-busts-ceiling"]);
    const quiet = auditPlanLines([line({ stage: "pull-back", from_loc: "S1", to_loc: "WH", barcode: "B2", units: 3 })], ctx({ onHand: new Map([["S1", 130]]), held: new Map([["S1|B2", 9]]) }) as never);
    expect(quiet.issues).toEqual([]);
    expect(quiet.notes[0]).toMatch(/already over its ceiling \(130 on hand against 100\).*ending 27 over/);
  });
  it("formats an issue with its severity and check", () => {
    expect(formatIssue({ severity: "CRITICAL", check: "x", detail: "y" })).toBe("CRITICAL: x - y");
  });
});
