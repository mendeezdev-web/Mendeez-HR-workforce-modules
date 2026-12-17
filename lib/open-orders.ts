// Open orders and the weekly confirmation. Pure. Port of finance-dashboard/api/planning/orders.js.
//
// GTech never closes a purchase order by hand, so "open" there only means received < ordered. Planning answers each
// open order every week (coming with a date, reduced to a quantity, cancelled, closed, or not known), and that answer
// is what the stock picture and the Buy tab count as "on order". An order nobody has answered stops counting once it
// is older than the grace period: 30 days for a purchase order, a production cycle (120 days) for a production card.

import { PO_ANSWER_STATUSES } from "@/lib/constants";
import type { OpenOrdersFeed, OpenOrdersView, PoAnswer, PoAnswerStatus, PoConfirmDoc, PoView } from "@/lib/types";

/** PO and receipt numbers as record keys: letters, digits, - _ . / only. */
const SAFE_KEY = /^[\w./-]{1,40}$/;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** ISO week label, for example 2026-W41. Monday-based: the planning rhythm is Monday. */
export function isoWeek(day: string): string {
  const d = new Date(Date.parse(`${day}T00:00:00Z`));
  const weekday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - weekday + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 864e5 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function emptyConfirmDoc(): PoConfirmDoc {
  return { confirmations: {}, weeks: {}, links: {}, history: [] };
}

/** The stored document with every part present, whatever was saved. */
export function confirmDoc(raw: unknown): PoConfirmDoc {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PoConfirmDoc> & Record<string, unknown>;
  const obj = <T>(v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {});
  return { ...r, confirmations: obj(r.confirmations), weeks: obj(r.weeks), links: obj(r.links), history: Array.isArray(r.history) ? r.history : [] };
}

/**
 * Whether an order line counts as on order, and how many pieces. Cancelled and closed count nothing; reduced counts at
 * most the quantity planning gave; an unanswered order past its grace period counts nothing. The stock picture and the
 * open-orders page both use this, so they cannot disagree.
 */
export function countedRemaining(
  line: { remaining: number; age_days: number; kind?: string },
  answer: { status?: unknown; qty_remaining?: unknown } | null | undefined,
  grace: number,
  graceProd: number,
): { status: string; remaining: number; counted: boolean; unanswered: boolean } {
  const status = answer ? String(answer.status || "unconfirmed") : "unconfirmed";
  let remaining = Number(line.remaining) || 0;
  if (status === "cancelled" || status === "closed") remaining = 0;
  else if (status === "reduced" && answer?.qty_remaining != null) remaining = Math.min(remaining, Number(answer.qty_remaining) || 0);
  const g = line.kind === "production" ? graceProd : grace;
  const unanswered = status === "unconfirmed" && line.age_days > g;
  const counted = status === "cancelled" || status === "closed" ? false : !unanswered;
  return { status, remaining, counted, unanswered };
}

/** Every open order with its answer of record, the ones that need an answer first, and the totals. */
export function ordersView(feed: OpenOrdersFeed, doc: PoConfirmDoc, grace: number, graceProd: number, today: string): OpenOrdersView {
  const week = isoWeek(today);
  const byPo = new Map<string, PoView & { cats: Set<string> }>();
  for (const o of feed.orders || []) {
    let p = byPo.get(o.po_no);
    if (!p) {
      p = { po_no: o.po_no, po_date: o.po_date, age_days: o.age_days, supplier: o.supplier, kind: o.kind || "po", wop_no: o.wop_no || null, lines: [], pcs: 0, received: 0, remaining: 0, amount_pkr: 0, categories: [], cats: new Set(), first_receipt: "", last_receipt: "", status: "unconfirmed", promised_date: null, qty_remaining: null, note: "", answered_at: null, answered_by: null, answered_week: null, needs_answer: false, flags: [], grace_days: 0, counted: false };
      byPo.set(o.po_no, p);
    }
    p.lines.push(o);
    p.pcs += o.pcs;
    p.received += o.received;
    p.remaining += o.remaining;
    p.amount_pkr += o.amount_pkr || 0;
    if (o.category) p.cats.add(o.category);
    if (o.first_receipt && (!p.first_receipt || o.first_receipt < p.first_receipt)) p.first_receipt = o.first_receipt;
    if ((o.last_receipt || "") > p.last_receipt) p.last_receipt = o.last_receipt || "";
  }
  const pos: PoView[] = [...byPo.values()].map(({ cats, ...p }) => {
    const c = doc.confirmations[p.po_no] || null;
    const status = c ? c.status : "unconfirmed";
    const promised = c && c.promised_date ? c.promised_date : null;
    const needsAnswer =
      !c ||
      status === "unknown" ||
      (!!promised && promised < today && p.received === 0 && (!c.at || c.at.slice(0, 10) < today)) ||
      (!!c.week && c.week !== week && status !== "cancelled" && status !== "closed" && (!promised || promised < today));
    const flags: string[] = [];
    const g = p.kind === "production" ? graceProd : grace;
    if (!c && p.age_days > g) flags.push("unanswered");
    if (promised && promised < today && p.received === 0) flags.push("past_promised_date");
    if (p.received > 0 && p.remaining > 0 && p.last_receipt && (Date.parse(today) - Date.parse(p.last_receipt)) / 864e5 > 45) flags.push("partial_stalled");
    return {
      ...p,
      categories: [...cats],
      amount_pkr: Math.round(p.amount_pkr),
      status,
      promised_date: promised,
      qty_remaining: c && c.qty_remaining != null ? c.qty_remaining : null,
      note: c ? c.note || "" : "",
      answered_at: c ? c.at : null,
      answered_by: c ? c.by_name || c.by : null,
      answered_week: c ? c.week : null,
      needs_answer: needsAnswer,
      flags,
      grace_days: g,
      counted: status === "cancelled" || status === "closed" ? false : !(status === "unconfirmed" && p.age_days > g),
    };
  });
  pos.sort((a, b) => Number(b.needs_answer) - Number(a.needs_answer) || b.age_days - a.age_days);
  const noPo = (feed.receipts_without_po || []).map((r) => ({ ...r, link: doc.links[r.rec_no] || null }));
  const weeks = Object.entries(doc.weeks).sort().slice(-12).map(([w, v]) => ({ week: w, ...v }));
  const sum = (list: PoView[]) => list.reduce((a, p) => a + p.remaining, 0);
  const production = pos.filter((p) => p.kind === "production");
  const stamp = doc.weeks[week] || null;
  return {
    today,
    week,
    attested: !!stamp,
    attested_at: stamp ? stamp.at : null,
    attested_by: stamp ? stamp.by_name || stamp.by : null,
    grace_days: grace,
    grace_days_production: graceProd,
    totals: {
      pos: pos.length,
      remaining: sum(pos),
      counted_remaining: sum(pos.filter((p) => p.counted)),
      excluded_remaining: sum(pos.filter((p) => !p.counted)),
      need_answer: pos.filter((p) => p.needs_answer).length,
      past_promised: pos.filter((p) => p.flags.includes("past_promised_date")).length,
      receipts_without_po: noPo.length,
      receipts_without_po_unlinked: noPo.filter((r) => !r.link).length,
      orphan_po_receipts: (feed.receipts_orphan_po || []).length,
      production: { cards: production.length, remaining: sum(production), counted: sum(production.filter((p) => p.counted)) },
      amount_pkr: Math.round(pos.reduce((a, p) => a + p.amount_pkr, 0)),
    },
    pos,
    receipts_without_po: noPo,
    receipts_orphan_po: feed.receipts_orphan_po || [],
    weeks,
    feed_generated: feed.generated || null,
  };
}

type Who = { by: string; byName: string; at: string; today: string };
type Result = { ok: true; doc: PoConfirmDoc } | { ok: false; error: string };

/** One order's answer. Error codes: po, status, qty, date, when. */
export function confirmOrder(
  doc: PoConfirmDoc,
  feed: OpenOrdersFeed,
  input: { po_no: string; status: string; qty_remaining: string; promised_date: string; note: string },
  who: Who,
): Result {
  const po = input.po_no.trim();
  if (!SAFE_KEY.test(po) || !(feed.orders || []).some((o) => o.po_no === po)) return { ok: false, error: "po" };
  if (!(PO_ANSWER_STATUSES as readonly string[]).includes(input.status)) return { ok: false, error: "status" };
  const status = input.status as PoAnswerStatus;
  const qtyText = input.qty_remaining.replace(/,/g, "").trim();
  if (qtyText && !/^\d{1,9}$/.test(qtyText)) return { ok: false, error: "qty" };
  const qty = qtyText ? Number(qtyText) : null;
  const promised = input.promised_date.trim() || null;
  if (promised && !isDate(promised)) return { ok: false, error: "date" };
  if (status === "reduced" && qty == null) return { ok: false, error: "qty" };
  if (status === "coming" && !promised) return { ok: false, error: "when" };
  const next = structuredClone(doc);
  const prev = next.confirmations[po] || null;
  const rec: PoAnswer = { status, qty_remaining: status === "reduced" ? qty : null, promised_date: status === "cancelled" ? null : promised, note: input.note.trim().slice(0, 200), at: who.at, by: who.by, by_name: who.byName, week: isoWeek(who.today) };
  next.confirmations[po] = rec;
  next.history = [...next.history, { po_no: po, ...rec, previous: prev ? prev.status : null }].slice(-2000);
  return { ok: true, doc: next };
}

/** "All open orders checked" for the week. Refused while any order still needs an answer: error "open:<n>". */
export function attestWeek(doc: PoConfirmDoc, feed: OpenOrdersFeed, grace: number, graceProd: number, who: Who): Result {
  const v = ordersView(feed, doc, grace, graceProd, who.today);
  if (v.totals.need_answer > 0) return { ok: false, error: `open:${v.totals.need_answer}` };
  const next = structuredClone(doc);
  next.weeks[v.week] = { at: who.at, by: who.by, by_name: who.byName, open_pos: v.totals.pos, remaining: v.totals.remaining };
  return { ok: true, doc: next };
}

/** A receipt without a PO: which PO it belongs to, or why there is none. Error codes: rec, reason. */
export function linkReceipt(doc: PoConfirmDoc, feed: OpenOrdersFeed, input: { rec_no: string; po_no: string; reason: string }, who: Who): Result {
  const rec = input.rec_no.trim();
  if (!SAFE_KEY.test(rec) || !(feed.receipts_without_po || []).some((r) => r.rec_no === rec)) return { ok: false, error: "rec" };
  const po = input.po_no.trim();
  const reason = input.reason.trim().slice(0, 200);
  if (po && !SAFE_KEY.test(po)) return { ok: false, error: "reason" };
  if (!po && reason.length < 4) return { ok: false, error: "reason" };
  const next = structuredClone(doc);
  next.links[rec] = { po_no: po || null, reason, at: who.at, by: who.by, by_name: who.byName };
  return { ok: true, doc: next };
}
