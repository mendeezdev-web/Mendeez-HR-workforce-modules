// Who may decide or cancel a request on the Approvals page. Pure, so it can be tested; the people are in lib/constants.ts.
import { APPROVAL_ADMINS, APPROVAL_DECIDERS } from "@/lib/constants";

const low = (s: string) => String(s || "").trim().toLowerCase();

/** May approve or reject this type. An unknown type is left to the admins. */
export function mayDecide(email: string, type: string): boolean {
  const who = low(email);
  if (APPROVAL_ADMINS.has(who)) return true;
  return Object.hasOwn(APPROVAL_DECIDERS, type) && APPROVAL_DECIDERS[type as keyof typeof APPROVAL_DECIDERS].includes(who);
}

/** May cancel a waiting request: the person who raised it, or an admin. */
export const mayCancel = (email: string, raisedBy: string) => !!low(email) && (low(raisedBy) === low(email) || APPROVAL_ADMINS.has(low(email)));
