// Outlet demands (a shop's request for stock or supplies from the warehouse): the status moves, the checks on a new
// request, and how a request maps onto the columns of app_demands. Plain data and pure functions.
//
// The whole request is kept in `doc`, in the shape the outlet and warehouse screens already read. The columns are copied
// from it so the table can be searched and so the status rules can be checked in the database.

import { DEMAND_MOVES, DEMAND_PRIORITIES, RAISE_KIND } from "@/lib/constants";
import type { DemandDoc, DemandStatus, MoveInput, RaiseInput } from "@/lib/types";

/** PKT time in the format the demand screens already show: "2026-12-04 14:05". */
export function pktStamp(at = new Date()): string {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Who may make a move. The warehouse approves, declines, dispatches and may cancel a request that has not gone out.
 * Only the shop that raised the request confirms that it arrived: that confirmation is the audit, so the warehouse
 * cannot make it for the shop (the owner or tech admin can, for a shop that cannot). A shop cancels only while the
 * request is still requested: once the warehouse has approved it, the warehouse cancels.
 */
export function moveAllowed(from: DemandStatus, move: Pick<MoveInput, "to" | "side" | "admin">): boolean {
  if (move.to === "received") return move.side === "shop" || move.admin === true;
  if (move.to === "cancelled") return move.side === "warehouse" || from === "requested";
  return move.side === "warehouse";
}

export function canMove(from: DemandStatus, to: DemandStatus): boolean {
  return DEMAND_MOVES[from]?.includes(to) ?? false;
}

/** Checks a new request from the outlet form. Returns the clean values, or the name of the field that is wrong. */
export function readRaiseInput(raw: { kind: string; item: string; qty: string; unit: string; priority: string; note: string }):
  | { ok: true; value: RaiseInput }
  | { ok: false; error: string } {
  const kind = raw.kind.trim() || RAISE_KIND;
  if (kind !== RAISE_KIND) return { ok: false, error: "kind" };
  const item = raw.item.replace(/[<>]/g, "").trim().slice(0, 180);
  if (!item) return { ok: false, error: "item" };
  const qtyText = raw.qty.trim();
  if (!/^\d{1,5}$/.test(qtyText) || Number(qtyText) < 1) return { ok: false, error: "qty" };
  const priority = raw.priority.trim() || "normal";
  if (!(DEMAND_PRIORITIES as readonly string[]).includes(priority)) return { ok: false, error: "priority" };
  return {
    ok: true,
    value: {
      kind,
      item,
      qty: Number(qtyText),
      unit: raw.unit.replace(/[<>]/g, "").trim().slice(0, 20),
      priority,
      note: raw.note.replace(/[<>]/g, "").trim().slice(0, 240),
    },
  };
}

/** The new request document. `id` is filled in after the row is inserted, because the database assigns it. */
export function newDemandDoc(input: RaiseInput, shop: { code: string; name: string }, by: { email: string; name: string }, at: string): DemandDoc {
  return {
    id: 0,
    kind: input.kind,
    store_code: shop.code,
    store_name: shop.name,
    item: input.item,
    qty: input.qty,
    unit: input.unit,
    priority: input.priority,
    note: input.note,
    status: "requested",
    raised_by: by.email,
    raised_name: by.name,
    created_at: at,
    updated_at: at,
    history: [{ at, by: by.email, action: "raised", status: "requested" }],
  };
}

/**
 * Moves a request to its next status. A decline needs a reason. A dispatch can carry a reference. Every move is added
 * to the history; nothing earlier is changed.
 */
export function applyMove(doc: DemandDoc, move: MoveInput): { ok: true; value: DemandDoc } | { ok: false; error: string } {
  if (!canMove(doc.status, move.to)) return { ok: false, error: "bad-status" };
  const note = (move.note ?? "").replace(/[<>]/g, "").trim().slice(0, 240);
  if (!moveAllowed(doc.status, move)) return { ok: false, error: "not-allowed" };
  if (move.to === "declined" && note.length < 3) return { ok: false, error: "need-reason" };
  const next: DemandDoc = {
    ...doc,
    status: move.to,
    updated_at: move.at,
    history: [...doc.history, { at: move.at, by: move.by, action: move.to, status: move.to, ...(note ? { note } : {}) }],
  };
  if (move.to === "approved" || move.to === "declined") next.decision = { note, by: move.by, at: move.at, status: move.to };
  if (move.to === "on_way") {
    // a request sent straight from requested is approved by the same step
    if (!doc.decision) next.decision = { note: "", by: move.by, at: move.at, status: "approved" };
    next.dispatch = { ref: (move.ref ?? "").replace(/[<>]/g, "").trim().slice(0, 60), by: move.by, at: move.at };
  }
  if (move.to === "received") next.received = { by: move.by, at: move.at, ...(note ? { note } : {}) };
  if (move.to === "cancelled") next.cancelled = { by: move.by, at: move.at, ...(note ? { note } : {}) };
  return { ok: true, value: next };
}

/** Units asked for: the quantity of a supply request, or the sum of every size line of a stock request. */
export function askedQty(doc: DemandDoc): number {
  if (doc.kind !== "stock" && Number(doc.qty) > 0) return Number(doc.qty);
  const items = Array.isArray(doc.items) ? (doc.items as { lines?: { qty?: number }[]; qty?: number }[]) : [];
  const total = items.reduce(
    (sum, item) => sum + (item.lines ?? []).reduce((n, line) => n + (Number(line.qty) || 0), 0) + (item.lines ? 0 : Number(item.qty) || 0),
    0,
  );
  return total || Number(doc.qty) || 1;
}

/** The columns of app_demands for a request document. */
export function demandColumns(doc: DemandDoc) {
  const items = Array.isArray(doc.items) ? (doc.items as { name?: string; design?: string }[]) : [];
  const fromItems = items.map((i) => String(i.name || i.design || "").trim()).filter(Boolean).join(", ");
  const what = String(doc.item || fromItems || doc.category || `Request ${doc.id}`).slice(0, 180);
  return {
    shop: doc.store_code,
    shop_name: doc.store_name,
    what,
    qty: Math.max(1, Math.round(askedQty(doc))),
    status: doc.status,
    reason: doc.decision?.note ?? "",
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    updated_by: doc.raised_by,
    kind: doc.kind || "supply",
    priority: doc.priority || "normal",
  };
}

