// The open-to-buy as a limit, and Ata's approval of what does not fit in it. Pure.
//
// A line that would take drafted + sent orders past this month's ceiling is not saved: it waits as an ask until Ata
// approves it, with a written reason. An order also needs Ata before it is sent when it is above Ata's private amount, or
// when the orders Ata has not approved are already past the ceiling (the ceiling was set or lowered after they were
// drafted). A cost that is not known cannot be checked, so with a limit set it needs Ata too. No ceiling for the month
// means no limit. The asks live in the same document as the drafts, so one version stamp guards both.
import type { BuyAsk, BuyAskEffect, BuyLimits, PoDraft, PoDraftsDoc, PoLineInput } from "@/lib/types";
import { addDraftLine, otbPosition, setDraftStatus, type Result, type Who } from "@/lib/buy-order";
import { isCeoApprover, samePerson } from "@/lib/powers";

type Refused = { ok: false; error: string };
const no = (error: string): Refused => ({ ok: false, error });
const letters = (s: string) => (s.match(/\p{L}/gu) || []).length;
const words = (s: string, max = 300) => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const total = (drafts: PoDraft[]) => otbPosition(null, drafts).committed;

export const asksOf = (doc: PoDraftsDoc): BuyAsk[] => (Array.isArray(doc.asks) ? doc.asks : []);
export const waitingAsks = (doc: PoDraftsDoc) => asksOf(doc).filter((a) => a.status === "waiting");

/** The ceiling for `month` (YYYY-MM), or null: one that was set for another month is not a limit for this one. */
export function ceilingFor(policy: { open_to_buy_pkr?: unknown; open_to_buy_month?: unknown } | null | undefined, month: string): number | null {
  const n = policy?.open_to_buy_pkr;
  return n != null && policy?.open_to_buy_month === month && Number.isFinite(Number(n)) ? Number(n) : null;
}

/** True when this draft may not be marked as sent without Ata. */
export function needsAta(doc: PoDraftsDoc, draft: PoDraft, limits: BuyLimits): boolean {
  if (draft.ok || (limits.ceiling == null && limits.sendLimit == null)) return false;
  if (draft.lines.some((l) => !(l.cost_each > 0))) return true;
  if (limits.sendLimit != null && draft.cost > limits.sendLimit) return true;
  return limits.ceiling != null && total(doc.drafts.filter((d) => !d.ok)) > limits.ceiling;
}

/** Puts an ask in the list. One that waits for the same thing is replaced, so Ata is never asked twice. */
function ask(doc: PoDraftsDoc, what: Pick<BuyAsk, "kind" | "line" | "draft">, reason: string, who: Who): Result {
  const same = (a: BuyAsk) => a.kind === what.kind && (a.kind === "send" ? a.draft === what.draft : a.line?.supplier === what.line?.supplier && a.line?.cat === what.line?.cat);
  const asks = asksOf(doc).map((a) => (a.status === "waiting" && same(a) ? { ...a, status: "withdrawn" as const, decided_at: who.at } : a));
  const id = `BA-${String(asks.reduce((m, a) => Math.max(m, Number(a.id.slice(3)) || 0), 0) + 1).padStart(4, "0")}`;
  return { ok: true, id, doc: { ...doc, asks: [...asks, { id, ...what, reason: words(reason), by: who.by, by_name: who.byName, at: who.at, status: "waiting" }] } };
}

/** Adds a line when it fits. When it does not: refused without a reason, an ask with one. Error codes: addDraftLine's, over, nocost, own. */
export function addLine(doc: PoDraftsDoc, line: PoLineInput, reason: string, who: Who, limits: BuyLimits): (Result & { asked?: boolean }) | Refused {
  const added = addDraftLine(doc, line, who);
  if (!added.ok || limits.ceiling == null) return added;
  const after = total(added.doc.drafts);
  const problem = after > limits.ceiling && after > total(doc.drafts) ? "over" : line.cost_each > 0 ? "" : "nocost";
  if (!problem) return added;
  if (isCeoApprover(who.by)) return no("own");
  if (letters(reason) < 5) return no(problem);
  const clean = { ...line, supplier: line.supplier.trim().slice(0, 80), note: words(line.note) };
  return { ...ask(doc, { kind: "line", line: clean }, reason, who), asked: true };
}

/** Asks Ata to let a draft be sent. Error codes: draft, move, noneed, own, reason. */
export function askToSend(doc: PoDraftsDoc, id: string, reason: string, who: Who, limits: BuyLimits): Result {
  const draft = doc.drafts.find((d) => d.id === id);
  if (!draft) return no("draft");
  if (draft.status !== "draft") return no("move");
  if (!needsAta(doc, draft, limits)) return no("noneed");
  if (isCeoApprover(who.by)) return no("own");
  if (letters(reason) < 5) return no("reason");
  return ask(doc, { kind: "send", draft: id }, reason, who);
}

