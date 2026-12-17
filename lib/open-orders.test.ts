import { describe, expect, it } from "vitest";
import type { OpenOrderLine, OpenOrdersFeed, PoConfirmDoc } from "@/lib/types";
import { attestWeek, confirmDoc, confirmOrder, countedRemaining, emptyConfirmDoc, isoWeek, linkReceipt, ordersView } from "./open-orders";

const TODAY = "2026-12-17"; // a Thursday, ISO week 51
const WHO = { by: "planner@x", byName: "Planner", at: "2026-12-17 10:00:00", today: TODAY };

const line = (over: Partial<OpenOrderLine>): OpenOrderLine => ({
  po_no: "PO-1", kind: "po", po_date: "2026-12-01", age_days: 16, supplier: "Mill A", design_no: "D1", design_desc: "Shirt", category: "Shirts",
  pcs: 100, received: 0, remaining: 100, amount_pkr: 50_000, first_receipt: "", last_receipt: "", ...over,
});
const feed = (orders: OpenOrderLine[]): OpenOrdersFeed => ({ generated: "g", orders, receipts_without_po: [{ rec_no: "R-9", rec_date: "2026-12-10", supplier: "Mill A", design_no: "D9", design_desc: "", category: "", qty: 40 }], receipts_orphan_po: [] });
const answered = (po: string, status: string, extra: Record<string, unknown> = {}): PoConfirmDoc =>
  confirmDoc({ confirmations: { [po]: { status, qty_remaining: null, promised_date: null, note: "", at: "2026-12-15 09:00:00", by: "p", week: "2026-W51", ...extra } } });

describe("isoWeek", () => {
  it("labels weeks Monday to Sunday, and the year turn", () => {
    expect(isoWeek("2026-12-17")).toBe("2026-W51");
    expect(isoWeek("2026-12-14")).toBe("2026-W51");
    expect(isoWeek("2026-12-13")).toBe("2026-W50");
    expect(isoWeek("2026-10-07")).toBe("2026-W41");
    expect(isoWeek("2027-01-01")).toBe("2026-W53");
    expect(isoWeek("2027-01-04")).toBe("2027-W01");
  });
});

describe("what counts as on order", () => {
  it("counts an unanswered purchase order for 30 days and a production card for 120", () => {
    expect(countedRemaining({ remaining: 100, age_days: 30, kind: "po" }, null, 30, 120)).toMatchObject({ counted: true, remaining: 100 });
    expect(countedRemaining({ remaining: 100, age_days: 31, kind: "po" }, null, 30, 120)).toMatchObject({ counted: false, unanswered: true });
    expect(countedRemaining({ remaining: 100, age_days: 31, kind: "production" }, null, 30, 120).counted).toBe(true);
    expect(countedRemaining({ remaining: 100, age_days: 121, kind: "production" }, null, 30, 120).counted).toBe(false);
  });
  it("an answered order counts whatever its age; cancelled and closed count nothing", () => {
    expect(countedRemaining({ remaining: 100, age_days: 300, kind: "po" }, { status: "coming" }, 30, 120)).toMatchObject({ counted: true, remaining: 100 });
    expect(countedRemaining({ remaining: 100, age_days: 5, kind: "po" }, { status: "cancelled" }, 30, 120)).toMatchObject({ counted: false, remaining: 0 });
    expect(countedRemaining({ remaining: 100, age_days: 5, kind: "po" }, { status: "closed" }, 30, 120)).toMatchObject({ counted: false, remaining: 0 });
  });
  it("a reduced order counts at most the pieces planning gave", () => {
    expect(countedRemaining({ remaining: 100, age_days: 5 }, { status: "reduced", qty_remaining: 40 }, 30, 120).remaining).toBe(40);
    expect(countedRemaining({ remaining: 30, age_days: 5 }, { status: "reduced", qty_remaining: 40 }, 30, 120).remaining).toBe(30);
  });
});

describe("ordersView", () => {
  it("adds the lines of one order and puts the ones needing an answer first", () => {
    const v = ordersView(feed([line({}), line({ design_no: "D2", pcs: 50, remaining: 20, received: 30, last_receipt: "2026-12-10", category: "Polos" }), line({ po_no: "PO-2", age_days: 90 })]), answered("PO-1", "coming", { promised_date: "2026-12-30" }), 30, 120, TODAY);
    expect(v.pos.map((p) => p.po_no)).toEqual(["PO-2", "PO-1"]);
    const one = v.pos[1];
    expect(one).toMatchObject({ pcs: 150, received: 30, remaining: 120, amount_pkr: 100_000, status: "coming", needs_answer: false, counted: true, last_receipt: "2026-12-10" });
    expect(one.categories.sort()).toEqual(["Polos", "Shirts"]);
    expect(v.pos[0]).toMatchObject({ status: "unconfirmed", needs_answer: true, counted: false, flags: ["unanswered"] });
    expect(v.totals).toMatchObject({ pos: 2, remaining: 220, counted_remaining: 120, excluded_remaining: 100, need_answer: 1 });
  });
  it("asks again when the answer is from an earlier week and no future date is promised", () => {
    const old = (extra: Record<string, unknown>) => ordersView(feed([line({})]), answered("PO-1", "coming", { week: "2026-W50", at: "2026-12-08 09:00:00", ...extra }), 30, 120, TODAY).pos[0].needs_answer;
    expect(old({ promised_date: "2026-12-10" })).toBe(true);
    expect(old({ promised_date: "2026-12-28" })).toBe(false);
    expect(ordersView(feed([line({})]), answered("PO-1", "cancelled", { week: "2026-W40" }), 30, 120, TODAY).pos[0].needs_answer).toBe(false);
    expect(ordersView(feed([line({})]), answered("PO-1", "unknown"), 30, 120, TODAY).pos[0].needs_answer).toBe(true);
  });
  it("flags a promise that has passed with nothing received, and a part delivery that stalled", () => {
    const late = ordersView(feed([line({})]), answered("PO-1", "coming", { promised_date: "2026-12-10" }), 30, 120, TODAY).pos[0];
    expect(late.flags).toContain("past_promised_date");
    expect(late.needs_answer).toBe(true);
    const stalled = ordersView(feed([line({ received: 10, remaining: 90, last_receipt: "2026-10-01" })]), answered("PO-1", "coming", { promised_date: "2026-12-30" }), 30, 120, TODAY).pos[0];
    expect(stalled.flags).toEqual(["partial_stalled"]);
  });
  it("shows a receipt with its explanation", () => {
    const doc = confirmDoc({ links: { "R-9": { po_no: "PO-1", reason: "", at: "t", by: "p" } } });
    const v = ordersView(feed([line({})]), doc, 30, 120, TODAY);
    expect(v.receipts_without_po[0].link?.po_no).toBe("PO-1");
    expect(v.totals.receipts_without_po_unlinked).toBe(0);
  });
});

