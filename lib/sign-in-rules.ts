// Who may sign in how. Every login is one of three kinds:
//   staff  role "staff": a mobile number and a password. Most have no email address, so a code cannot reach them.
//   shop   role "outlet", or any login locked to one shop: as today until SHOP_PASSWORD_UNTIL, then the emailed code only.
//   head   everybody else, outside people included: the emailed code only (BLOCK_ADMIN_PASSWORD=false switches that off).
// The highest logins (the owner, the tech master and the CEO room) are the ones whose theft would cost the most, so they
// also get an optional network gate (lib/services/network-gate.ts), and a second step with the phone's fingerprint or
// Face ID once a key is added. Pure, so the rules can be tested. lib/services/password-rule.ts looks the facts up.
import { ipAllowed, type Gate } from "@/lib/services/network-gate";

export const PRIVILEGED_ROLES = new Set(["owner", "techmaster", "aisha"]);

/** The logins the owner chose to keep a password for (PASSWORD_OK_EMAILS, comma list). Empty by default. */
export const passwordAllowed = (email: string, list: string | undefined) => String(list ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean).includes(email.trim().toLowerCase());

export const isPrivileged = (role: string, isOwnerEmail = false) => isOwnerEmail || PRIVILEGED_ROLES.has(role);

export type LoginKind = "head" | "shop" | "staff";

/** `shop` is the shop the login is locked to, or "". An unknown role counts as head office: the strictest rule. */
export function loginKind(role: string, shop: string, isOwnerEmail = false): LoginKind {
  if (isPrivileged(role, isOwnerEmail)) return "head";
  if (role === "staff") return "staff";
  return role === "outlet" || shop ? "shop" : "head";
}

export type PasswordFacts = {
  kind: LoginKind;
  privileged: boolean;
  path: "password" | "mobile";
  /** false only while BLOCK_ADMIN_PASSWORD=false */
  blockHeadOffice: boolean;
  /** PASSWORD_OK_EMAILS names this login */
  named: boolean;
  /** SHOP_PASSWORD_UNTIL, the last day shops may use a password; "" = no end date */
  shopUntil: string;
  /** today in Pakistan, YYYY-MM-DD */
  today: string;
};

/** Whether this login may sign in by email and password, or by mobile number and password. */
export function mayUsePassword(f: PasswordFacts): boolean {
  if (f.kind === "staff") return true;
  if (f.kind === "shop") return !f.shopUntil || f.today <= f.shopUntil;
  // The mobile path has no fingerprint step and no network gate, so the highest logins never get it.
  if (f.path === "mobile") return !f.blockHeadOffice && !f.privileged;
  return !f.blockHeadOffice || f.named;
}

export type SignInFacts = {
  role: string;
  isOwnerEmail: boolean;
  method: "code" | "password";
  ip: string;
  gate: Gate | null;
  /** ADMIN_REQUIRE_KEY=true: a privileged login with no key added cannot sign in at all */
  requireKey: boolean;
  keys: number;
  /** mayUsePassword said yes for this login */
  passwordOk?: boolean;
};

export type SignInDecision = "go" | "key" | "network" | "password" | "needkey";

/** What happens after the code (or password) was right. "key" means the fingerprint / Face ID step comes next. */
export function decideSignIn(f: SignInFacts): SignInDecision {
  if (f.method === "password" && !f.passwordOk) return "password";
  if (!isPrivileged(f.role, f.isOwnerEmail)) return "go";
  if (!ipAllowed(f.ip, f.gate)) return "network";
  if (f.keys > 0) return "key";
  return f.requireKey ? "needkey" : "go";
}
