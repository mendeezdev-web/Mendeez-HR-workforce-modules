import { mayCancel, mayDecide } from "@/lib/approval-rules";
import { APPROVAL_TYPES } from "@/lib/constants";
import type { Approval, ApprovalRow } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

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
  };
}

export async function listApprovals(): Promise<Approval[]> {
  const rows = await dbSelect<ApprovalRow>("app_approvals");
  return rows.map(fromRow).sort((a, b) => (a.raisedAt < b.raisedAt ? 1 : -1));
}

export async function raiseApproval(input: { type: string; title: string; amount: string; note: string; by: string }) {
  const type = APPROVAL_TYPES.find((t) => t.id === input.type)?.id;
  const title = input.title.trim().slice(0, 160);
  const note = input.note.trim().slice(0, 500);
  if (!type) throw new Error("Pick a type");
  if (!title) throw new Error("Add a title");
  if (type === "refund" && !note) throw new Error("A refund needs a reason");
  const amount = input.amount.trim() === "" ? null : Math.round(Number(input.amount));
  if (amount != null && !Number.isFinite(amount)) throw new Error("Amount must be a number");
  const id = Date.now().toString(36);
  await dbInsert("app_approvals", [
    {
      id,
      type,
      title,
      amount,
      note,
      status: "pending",
      raised_by: input.by,
      raised_at: new Date().toISOString(),
      decided_by: "",
      decided_at: null,
      decision_note: "",
    },
  ]);
  return id;
}

/** Thrown when the person who raised a request tries to approve or reject it. They may only cancel it. */
export class OwnApprovalError extends Error {
  constructor() {
    super("A request must be approved or rejected by someone other than the person who raised it");
  }
}

/** Thrown when this login may not decide this type, or may not cancel someone else's request. */
export class NotApproverError extends Error {
  constructor() {
    super("That request is for someone else to decide");
  }
}

export async function decideApproval(id: string, status: "approved" | "rejected" | "cancelled", note: string, by: string) {
  const who = by.trim().toLowerCase();
  // Approve and reject need a second person. The raiser may still cancel their own request.
  // The raiser check is also in the update filter, so a hand-made form post cannot get round it.
  const [row] = await dbSelect<ApprovalRow>("app_approvals", `select=raised_by,type&id=${eq(id)}`);
  if (status !== "cancelled" && row && row.raised_by.trim().toLowerCase() === who) throw new OwnApprovalError();
  if (row && !(status === "cancelled" ? mayCancel(who, row.raised_by) : mayDecide(who, row.type))) throw new NotApproverError();
  const notMine = status === "cancelled" ? "" : `&raised_by=neq.${encodeURIComponent(row?.raised_by ?? who)}`;
  const rows = await dbUpdate<ApprovalRow>("app_approvals", `id=${eq(id)}&status=${eq("pending")}${notMine}`, {
    status,
    decision_note: note.trim().slice(0, 500),
    decided_by: by,
    decided_at: new Date().toISOString(),
  });
  if (rows.length === 0) throw new Error("That request is already closed");
}
