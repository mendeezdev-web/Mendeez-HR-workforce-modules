"use server";

import { CODE, CODE_STEP_COOKIE, CODE_STEP_MS, EMAIL_RE, SESSION_COOKIE, STAMP } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn } from "@/lib/access";
import { openShortOwner, readSessionId, SESSION_COOKIE_OPTIONS, signSession, signShort } from "@/lib/services/auth";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { passwordSignIn, sendSignInCode, verifyEmailCode } from "@/lib/services/email-code";
import { clientIp, endLogin, startLogin } from "@/lib/services/login-log";
import { allowAttempt, clearAttempts, lockedOut } from "@/lib/services/login-guard";
import { recordEvent } from "@/lib/services/user-activity";
import { mobileSignIn, normMobile } from "@/lib/services/staff-logins";
import { person } from "@/lib/access";
import { getConfig } from "@/lib/config";
import { parseGate } from "@/lib/services/network-gate";
import { passwordOpenFor } from "@/lib/services/password-rule";
import { decideSignIn, isPrivileged, type SignInDecision } from "@/lib/sign-in-rules";
import { authenticationOptions, passkeysOf, verifyAuthentication } from "@/lib/services/staff-passkeys";
import type { AuthenticationResponseJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";

/** Every sign-in step starts here: the visitor's network address, or away when the request skipped the front door. */
async function arrive(): Promise<string> {
  if (!(await frontDoorOpen(headers))) redirect("/login?e=front");
  return clientIp(await headers());
}

/** A cookie for one step of signing in: only the server reads it, and only for a while. */
const stepCookie = (ms: number) => ({ httpOnly: true, path: "/", maxAge: ms / 1000, secure: process.env.NODE_ENV === "production" });

/**
 * Goes to the code screen. The email travels in a signed cookie and not in the address, because addresses are kept in
 * browser history and server logs. `sent` marks one send: the page restarts the wait on "Resend code" whenever it
 * changes, and keeps counting when it stays the same (after a wrong code).
 */
async function codeStep(email: string, sent: string, error?: string): Promise<never> {
  (await cookies()).set(CODE_STEP_COOKIE, signShort(email, "code-step", sent, CODE_STEP_MS), { ...stepCookie(CODE_STEP_MS), sameSite: "lax" });
  redirect(`/login?step=code${error ? `&e=${error}` : ""}`);
}

/** The send marker the code screen passes back. Digits only. */
function stamp(value: FormDataEntryValue | null) {
  const s = String(value || "");
  return STAMP.test(s) ? s : "";
}

/**
 * Step 1, and "Resend code" on step 2: emails a 6-digit code. Unknown emails get the same "enter your code" screen
 * with no code sent, so the form does not reveal who has access.
 */
export async function requestCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) redirect("/login?e=email");
  const now = String(Date.now());
  // Counted for every email, known or not, so the limit does not reveal who has access either.
  if (!(await allowAttempt("send", email, await arrive()))) return codeStep(email, now, "rate");

  if (await canSignIn(email)) {
    const result = await sendSignInCode(email);
    // "recent" means the code Supabase sent in the last minute still works. Any other failure goes to the same code
    // screen as an unknown email, so the page does not reveal who has access. The reason is logged for the operator.
    if (result !== "ok" && result !== "recent") console.warn(`[login] no sign-in code sent (${result})`);
  }
  return codeStep(email, now);
}

/** Step 2: checks the code with Supabase, then starts the session. Access is checked again before the cookie is set. */
export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "").replace(/\s/g, "");
  if (!EMAIL_RE.test(email)) redirect("/login?e=email");
  const sent = stamp(formData.get("sent"));
  const ip = await arrive();
  if (!CODE.test(code)) return codeStep(email, sent, "code");
  // Counted before Supabase is asked, so parallel requests cannot all pass the check before any of them is counted.
  if (!(await allowAttempt("email", email, ip))) return codeStep(email, sent, "locked");

  if (!(await verifyEmailCode(email, code))) {
    const locked = await lockedOut("email", email, ip);
    await noteFailure(email, "wrong or expired code", locked);
    return codeStep(email, sent, locked ? "locked" : "code");
  }
  if (!(await canSignIn(email))) redirect("/login?e=access");

  await clearAttempts("email", email, ip);
  await clearAttempts("send", email, ip);
  await afterProof(email, "code", ip);
}

const MFA_COOKIE = "mz_mfa";
const MFA_MS = 5 * 60_000;

/** The highest logins pass through here once their code is right: network gate, then the fingerprint / Face ID step. */
async function afterProof(email: string, method: "code" | "password", ip: string): Promise<never> {
  const owner = email === getConfig().ownerEmail;
  const role = person(email)?.role || "";
  const keys = isPrivileged(role, owner) ? (await passkeysOf(email).catch(() => [])).length : 0;
  const decision: SignInDecision = decideSignIn({ role, isOwnerEmail: owner, method, ip, gate: parseGate(process.env.ADMIN_SIGNIN_IPS), requireKey: process.env.ADMIN_REQUIRE_KEY === "true", keys, passwordOk: passwordOpenFor(email, "password") });
  if (decision === "network") {
    await noteFailure(email, "sign-in from outside the approved network", false);
    redirect("/login?e=network");
  }
  if (decision === "needkey") redirect("/login?e=needkey");
  if (decision === "password") redirect("/login?e=password");
  if (decision === "key") {
    const jar = await cookies();
    jar.set(MFA_COOKIE, signShort(email, "mfa", method, MFA_MS), { ...stepCookie(MFA_MS), sameSite: "strict" });
    redirect("/login/key");
  }
  return startSession(email, method);
}

