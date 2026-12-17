// The Buy tab's order builder and PO drafts. Pure. Port of the rules in finance-dashboard/lib/buy.js and
// api/planning/buy.js.
//
// to order = sell rate x (lead time + cover policy) - in stock - on order. A winter category needs one season of sales.
// The pieces are split by the category's 12-month size curve, and checked against the supplier's minimum per colour.
// A draft is what planning enters in GTech by hand; the next open-orders feed shows it as a real order. Nothing here
// writes to GTech.

import type { PoDraft, PoDraftLine, PoDraftsDoc, PoDraftStatus } from "@/lib/types";

export const DRAFT_STATUSES = ["draft", "sent", "received", "cancelled"] as const;

const whole = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

/** What the category needs and what is left to order at the given lead time and cover. */
export function orderFor(
  row: { cls: string; perMonth: number; seasonSales: number; pieces: number; onOrder: number },
  lead: number,
  cover: number,
): { need: number; toOrder: number; over: number } {
  const need = row.cls === "winter" ? row.seasonSales : Math.round(row.perMonth * (lead + cover));
  const have = row.pieces + row.onOrder;
  return { need, toOrder: Math.max(0, need - have), over: Math.max(0, have - need) };
}

/**
 * The supplier's minimum is per colour. The order is rounded to whole colours: the nearest number of colours, at least
 * one. When that is more than the need, the choice is the rounded figure (the default) or the need itself, to negotiate.
 */
export function moqCheck(toOrder: number, moq: number, perMonth: number): { rounded: boolean; colours: number; minOrder: number; extra: number; extraMonths: number | null } {
  if (!(toOrder > 0) || !(moq > 0)) return { rounded: false, colours: 0, minOrder: toOrder, extra: 0, extraMonths: null };
  const colours = Math.max(1, Math.round(toOrder / moq));
  const minOrder = colours * moq;
  if (minOrder <= toOrder) return { rounded: false, colours, minOrder: toOrder, extra: 0, extraMonths: null };
  const extra = minOrder - toOrder;
  return { rounded: true, colours, minOrder, extra, extraMonths: perMonth > 0 ? Math.round((extra / perMonth) * 10) / 10 : null };
}

/** Pieces by size from the size curve. The pieces lost to rounding go to the size with the biggest share. */
export function splitSizes(curve: { size: string; share: number }[], total: number): { size: string; pieces: number }[] {
  const source = curve.length ? curve : [{ size: "All", share: 100 }];
  const sizes = source.map((item) => ({ size: item.size, pieces: Math.floor((total * item.share) / 100) }));
  const sum = sizes.reduce((a, s) => a + s.pieces, 0);
  if (sizes.length && total > sum) {
    let biggest = 0;
    for (let i = 1; i < source.length; i++) if (source[i].share > source[biggest].share) biggest = i;
    sizes[biggest].pieces += total - sum;
  }
  return sizes.filter((s) => s.pieces > 0);
}

export function emptyDrafts(): PoDraftsDoc {
  return { drafts: [], next_id: 1 };
}

export function draftsDoc(raw: unknown): PoDraftsDoc {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PoDraftsDoc>;
  const drafts = Array.isArray(r.drafts) ? r.drafts.filter((d) => d && typeof d === "object" && typeof d.id === "string") : [];
  const top = drafts.reduce((a, d) => Math.max(a, Number(/^PD-(\d+)$/.exec(d.id)?.[1]) || 0), 0);
  return { ...r, drafts, next_id: Math.max(Number(r.next_id) || 1, top + 1) };
}

type Who = { by: string; byName: string; at: string };
type Result = { ok: true; doc: PoDraftsDoc; id: string } | { ok: false; error: string };

const costOf = (lines: PoDraftLine[]) => Math.round(lines.reduce((a, l) => a + l.pcs * l.cost_each, 0));
const pcsOf = (lines: PoDraftLine[]) => lines.reduce((a, l) => a + l.pcs, 0);

/**
 * Adds a category line to the supplier's open draft (status draft), starting one when there is none. A category already
 * in that draft is replaced, so adding twice does not double the order. Error codes: supplier, cat, pcs.
 */