describe("saving an answer", () => {
  const f = feed([line({})]);
  const input = (over: Record<string, string>) => ({ po_no: "PO-1", status: "coming", qty_remaining: "", promised_date: "2026-12-30", note: "", ...over });

  it("stores the answer, who and which week, and keeps the history", () => {
    const first = confirmOrder(emptyConfirmDoc(), f, input({ note: "  called the mill  " }), WHO);
    if (!first.ok) throw new Error(first.error);
    expect(first.doc.confirmations["PO-1"]).toEqual({ status: "coming", qty_remaining: null, promised_date: "2026-12-30", note: "called the mill", at: WHO.at, by: "planner@x", by_name: "Planner", week: "2026-W51" });
    const second = confirmOrder(first.doc, f, input({ status: "reduced", qty_remaining: "60" }), WHO);
    if (!second.ok) throw new Error(second.error);
    expect(second.doc.confirmations["PO-1"]).toMatchObject({ status: "reduced", qty_remaining: 60 });
    expect(second.doc.history.map((h) => [h.status, h.previous])).toEqual([["coming", null], ["reduced", "coming"]]);
    expect(first.doc.history).toHaveLength(1);
  });
  it("refuses an order that is not open, a bad status, coming without a date and reduced without a quantity", () => {
    expect(confirmOrder(emptyConfirmDoc(), f, input({ po_no: "PO-404" }), WHO)).toEqual({ ok: false, error: "po" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ po_no: "__proto__" }), WHO)).toEqual({ ok: false, error: "po" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ status: "maybe" }), WHO)).toEqual({ ok: false, error: "status" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ promised_date: "" }), WHO)).toEqual({ ok: false, error: "when" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ promised_date: "2026-13-40" }), WHO)).toEqual({ ok: false, error: "date" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ status: "reduced" }), WHO)).toEqual({ ok: false, error: "qty" });
    expect(confirmOrder(emptyConfirmDoc(), f, input({ status: "reduced", qty_remaining: "many" }), WHO)).toEqual({ ok: false, error: "qty" });
  });
  it("a cancelled order keeps no promised date, and only reduced keeps a quantity", () => {
    const r = confirmOrder(emptyConfirmDoc(), f, input({ status: "cancelled", qty_remaining: "5" }), WHO);
    expect(r.ok && r.doc.confirmations["PO-1"]).toMatchObject({ promised_date: null, qty_remaining: null });
  });
});

describe("signing off the week and explaining a receipt", () => {
  const f = feed([line({})]);
  it("refuses the sign-off while an order needs an answer, then stamps the week", () => {
    expect(attestWeek(emptyConfirmDoc(), f, 30, 120, WHO)).toEqual({ ok: false, error: "open:1" });
    const done = confirmOrder(emptyConfirmDoc(), f, { po_no: "PO-1", status: "coming", qty_remaining: "", promised_date: "2026-12-30", note: "" }, WHO);
    if (!done.ok) throw new Error(done.error);
    const signed = attestWeek(done.doc, f, 30, 120, WHO);
    expect(signed.ok && signed.doc.weeks["2026-W51"]).toEqual({ at: WHO.at, by: "planner@x", by_name: "Planner", open_pos: 1, remaining: 100 });
  });
  it("a receipt needs a PO number or a reason", () => {
    expect(linkReceipt(emptyConfirmDoc(), f, { rec_no: "R-9", po_no: "", reason: "no" }, WHO)).toEqual({ ok: false, error: "reason" });
    expect(linkReceipt(emptyConfirmDoc(), f, { rec_no: "R-404", po_no: "PO-1", reason: "" }, WHO)).toEqual({ ok: false, error: "rec" });
    const ok = linkReceipt(emptyConfirmDoc(), f, { rec_no: "R-9", po_no: "", reason: "sample pieces" }, WHO);
    expect(ok.ok && ok.doc.links["R-9"]).toMatchObject({ po_no: null, reason: "sample pieces", by: "planner@x" });
  });
});

describe("confirmDoc", () => {
  it("fills the missing parts of whatever was stored", () => {
    expect(confirmDoc(null)).toEqual(emptyConfirmDoc());
    expect(confirmDoc({ confirmations: [], history: "x", _readme: "r" })).toEqual({ ...emptyConfirmDoc(), _readme: "r" });
  });
});
