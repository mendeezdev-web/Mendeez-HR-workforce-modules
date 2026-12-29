// The powers that belong to named people rather than to a role: the one place their emails are written (POWERS in
// lib/constants.ts). Pure, no server imports.
import { POWERS } from "@/lib/constants";
import type { PowerId } from "@/lib/types";

const addr = (email: string | null | undefined) => String(email || "").trim().toLowerCase();

export function holdsPower(email: string | null | undefined, power: PowerId): boolean {
  return (POWERS[power].emails as readonly string[]).includes(addr(email));
}

/** Ata, on either login. Screen access does not matter: a tech login that opens every screen is not on this list. */
export const isCeoApprover = (email: string | null | undefined) => holdsPower(email, "ceo_approver");

/** True for one person, also when they use two logins: Ata's two count as one, so one cannot approve the other's request. */
export function samePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!addr(a) || !addr(b)) return false;
  return addr(a) === addr(b) || (isCeoApprover(a) && isCeoApprover(b));
}