/** The person who passed the code and is waiting at the fingerprint step, or null. */
async function pendingKey(): Promise<{ email: string; method: "code" | "password" } | null> {
  const who = openShortOwner((await cookies()).get(MFA_COOKIE)?.value, "mfa");
  return who && (who.value === "code" || who.value === "password") ? { email: who.email, method: who.value } : null;
}

/** Step 1 of the fingerprint step: the phone or laptop is asked to unlock one of the person's keys. */
export async function loginKeyOptionsAction(): Promise<{ ok: true; options: PublicKeyCredentialRequestOptionsJSON } | { ok: false }> {
  const who = await pendingKey();
  if (!who) return { ok: false };
  try {
    return { ok: true, options: await authenticationOptions(who.email, "login") };
  } catch {
    return { ok: false };
  }
}

/** Step 2: the key's answer is checked; only then does the session start. */
export async function loginKeyFinishAction(response: AuthenticationResponseJSON): Promise<{ ok: false }> {
  const ip = await arrive();
  const who = await pendingKey();
  if (!who) redirect("/login?e=key");
  if (!(await allowAttempt("key", who!.email, ip))) redirect("/login?e=locked");
  let verified = false;
  try {
    verified = await verifyAuthentication(who!.email, response, "login");
  } catch {
    verified = false;
  }
  if (!verified) {
    await noteFailure(who!.email, "wrong or expired fingerprint step", false);
    return { ok: false };
  }
  await clearAttempts("key", who!.email, ip);
  (await cookies()).delete(MFA_COOKIE);
  return startSession(who!.email, who!.method);
}

/**
 * Logs a failed sign-in for the person's Security list (Users > person, My profile). Only for emails that have
 * access: unknown emails are not logged, so the log cannot be filled by strangers typing addresses.
 */
async function noteFailure(email: string, why: string, locked: boolean) {
  if (!(await canSignIn(email))) return;
  const h = await headers();
  const detail = locked ? `${why}; this address is locked for 15 minutes` : why;
  await recordEvent({ email, kind: "signin_failed", detail, ip: await clientIp(h), userAgent: h.get("user-agent") });
}

/**
 * Sets the session cookie for an email that has passed sign-in. Every sign-in path ends here. The sign-in must be on
 * record first: a session without a record could not be ended from the Users screen.
 */
async function startSession(email: string, method: "code" | "password"): Promise<never> {
  const h = await headers();
  const sid = await startLogin(email, method, await clientIp(h), h.get("user-agent") || "");
  if (!sid) return redirect("/login?e=record");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession(email, sid), SESSION_COOKIE_OPTIONS);
  jar.delete(CODE_STEP_COOKIE);
  redirect("/");
}

/**
 * Email and password: shops until SHOP_PASSWORD_UNTIL, and head office only while BLOCK_ADMIN_PASSWORD=false (for a day
 * the emailed codes do not arrive) or for a login PASSWORD_OK_EMAILS names. Access is checked the same way as for codes.
 */
export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const ip = await arrive();
  if (!EMAIL_RE.test(email)) redirect("/login?e=email");
  // Refused before the password is looked at, with the message of a wrong password.
  if (!password || !(await canSignIn(email)) || !passwordOpenFor(email, "password")) redirect("/login?e=password");
  // Counted before the password is checked; see verifyCode.
  if (!(await allowAttempt("email", email, ip))) redirect("/login?e=locked");
  if (!(await passwordSignIn(email, password))) {
    const locked = await lockedOut("email", email, ip);
    await noteFailure(email, "wrong password", locked);
    redirect(locked ? "/login?e=locked" : "/login?e=password");
  }

  await clearAttempts("email", email, ip);
  await afterProof(email, "password", ip);
}

/**
 * Mobile number + password: staff logins (set on Users > Staff logins), and shops until SHOP_PASSWORD_UNTIL. A head-office
 * login is refused even with the right password. The attempt counter is per number, like the email paths. Access is
 * checked the same way: a login turned off on Access cannot sign in by mobile either.
 */
export async function signInWithMobile(formData: FormData) {
  const mobile = normMobile(String(formData.get("mobile") || ""));
  const password = String(formData.get("password") || "");
  if (!mobile || !password) redirect("/login?mode=mobile&e=mobile");
  const ip = await arrive();
  if (!(await allowAttempt("mobile", mobile, ip))) redirect("/login?mode=mobile&e=locked");
  let email = "";
  try {
    email = await mobileSignIn(mobile, password);
  } catch {
    redirect("/login?mode=mobile&e=send");
  }
  if (!email) {
    redirect((await lockedOut("mobile", mobile, ip)) ? "/login?mode=mobile&e=locked" : "/login?mode=mobile&e=mobile");
  }
  if (!(await canSignIn(email)) || !passwordOpenFor(email, "mobile")) redirect("/login?mode=mobile&e=mobile");
  await clearAttempts("mobile", mobile, ip);
  // Logged as a password sign-in: login_sessions.method may only allow "code" and "password".
  await startSession(email, "password");
}

export async function logout() {
  const jar = await cookies();
  const sid = readSessionId(jar.get(SESSION_COOKIE)?.value);
  if (sid) await endLogin(sid);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
