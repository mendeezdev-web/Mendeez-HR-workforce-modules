import { describe, expect, it } from "vitest";
import type { DemandDoc } from "@/lib/types";
import { applyMove, askedQty, canMove, demandColumns, newDemandDoc, readRaiseInput } from "./demand-rules";

const AT = "2026-12-04 14:05";
const SHOP = { code: "S1", name: "Main Road" };
const BY = { email: "outlet@example.com", name: "Outlet" };

function supply(): DemandDoc {
  const input = readRaiseInput({ kind: "supply", item: "Tissue rolls", qty: "12", unit: "packs", priority: "normal", note: "" });
  if (!input.ok) throw new Error("fixture");
  return newDemandDoc(input.value, SHOP, BY, AT);
}

describe("canMove", () => {
  it("follows the status rules", () => {
    expect(canMove("requested", "approved")).toBe(true);
    expect(canMove("requested", "declined")).toBe(true);
    expect(canMove("approved", "on_way")).toBe(true);
    expect(canMove("on_way", "received")).toBe(true);
  });
  it("refuses skips and moves out of a closed status", () => {
    expect(canMove("requested", "received")).toBe(false);
    expect(canMove("declined", "approved")).toBe(false);
    expect(canMove("received", "requested")).toBe(false);
  });
});

describe("readRaiseInput", () => {
  it("accepts a clean supply request", () => {
    const r = readRaiseInput({ kind: "supply", item: " Tissue rolls ", qty: "12", unit: "packs", priority: "urgent", note: "" });
    expect(r).toEqual({ ok: true, value: { kind: "supply", item: "Tissue rolls", qty: 12, unit: "packs", priority: "urgent", note: "" } });
  });
  it("refuses an unknown kind, an empty item, and a bad quantity", () => {
    expect(readRaiseInput({ kind: "cash", item: "x", qty: "1", unit: "", priority: "normal", note: "" })).toEqual({ ok: false, error: "kind" });
    expect(readRaiseInput({ kind: "supply", item: "  ", qty: "1", unit: "", priority: "normal", note: "" })).toEqual({ ok: false, error: "item" });
    expect(readRaiseInput({ kind: "supply", item: "x", qty: "0", unit: "", priority: "normal", note: "" })).toEqual({ ok: false, error: "qty" });
    expect(readRaiseInput({ kind: "supply", item: "x", qty: "1.5", unit: "", priority: "normal", note: "" })).toEqual({ ok: false, error: "qty" });
    expect(readRaiseInput({ kind: "supply", item: "x", qty: "123456", unit: "", priority: "normal", note: "" })).toEqual({ ok: false, error: "qty" });
  });
  it("refuses an unknown priority and strips angle brackets", () => {
    expect(readRaiseInput({ kind: "supply", item: "x", qty: "1", unit: "", priority: "asap", note: "" })).toEqual({ ok: false, error: "priority" });
    const r = readRaiseInput({ kind: "supply", item: "<b>x</b>", qty: "1", unit: "", priority: "normal", note: "" });
    expect(r.ok && r.value.item).toBe("bx/b");
  });
});

describe("applyMove", () => {
  it("moves a request and records the step in its history", () => {
    const r = applyMove(supply(), { to: "approved", by: "wh@example.com", at: "2026-12-04 15:00" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.status).toBe("approved");
    expect(r.value.updated_at).toBe("2026-12-04 15:00");
    expect(r.value.history.map((h) => h.action)).toEqual(["raised", "approved"]);
  });
  it("needs a reason to decline", () => {
    expect(applyMove(supply(), { to: "declined", by: "wh", at: AT })).toEqual({ ok: false, error: "need-reason" });
    const r = applyMove(supply(), { to: "declined", by: "wh", at: AT, note: "Out of stock" });
    expect(r.ok && r.value.decision).toEqual({ note: "Out of stock" });
  });
  it("keeps the dispatch reference when it goes on the way", () => {
    const approved = applyMove(supply(), { to: "approved", by: "wh", at: AT });
    if (!approved.ok) throw new Error("fixture");
    const r = applyMove(approved.value, { to: "on_way", by: "wh", at: AT, ref: "DN-9" });
    expect(r.ok && r.value.dispatch).toEqual({ ref: "DN-9" });
  });
  it("refuses a move the status rules do not allow", () => {
    expect(applyMove(supply(), { to: "received", by: "wh", at: AT })).toEqual({ ok: false, error: "bad-status" });
  });
  it("does not change the document it was given", () => {
    const doc = supply();
    applyMove(doc, { to: "approved", by: "wh", at: AT });
    expect(doc.status).toBe("requested");
    expect(doc.history).toHaveLength(1);
  });
});

describe("demandColumns", () => {
  it("copies a supply request onto the columns", () => {
    expect(demandColumns(supply())).toEqual({
      shop: "S1",
      shop_name: "Main Road",
      what: "Tissue rolls",
      qty: 12,
      status: "requested",
      reason: "",
      created_at: AT,
      updated_at: AT,
      updated_by: "outlet@example.com",
      kind: "supply",
      priority: "normal",
    });
  });
  it("names a stock request from its items and totals its size lines", () => {
    const doc = {
      id: 7,
      kind: "stock",
      store_code: "S1",
      store_name: "Main Road",
      status: "approved",
      raised_by: "outlet@example.com",
      created_at: AT,
      updated_at: AT,
      priority: "normal",
      items: [
        { name: "Lawn A", lines: [{ size: "M", qty: 3 }, { size: "L", qty: 2 }] },
        { design: "B-2", lines: [{ size: "S", qty: 4 }] },
      ],
    } as unknown as DemandDoc;
    const cols = demandColumns(doc);
    expect(cols.what).toBe("Lawn A, B-2");
    expect(cols.qty).toBe(9);
    expect(askedQty(doc)).toBe(9);
  });
  it("uses the quantity of a supply request, not a size total", () => {
    expect(askedQty(supply())).toBe(12);
  });
});
