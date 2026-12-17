import { describe, expect, it } from "vitest";
import { addDraftLine, draftsDoc, emptyDrafts, moqCheck, orderFor, otbPosition, removeDraftLine, setDraftStatus, splitSizes } from "./buy-order";

const WHO = { by: "planner@x", byName: "Planner", at: "2026-12-17 10:00:00" };
const row = { cls: "fashion", perMonth: 1000, seasonSales: 6000, pieces: 2000, onOrder: 1000 };
const sizes = [{ size: "M", pieces: 60 }, { size: "L", pieces: 40 }];
const line = (over: Record<string, unknown> = {}) => ({ supplier: "Mill A", cat: "Shirts", pcs: 100, sizes, cost_each: 500, moq_note: null, need: 100, lead: 3, cover: 2, note: "", ...over });

describe("orderFor", () => {
  it("is the sell rate times lead plus cover, less stock and what is on order", () => {
    expect(orderFor(row, 3, 2)).toEqual({ need: 5000, toOrder: 2000, over: 0 });
    expect(orderFor(row, 1, 1)).toEqual({ need: 2000, toOrder: 0, over: 1000 });
  });
  it("a winter category needs one season, whatever the lead and cover", () => {
    expect(orderFor({ ...row, cls: "winter" }, 9, 9)).toEqual({ need: 6000, toOrder: 3000, over: 0 });
  });
});

describe("moqCheck", () => {
  it("rounds to the nearest whole colours and flags when that is more than the need", () => {
    expect(moqCheck(2000, 300, 1000)).toEqual({ rounded: true, colours: 7, minOrder: 2100, extra: 100, extraMonths: 0.1 });
    expect(moqCheck(2000, 500, 1000)).toMatchObject({ rounded: false, minOrder: 2000, colours: 4 });
    expect(moqCheck(100, 300, 50)).toMatchObject({ rounded: true, colours: 1, minOrder: 300, extra: 200, extraMonths: 4 });
  });
  it("does nothing without a minimum or without a need", () => {
    expect(moqCheck(0, 300, 10).rounded).toBe(false);
    expect(moqCheck(500, 0, 10)).toMatchObject({ rounded: false, minOrder: 500 });
  });
});

describe("splitSizes", () => {
  it("gives the pieces lost to rounding to the biggest share, and keeps the total", () => {
    const out = splitSizes([{ size: "S", share: 20 }, { size: "M", share: 50 }, { size: "L", share: 30 }], 101);
    expect(out.reduce((a, s) => a + s.pieces, 0)).toBe(101);
    expect(out.find((s) => s.size === "M")?.pieces).toBe(51);
  });
  it("uses one size when there is no curve", () => {
    expect(splitSizes([], 40)).toEqual([{ size: "All", pieces: 40 }]);
  });
});