export function addDraftLine(
  doc: PoDraftsDoc,
  input: { supplier: string; cat: string; pcs: number; sizes: { size: string; pieces: number }[]; cost_each: number; moq_note: string | null; need: number; lead: number; cover: number | null; note: string },
  who: Who,
): Result {
  const supplier = input.supplier.trim().slice(0, 80);
  if (!supplier) return { ok: false, error: "supplier" };
  const cat = input.cat.trim().slice(0, 60);
  if (!cat) return { ok: false, error: "cat" };
  const pcs = whole(input.pcs);
  if (pcs <= 0) return { ok: false, error: "pcs" };
  const line: PoDraftLine = {
    cat,
    design: null,
    pcs,
    sizes: Object.fromEntries(input.sizes.slice(0, 20).map((s) => [s.size.slice(0, 12), whole(s.pieces)])),
    cost_each: Math.max(0, Number(input.cost_each) || 0),
    moq_note: input.moq_note ? input.moq_note.slice(0, 120) : null,
    need: whole(input.need),
    lead: Number(input.lead) || 0,
    cover: input.cover == null ? null : Number(input.cover) || 0,
  };
  const next = structuredClone(doc);
  let draft = next.drafts.find((d) => d.status === "draft" && d.supplier === supplier);
  if (!draft) {
    const id = `PD-${String(next.next_id).padStart(4, "0")}`;
    next.next_id += 1;
    draft = { id, supplier, note: "", lines: [], pcs: 0, cost: 0, status: "draft", created_at: who.at, created_by: who.by, updated_at: who.at, updated_by: who.by, by_name: who.byName };
    next.drafts.push(draft);
  }
  draft.lines = [...draft.lines.filter((l) => l.cat !== cat), line];
  if (input.note.trim()) draft.note = input.note.trim().slice(0, 300);
  draft.pcs = pcsOf(draft.lines);
  draft.cost = costOf(draft.lines);
  draft.updated_at = who.at;
  draft.updated_by = who.by;
  draft.by_name = who.byName;
  return { ok: true, doc: next, id: draft.id };
}

/** Takes one category out of a draft that has not been sent. An empty draft is cancelled. Error codes: draft, cat, locked. */
export function removeDraftLine(doc: PoDraftsDoc, id: string, cat: string, who: Who): Result {
  const next = structuredClone(doc);
  const draft = next.drafts.find((d) => d.id === id);
  if (!draft) return { ok: false, error: "draft" };
  if (draft.status !== "draft") return { ok: false, error: "locked" };
  if (!draft.lines.some((l) => l.cat === cat)) return { ok: false, error: "cat" };
  draft.lines = draft.lines.filter((l) => l.cat !== cat);
  draft.pcs = pcsOf(draft.lines);
  draft.cost = costOf(draft.lines);
  draft.updated_at = who.at;
  draft.updated_by = who.by;
  if (!draft.lines.length) {
    draft.status = "cancelled";
    draft.status_at = who.at;
    draft.status_by = who.by;
  }
  return { ok: true, doc: next, id };
}

// A draft moves forward (draft, sent, received) or is cancelled. A cancelled or received one is final, so the
// open-to-buy figure cannot be changed back after the fact. Live allowed any change; this is stricter on purpose.
const MOVES: Record<PoDraftStatus, PoDraftStatus[]> = { draft: ["sent", "cancelled"], sent: ["received", "cancelled", "draft"], received: [], cancelled: [] };

/** Error codes: draft, status, move. */
export function setDraftStatus(doc: PoDraftsDoc, id: string, status: string, who: Who): Result {
  if (!(DRAFT_STATUSES as readonly string[]).includes(status)) return { ok: false, error: "status" };
  const next = structuredClone(doc);
  const draft = next.drafts.find((d) => d.id === id);
  if (!draft) return { ok: false, error: "draft" };
  if (!MOVES[draft.status].includes(status as PoDraftStatus)) return { ok: false, error: "move" };
  draft.status = status as PoDraftStatus;
  draft.status_at = who.at;
  draft.status_by = who.by;
  return { ok: true, doc: next, id };
}

/** The open-to-buy ceiling against what is already drafted or sent and not yet received, at cost. */
export function otbPosition(otb: number | null | undefined, drafts: PoDraft[]): { ceiling: number | null; committed: number; open: number; left: number | null } {
  const live = drafts.filter((d) => d.status === "draft" || d.status === "sent");
  const committed = live.reduce((a, d) => a + (Number(d.cost) || 0), 0);
  const ceiling = otb == null || !Number.isFinite(Number(otb)) ? null : Number(otb);
  return { ceiling, committed, open: live.length, left: ceiling == null ? null : ceiling - committed };
}
