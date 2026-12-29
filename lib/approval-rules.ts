// Who approves which request (signed off 2026-12-29), and who sees it. Pure, so every rule is tested on its own.
//   foc     Ata
//   po      Ata (quantity and cost), then the finance head (the numbers)
//   petty   the finance head; Ata when the finance head raised it
//   refund  production; Ata when production raised it
// Nobody approves their own request, one person never takes both steps of a purchase order, and only the raiser cancels.
import { isCeoApprover, holdsPower, samePerson } from "@/lib/powers";
import type { ApprovalType } from "@/lib/types";

export type Approver = "ceo" | "finance_head" | "production";
export const APPROVAL_CHAIN: Record<ApprovalType, readonly Approver[]> = {
  foc: ["ceo"],
  po: ["ceo", "finance_head"],
  petty: ["finance_head"],
  refund: ["production"],
};
export const APPROVER_LABEL: Record<Approver, string> = { ceo: "Ata", finance_head: "the finance head", production: "production" };
/** A refund is decided on its photo. */
export const EVIDENCE_REQUIRED: ReadonlySet<ApprovalType> = new Set<ApprovalType>(["refund"]);

export type Who = { email: string; role: string };
export type ApprovalLike = { type: ApprovalType; status: string; raisedBy: string; raisedByRole: string; firstBy: string };

const holds = (who: Who, need: Approver) => (need === "ceo" ? isCeoApprover(who.email) : need === "finance_head" ? holdsPower(who.email, "finance_head") : who.role === "production");
const step = (r: ApprovalLike) => (r.firstBy ? 1 : 0);

/** The approver this request waits for now. Ata stands in when the usual approver is the one asking. */
export function waitingFor(r: ApprovalLike): Approver {
  const need = APPROVAL_CHAIN[r.type][Math.min(step(r), APPROVAL_CHAIN[r.type].length - 1)];
  return APPROVAL_CHAIN[r.type].length === 1 && need !== "ceo" && holds({ email: r.raisedBy, role: r.raisedByRole }, need) ? "ceo" : need;
}

export function mayDecide(r: ApprovalLike, who: Who): boolean {
  return r.status === "pending" && !samePerson(r.raisedBy, who.email) && !samePerson(r.firstBy, who.email) && holds(who, waitingFor(r));
}

export const mayCancel = (r: ApprovalLike, who: Who) => r.status === "pending" && samePerson(r.raisedBy, who.email);

/** People see what they raised, and the types they approve. */
export function maySee(r: ApprovalLike, who: Who): boolean {
  return samePerson(r.raisedBy, who.email) || APPROVAL_CHAIN[r.type].some((need) => holds(who, need)) || holds(who, waitingFor(r));
}

/** True when an approval finishes the request; false when it passes to the next approver. */
export const isLastStep = (r: ApprovalLike) => step(r) + 1 >= APPROVAL_CHAIN[r.type].length;

/** Ata's own FOC, or a purchase order raised by one of its two approvers, could never be finished. */
export const mayRaise = (type: ApprovalType, who: Who) => type === "petty" || type === "refund" || !APPROVAL_CHAIN[type].some((need) => holds(who, need));