/** setDraftStatus, with the limit on "sent". Ata marking somebody else's order as sent is Ata's yes. Error codes: also needs-ata, own. */
export function moveDraft(doc: PoDraftsDoc, id: string, status: string, who: Who, limits: BuyLimits): Result {
  const moved = setDraftStatus(doc, id, status, who);
  const draft = doc.drafts.find((d) => d.id === id);
  if (!moved.ok || !draft || status !== "sent" || !needsAta(doc, draft, limits)) return moved;
  if (!isCeoApprover(who.by)) return no("needs-ata");
  if (samePerson(draft.created_by, who.by) || samePerson(draft.updated_by, who.by)) return no("own");
  return { ...moved, doc: { ...moved.doc, drafts: moved.doc.drafts.map((d) => (d.id === id ? { ...d, ok: { by: who.by, at: who.at } } : d)) } };
}

/** What Ata would approve, on the orders as they are now. Null when the order is no longer there to approve. */
export function askEffect(doc: PoDraftsDoc, a: BuyAsk): BuyAskEffect | null {
  let after = doc;
  let id = a.draft ?? "";
  if (a.kind === "line") {
    const added = a.line ? addDraftLine(doc, a.line, { by: a.by, byName: a.by_name, at: a.at }) : null;
    if (!added?.ok) return null;
    after = added.doc;
    id = added.id;
  }
  const draft = after.drafts.find((d) => d.id === id);
  if (!draft || draft.status !== "draft") return null;
  const cost = draft.cost;
  const sum = total(after.drafts);
  return { draft: id, supplier: draft.supplier, lines: draft.lines, cost, total: sum, print: `${id}|${doc.drafts.find((d) => d.id === id)?.updated_at ?? "new"}|${cost}|${sum}` };
}

/**
 * Ata approves or declines an ask. `seen` is the effect the page showed: when the orders changed since, nothing is approved.
 * Approving puts the line in (kind "line") and marks the order as approved; planning still marks it sent.
 * Error codes: ata, asked, own, why, moved.
 */
export function decideAsk(doc: PoDraftsDoc, id: string, decision: string, note: string, seen: string, who: Who): Result {
  if (!isCeoApprover(who.by)) return no("ata");
  const a = waitingAsks(doc).find((x) => x.id === id);
  const status = (["approved", "declined"] as const).find((d) => d === decision);
  if (!a || !status) return no("asked");
  if (samePerson(a.by, who.by)) return no("own");
  if (status === "declined" && letters(note) < 3) return no("why");
  let next = doc;
  if (status === "approved") {
    const effect = askEffect(doc, a);
    if (!effect) return no("asked");
    if (effect.print !== seen) return no("moved");
    if (a.kind === "line") {
      const added = addDraftLine(doc, a.line!, { by: a.by, byName: a.by_name, at: who.at });
      if (!added.ok) return added;
      next = added.doc;
    }
    next = { ...next, drafts: next.drafts.map((d) => (d.id === effect.draft ? { ...d, ok: { by: who.by, at: who.at } } : d)) };
  }
  const asks = asksOf(next).map((x) => (x.id === id ? { ...x, status, decided_by: who.by, decided_at: who.at, ...(words(note) ? { note: words(note, 200) } : {}) } : x));
  return { ok: true, id, doc: { ...next, asks } };
}

/** The person who asked takes it back. Error code: asked. */
export function withdrawAsk(doc: PoDraftsDoc, id: string, who: Who): Result {
  if (!waitingAsks(doc).some((a) => a.id === id && samePerson(a.by, who.by))) return no("asked");
  return { ok: true, id, doc: { ...doc, asks: asksOf(doc).map((a) => (a.id === id ? { ...a, status: "withdrawn", decided_by: who.by, decided_at: who.at } : a)) } };
}

/** Closes asks to send an order that was meanwhile approved, sent or cancelled. Every save goes through it. */
export function closeStale(doc: PoDraftsDoc, at: string): PoDraftsDoc {
  const open = (a: BuyAsk) => doc.drafts.some((d) => d.id === a.draft && d.status === "draft" && !d.ok);
  if (!waitingAsks(doc).some((a) => a.kind === "send" && !open(a))) return doc;
  return { ...doc, asks: asksOf(doc).map((a) => (a.status === "waiting" && a.kind === "send" && !open(a) ? { ...a, status: "withdrawn", decided_at: at } : a)) };
}