describe("drafts", () => {
  it("starts a draft for a supplier, then adds to it, and replaces a category rather than doubling it", () => {
    const a = addDraftLine(emptyDrafts(), line(), WHO);
    if (!a.ok) throw new Error(a.error);
    expect(a.id).toBe("PD-0001");
    const b = addDraftLine(a.doc, line({ cat: "Polos", pcs: 50, cost_each: 400 }), WHO);
    if (!b.ok) throw new Error(b.error);
    expect(b.id).toBe("PD-0001");
    expect(b.doc.drafts[0]).toMatchObject({ pcs: 150, cost: 70_000, status: "draft", created_by: "planner@x" });
    const c = addDraftLine(b.doc, line({ pcs: 120 }), WHO);
    if (!c.ok) throw new Error(c.error);
    expect(c.doc.drafts[0].lines.map((l) => [l.cat, l.pcs])).toEqual([["Polos", 50], ["Shirts", 120]]);
    expect(c.doc.drafts[0].pcs).toBe(170);
    const d = addDraftLine(c.doc, line({ supplier: "Mill B" }), WHO);
    expect(d.ok && d.id).toBe("PD-0002");
    expect(a.doc.drafts[0].lines).toHaveLength(1);
  });
  it("a sent draft is not added to: the next line starts a new draft", () => {
    const a = addDraftLine(emptyDrafts(), line(), WHO);
    if (!a.ok) throw new Error(a.error);
    const sent = setDraftStatus(a.doc, "PD-0001", "sent", WHO);
    if (!sent.ok) throw new Error(sent.error);
    const b = addDraftLine(sent.doc, line({ cat: "Polos" }), WHO);
    expect(b.ok && b.id).toBe("PD-0002");
  });
  it("refuses a line with no supplier, no category or no pieces", () => {
    expect(addDraftLine(emptyDrafts(), line({ supplier: " " }), WHO)).toEqual({ ok: false, error: "supplier" });
    expect(addDraftLine(emptyDrafts(), line({ cat: "" }), WHO)).toEqual({ ok: false, error: "cat" });
    expect(addDraftLine(emptyDrafts(), line({ pcs: 0 }), WHO)).toEqual({ ok: false, error: "pcs" });
    expect(addDraftLine(emptyDrafts(), line({ pcs: -4 }), WHO)).toEqual({ ok: false, error: "pcs" });
  });
  it("removing the last line cancels the draft; a sent draft cannot be edited", () => {
    const a = addDraftLine(emptyDrafts(), line(), WHO);
    if (!a.ok) throw new Error(a.error);
    expect(removeDraftLine(a.doc, "PD-0001", "Nope", WHO)).toEqual({ ok: false, error: "cat" });
    const gone = removeDraftLine(a.doc, "PD-0001", "Shirts", WHO);
    expect(gone.ok && gone.doc.drafts[0]).toMatchObject({ status: "cancelled", pcs: 0, cost: 0 });
    const sent = setDraftStatus(a.doc, "PD-0001", "sent", WHO);
    if (!sent.ok) throw new Error(sent.error);
    expect(removeDraftLine(sent.doc, "PD-0001", "Shirts", WHO)).toEqual({ ok: false, error: "locked" });
  });
  it("moves forward or cancels; received and cancelled are final", () => {
    const a = addDraftLine(emptyDrafts(), line(), WHO);
    if (!a.ok) throw new Error(a.error);
    expect(setDraftStatus(a.doc, "PD-0001", "received", WHO)).toEqual({ ok: false, error: "move" });
    expect(setDraftStatus(a.doc, "PD-0001", "later", WHO)).toEqual({ ok: false, error: "status" });
    expect(setDraftStatus(a.doc, "PD-0009", "sent", WHO)).toEqual({ ok: false, error: "draft" });
    const sent = setDraftStatus(a.doc, "PD-0001", "sent", WHO);
    if (!sent.ok) throw new Error(sent.error);
    const done = setDraftStatus(sent.doc, "PD-0001", "received", WHO);
    if (!done.ok) throw new Error(done.error);
    expect(done.doc.drafts[0]).toMatchObject({ status: "received", status_by: "planner@x" });
    expect(setDraftStatus(done.doc, "PD-0001", "cancelled", WHO)).toEqual({ ok: false, error: "move" });
  });
  it("draftsDoc fills what is missing and keeps ids moving forward", () => {
    expect(draftsDoc(null)).toEqual(emptyDrafts());
    expect(draftsDoc({ drafts: [{ id: "PD-0007" }], next_id: 2 }).next_id).toBe(8);
  });
});

describe("otbPosition", () => {
  it("counts drafted and sent orders, not received or cancelled", () => {
    const mk = (status: string, cost: number) => ({ status, cost }) as never;
    expect(otbPosition(1_000_000, [mk("draft", 300_000), mk("sent", 200_000), mk("received", 400_000), mk("cancelled", 99)])).toEqual({ ceiling: 1_000_000, committed: 500_000, open: 2, left: 500_000 });
    expect(otbPosition(null, [mk("draft", 5)])).toMatchObject({ ceiling: null, left: null, committed: 5 });
    expect(otbPosition(100, [mk("draft", 150)]).left).toBe(-50);
  });
});
