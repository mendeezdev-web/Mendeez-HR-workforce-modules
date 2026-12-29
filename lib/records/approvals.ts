import { APPROVAL_TYPES } from "@/lib/constants";
import { EVIDENCE_REQUIRED, isLastStep, mayCancel, mayDecide, mayRaise, type Who } from "@/lib/approval-rules";
import type { Approval, ApprovalRow, ApprovalType } from "@/lib/types";
import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

function fromRow(r: ApprovalRow): Approval {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    amount: r.amount,
    note: r.note,
    status: r.status,
    raisedBy: r.raised_by,
    raisedAt: new Date(r.raised_at).toISOString(),
    decidedBy: r.decided_by,
    decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : "",
    decisionNote: r.decision_note,
    raisedByRole: r.raised_by_role ?? "",
    firstBy: r.first_by ?? "",
    firstAt: r.first_at ? new Date(r.first_at).toISOString() : "",
    evidence: Array.isArray(r.evidence) ? r.evidence.filter((p) => typeof p === "string") : [],
    gtechPo: r.gtech_po ?? "",
  };
}

export async function listApprovals(): Promise<Approval[]> {
  const rows = await dbSelect<ApprovalRow>("app_approvals");
  return rows.map(fromRow).sort((a, b) => (a.raisedAt < b.raisedAt ? 1 : -1));
}

export async function getApproval(id: string): Promise<Approval | null> {
  const [row] = await dbSelect<ApprovalRow>("app_approvals", `select=*&id=${eq(id)}`);
  return row ? fromRow(row) : null;
}

/** A refusal with a code the page turns into a sentence (APPROVAL_ERRORS). */
export class ApprovalError extends Error {}

/** The columns of migration 0021 are not in the database yet. */
const setupMissing = (e: unknown) => e instanceof DbError && /PGRST204|42703|could not find|does not exist/i.test(e.message);

export async function raiseApproval(input: { type: string; title: string; amount: string; note: string; by: Who; evidence?: string[] }) {
  const type = APPROVAL_TYPES.find((t) => t.id === input.type)?.id;
  const title = input.title.trim().slice(0, 160);
  const note = input.note.trim().slice(0, 500);
  const evidence = input.evidence ?? [];
  if (!type || !title) throw new ApprovalError("save");
  if (type === "refund" && !note) throw new ApprovalError("reason");
  if (EVIDENCE_REQUIRED.has(type) && !evidence.length) throw new ApprovalError("photo");
  if (!mayRaise(type, input.by)) throw new ApprovalError("own-type");
  const amount = input.amount.trim() === "" ? null : Math.round(Number(input.amount.replace(/,/g, "")));
  if (amount != null && (!Number.isFinite(amount) || amount < 0)) throw new ApprovalError("amount");
  const id = Date.now().toString(36);
  try {
    await dbInsert("app_approvals", [
      {
        id,
        type,
        title,
        amount,
        note,
        status: "pending",
        raised_by: input.by.email,
        raised_at: new Date().toISOString(),
        decided_by: "",
        decided_at: null,
        decision_note: "",
        // left out when not needed, so a plain request can be saved before the migration is run
        ...(evidence.length ? { evidence } : {}),
        ...(type === "petty" || type === "refund" ? { raised_by_role: input.by.role } : {}),
      },
    ]);
  } catch (e) {
    throw setupMissing(e) ? new ApprovalError("setup") : e;
  }
  return id;
}

/**
 * Approves, rejects or cancels one request, under the rules in lib/approval-rules.ts. The filter of the update repeats
 * what was judged (still pending, same step), so two people deciding at once cannot both be saved. Returns "next" when
 * a purchase order passed its first approver and now waits for the second.
 */
export async function decideApproval(id: string, status: "approved" | "rejected" | "cancelled", note: string, who: Who): Promise<"done" | "next"> {
  const [raw] = await dbSelect<ApprovalRow>("app_approvals", `select=*&id=${eq(id)}`);
  if (!raw || raw.status !== "pending") throw new ApprovalError("closed");
  const r = fromRow(raw);
  if (status === "cancelled" ? !mayCancel(r, who) : !mayDecide(r, who)) throw new ApprovalError(status === "cancelled" ? "cancel" : "not-yours");
  const at = new Date().toISOString();
  const passOn = status === "approved" && !isLastStep(r);
  // the raw row, not the read one: without the migration there is no first_by column, and the first step cannot be kept
  if (passOn && raw.first_by === undefined) throw new ApprovalError("setup");
  const same = `id=${eq(id)}&status=${eq("pending")}${raw.first_by === undefined ? "" : `&first_by=${eq(r.firstBy)}`}`;
  const rows = await dbUpdate<ApprovalRow>("app_approvals", same, passOn ? { first_by: who.email, first_at: at } : { status, decision_note: note.trim().slice(0, 500), decided_by: who.email, decided_at: at });
  if (!rows.length) throw new ApprovalError("closed");
  return passOn ? "next" : "done";
}

/**
 * Ata's sign-off of a purchase order waiting in GTech. Yes: the request is kept with Ata's approval on it and waits for
 * the finance head. No: it is kept as rejected. GTech itself is not changed; the release is still done there.
 */
export async function signOffPo(po: { po: string; title: string; amount: number | null; by: string }, status: "approved" | "rejected", note: string, who: Who) {
  const at = new Date().toISOString();
  const yes = status === "approved";
  try {
    await dbInsert("app_approvals", [
      {
        id: Date.now().toString(36),
        type: "po" satisfies ApprovalType,
        title: po.title.slice(0, 160),
        amount: po.amount,
        note: `From GTech, made by ${po.by || "planning"}.${yes && note.trim() ? ` Ata: ${note.trim().slice(0, 300)}` : ""}`,
        status: yes ? "pending" : "rejected",
        raised_by: "gtech",
        raised_at: at,
        decided_by: yes ? "" : who.email,
        decided_at: yes ? null : at,
        decision_note: yes ? "" : note.trim().slice(0, 500),
        first_by: yes ? who.email : "",
        first_at: yes ? at : null,
        gtech_po: po.po,
      },
    ]);
  } catch (e) {
    if (setupMissing(e)) throw new ApprovalError("setup");
    if (/409|23505|duplicate key/i.test(e instanceof Error ? e.message : "")) throw new ApprovalError("closed");
    throw e;
  }
}
