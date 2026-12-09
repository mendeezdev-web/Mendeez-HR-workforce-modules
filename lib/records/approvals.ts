import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export const APPROVAL_TYPES = [
  { id: "foc", label: "FOC / free product" },
  { id: "po", label: "Purchase order" },
  { id: "petty", label: "Petty cash top-up" },
  { id: "refund", label: "Product refund" },
] as const;

export type ApprovalType = (typeof APPROVAL_TYPES)[number]["id"];
export type ApprovalStatus = "pending" | "approved" | "rejected" | "cancelled";

export type Approval = {
  id: string;
  type: ApprovalType;
  title: string;
  amount: number | null;
  note: string;
  status: ApprovalStatus;
  raisedBy: string;
  raisedAt: string;
  decidedBy: string;
  decidedAt: string;
  decisionNote: string;
};

type ApprovalRow = {
  id: string;
  type: ApprovalType;
  title: string;
  amount: number | null;
  note: string;
  status: ApprovalStatus;
  raised_by: string;
  raised_at: string;
  decided_by: string;
  decided_at: string | null;
  decision_note: string;
};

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

export async function decideApproval(id: string, status: "approved" | "rejected" | "cancelled", note: string, by: string) {
  const who = by.trim().toLowerCase();
  // Approve and reject need a second person. The raiser may still cancel their own request.
  // The raiser check is also in the update filter, so a hand-made form post cannot get round it.
  const [row] = await dbSelect<ApprovalRow>("app_approvals", `select=raised_by&id=${eq(id)}`);
  if (status !== "cancelled" && row && row.raised_by.trim().toLowerCase() === who) throw new OwnApprovalError();
  const notMine = status === "cancelled" ? "" : `&raised_by=neq.${encodeURIComponent(row?.raised_by ?? who)}`;
  const rows = await dbUpdate<ApprovalRow>("app_approvals", `id=${eq(id)}&status=${eq("pending")}${notMine}`, {
    status,
    decision_note: note.trim().slice(0, 500),
    decided_by: by,
    decided_at: new Date().toISOString(),
  });
  if (rows.length === 0) throw new Error("That request is already closed");
}
