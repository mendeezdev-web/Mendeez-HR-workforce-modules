// Who may sign in how. The highest logins (the owner, the tech master and the CEO room) are the ones whose theft would
// cost the most, so they get three things the rest do not: no password path (the emailed code only), an optional network
// gate (lib/services/network-gate.ts), and a second step with the phone's fingerprint or Face ID once a key is added.
// Pure, so the rules can be tested.
import { ipAllowed, type Gate } from "@/lib/services/network-gate";

export const PRIVILEGED_ROLES = new Set(["owner", "techmaster", "aisha"]);

/** The logins the owner chose to keep a password for (PASSWORD_OK_EMAILS, comma list). Empty by default. */
export const passwordAllowed = (email: string, list: string | undefined) => String(list ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean).includes(email.trim().toLowerCase());

/**
 * Whether this login may sign in with a password. Everyone may, unless the owner turns the block on with
 * BLOCK_ADMIN_PASSWORD=true; then the owner, tech master and CEO-room logins need PASSWORD_OK_EMAILS to name them.
 */
export const passwordOkFor = (email: string, block: string | undefined, list: string | undefined) => block !== "true" || passwordAllowed(email, list);

export const isPrivileged = (role: string, isOwnerEmail = false) => isOwnerEmail || PRIVILEGED_ROLES.has(role);

export type SignInFacts = {
  role: string;
  isOwnerEmail: boolean;
  method: "code" | "password";
  ip: string;
  gate: Gate | null;
  /** ADMIN_REQUIRE_KEY=true: a privileged login with no key added cannot sign in at all */
  requireKey: boolean;
  keys: number;
  /** PASSWORD_OK_EMAILS names this login: the owner chose to keep a password for it */
  passwordOk?: boolean;
};

export type SignInDecision = "go" | "key" | "network" | "password" | "needkey";

/** What happens after the code (or password) was right. "key" means the fingerprint / Face ID step comes next. */
export function decideSignIn(f: SignInFacts): SignInDecision {
  if (!isPrivileged(f.role, f.isOwnerEmail)) return "go";
  if (f.method === "password" && !f.passwordOk) return "password";
  if (!ipAllowed(f.ip, f.gate)) return "network";
  if (f.keys > 0) return "key";
  return f.requireKey ? "needkey" : "go";
}
