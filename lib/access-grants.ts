// Who may give, change or take away the roles that open every door. Pure rules, no server imports.
import { ROLES } from "@/lib/constants";
import { isCeoApprover } from "@/lib/powers";

/** A role that opens the Access screen (Tech master is one). Whoever holds it could hand out any other role. */
export function opensAccess(role: string): boolean {
  if (role === "owner") return true;
  const def = (ROLES as Record<string, { modules: readonly string[] }>)[role];
  return !!def && def.modules.includes("access");
}

/** Only the owner login and Ata may touch such a role. Another Access user may change everyone else. */
export function mayGrant(actor: { email: string; role: string }, was: string | null, next: string | null): boolean {
  if (actor.role === "owner" || isCeoApprover(actor.email)) return true;
  return !opensAccess(was || "") && !opensAccess(next || "");
}
