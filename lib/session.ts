import { READ_ONLY_ROLES, SESSION_COOKIE, SHOPS, VIEW_ONLY_ROLES } from "@/lib/constants";
import type { PowerId } from "@/lib/types";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, readSessionId } from "@/lib/services/auth";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { touchLogin } from "@/lib/services/login-log";
import { sessionEnded } from "@/lib/services/user-activity";
import { isSignInAllowed, refreshAccess, usersSnapshot } from "@/lib/access-store";
import { getConfig } from "@/lib/config";
import { isFrozen } from "@/lib/module-freeze";
import { holdsPower } from "@/lib/powers";

/**
 * True for a login locked to one shop (the shared shop logins) while shop logins are read-only, which happens only
 * when SHOP_WRITES_OPEN is "false" (lib/config.ts; open by default). Such a login can open its screens but cannot save. Call refreshAccess() first.
 */
export function isReadOnlyLogin(email: string) {
  if (getConfig().shopWritesOpen) return false;
  const row = usersSnapshot().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  return !!row && SHOPS.some((s) => s.code === row.shop_code);
}

/** True for a role that may look and never save, such as the outside ad agency. Call refreshAccess() first. */
export function isViewOnlyLogin(email: string) {
  const row = usersSnapshot().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  return !!row && VIEW_ONLY_ROLES.has(row.role);
}

/** True for a role that looks across screens and changes nothing but the person's own records (READ_ONLY_ROLES). */
export function isReadOnlyRole(email: string) {
  const row = usersSnapshot().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  return !!row && READ_ONLY_ROLES.has(row.role);
}

/**
 * Why an action is open to a read-only role. Every other action refuses such a login here, so a new action is closed
 * to them until somebody says otherwise. lib/write-guard.test.ts lists the actions that say so.
 *   own    the person's own account (profile, sign-in keys, check-in); also open to a read-only shop login
 *   mine   the person's own record on a shared screen (a task they gave or were given); the action checks whose it is
 *   reads  it only looks something up
 *   power  a named person's power (POWERS in lib/constants.ts) that goes with the person, not their role
 */
export type WriteOpts = { own?: boolean; mine?: boolean; reads?: boolean; power?: PowerId };
const openToReadOnly = (email: string, o?: WriteOpts) => !!(o?.own || o?.mine || o?.reads || (o?.power && holdsPower(email, o.power)));

/** True while saving is closed for this module, or this area of it (NEW_APP_READONLY_MODULES). */
export function isModuleClosed(moduleId: string, area?: string) {
  return isFrozen(getConfig().readonlyModules, moduleId, area);
}

// Every protected page and action comes through here. It refreshes the access snapshot, then rejects a session whose
// person was turned off or removed on /access, even if the 9-hour cookie is still valid. It also marks the session
// as seen for the Users tab (throttled inside touchLogin), and signs out a session that was ended elsewhere. While
// CF_ACCESS_REQUIRED is on it also refuses a request that did not come through Cloudflare Access.
//
// Shop logins are read-only only when SHOP_WRITES_OPEN is "false": a server action from a shop login is sent to
// /read-only before it can save. Pass { own: true } from an action that only touches the person's own account or
// rebuilds feeds (profile, sign-in keys, check-in, the refresh button); those stay open.
//
// Pass { module, area } from an action that saves into a module: while that module (or area) is in NEW_APP_READONLY_MODULES
// (lib/module-freeze.ts) the save is refused for everyone, because the live dashboard still owns the record.
export async function requireUser(opts?: WriteOpts & { module?: string; area?: string }) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email) redirect("/login");
  if (!(await frontDoorOpen(headers))) redirect("/login?e=front");
  await refreshAccess();
  if (!isSignInAllowed(email)) redirect("/login?e=access");
  // every server action, { own: true } ones too: this role saves nothing at all. Signing out does not come through here.
  if (isViewOnlyLogin(email) && (await headers()).has("next-action")) redirect("/read-only?why=role");
  if (isReadOnlyRole(email) && !openToReadOnly(email, opts) && (await headers()).has("next-action")) redirect("/read-only?why=role");
  if (!opts?.own && isReadOnlyLogin(email) && (await headers()).has("next-action")) redirect("/read-only");
  if (opts?.module && !opts.own && isModuleClosed(opts.module, opts.area) && (await headers()).has("next-action")) {
    redirect(`/read-only?why=module&m=${encodeURIComponent(opts.area && isFrozen(getConfig().readonlyModules, "", opts.area) ? opts.area : opts.module)}`);
  }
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
export async function sessionEmail(opts?: { write?: boolean; module?: string; area?: string }): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email || !(await frontDoorOpen(headers))) return null;
  await refreshAccess();
  if (!isSignInAllowed(email)) return null;
  const sid = readSessionId(token);
  if (sid && (await sessionEnded(sid))) return null;
  if (opts?.write && (isReadOnlyLogin(email) || isReadOnlyRole(email))) return null;
  if (opts?.write && opts.module && isModuleClosed(opts.module, opts.area)) return null;
  return email;
}
