import { SESSION_COOKIE, SHOPS } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, readSessionId } from "@/lib/services/auth";
import { touchLogin } from "@/lib/services/login-log";
import { sessionEnded } from "@/lib/services/user-activity";
import { isSignInAllowed, refreshAccess, usersSnapshot } from "@/lib/access-store";
import { getConfig } from "@/lib/config";

/**
 * True for a login locked to one shop (the shared shop logins) while shop logins are read-only, which happens only
 * when SHOP_WRITES_OPEN is "false" (lib/config.ts; open by default). Such a login can open its screens but cannot save. Call refreshAccess() first.
 */
export function isReadOnlyLogin(email: string) {
  if (getConfig().shopWritesOpen) return false;
  const row = usersSnapshot().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  return !!row && SHOPS.some((s) => s.code === row.shop_code);
}

// Every protected page and action comes through here. It refreshes the access snapshot, then rejects a session whose
// person was turned off or removed on /access, even if the 9-hour cookie is still valid. It also marks the session
// as seen for the Users tab (throttled inside touchLogin), and signs out a session that was ended elsewhere.
//
// Shop logins are read-only only when SHOP_WRITES_OPEN is "false": a server action from a shop login is sent to
// /read-only before it can save. Pass { own: true } from an action that only touches the person's own account or
// rebuilds feeds (profile, sign-in keys, check-in, the refresh button); those stay open.
export async function requireUser(opts?: { own?: boolean }) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email) redirect("/login");
  await refreshAccess();
  if (!isSignInAllowed(email)) redirect("/login?e=access");
  if (!opts?.own && isReadOnlyLogin(email) && (await headers()).has("next-action")) redirect("/read-only");
  const sid = readSessionId(token);
  // Ended from the Users screen or from My profile on another device: clear the cookie and go to sign-in.
  if (sid && (await sessionEnded(sid))) redirect("/auth/ended");
  if (sid) await touchLogin(sid);
  return email;
}

/**
 * The same sign-in rule for route handlers, which answer with a status instead of a redirect: the signed-in person's
 * email, or null when there is no session, the person was turned off, or the session was ended elsewhere. With
 * { write: true } a shop login also gets null while shop logins are read-only. The caller still checks the module. A route that
 * wants to say why a shop login was refused calls isReadOnlyLogin itself instead.
 */
export async function sessionEmail(opts?: { write?: boolean }): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email) return null;
  await refreshAccess();
  if (!isSignInAllowed(email)) return null;
  const sid = readSessionId(token);
  if (sid && (await sessionEnded(sid))) return null;
  if (opts?.write && isReadOnlyLogin(email)) return null;
  return email;
}
