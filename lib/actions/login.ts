"use server";

import { CODE, EMAIL_RE, SESSION_COOKIE, STAMP } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn } from "@/lib/access";
import { readSessionId, SESSION_COOKIE_OPTIONS, signSession } from "@/lib/services/auth";
import { passwordSignIn, sendSignInCode, verifyEmailCode } from "@/lib/services/email-code";
import { clientIp, endLogin, startLogin } from "@/lib/services/login-log";
import { allowAttempt, clearAttempts, lockedOut, SEND } from "@/lib/services/login-guard";
import { recordEvent } from "@/lib/services/user-activity";
import { mobileSignIn, normMobile } from "@/lib/services/staff-logins";
import { person } from "@/lib/access";
import { getConfig } from "@/lib/config";
import { openShort, signShort } from "@/lib/services/auth";
import { parseGate } from "@/lib/services/network-gate";
import { decideSignIn, isPrivileged, passwordOkFor, type SignInDecision } from "@/lib/sign-in-rules";
import { authenticationOptions, passkeysOf, verifyAuthentication } from "@/lib/services/staff-passkeys";
import type { AuthenticationResponseJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";

/**
 * The code screen. `sent` marks one send: the page restarts the wait on "Resend code" whenever it changes, and keeps
 * counting when it stays the same (after a wrong code).
 */
function codeStep(email: string, sent: string, error?: string) {
  const qs = `step=code&email=${encodeURIComponent(email)}${sent ? `&sent=${sent}` : ""}${error ? `&e=${error}` : ""}`;
  return `/login?${qs}`;
}

/** The send marker the code screen passes back. Digits only, so nothing else can ride along in the redirect URL. */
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
  // before the access check, so the answer is the same for an email that has no access
  if (!(await allowAttempt(SEND + email, clientIp(await headers())))) redirect(codeStep(email, now, "locked"));

  if (await canSignIn(email)) {
    const result = await sendSignInCode(email);
    // "recent" means the code Supabase sent in the last minute still works. Any other failure goes to the same code
    // screen as an unknown email, so the page does not reveal who has access. The reason is logged for the operator.
    if (result !== "ok" && result !== "recent") console.warn(`[login] no sign-in code sent (${result})`);
  }
  redirect(codeStep(email, now));
}

/** Step 2: checks the code with Supabase, then starts the session. Access is checked again before the cookie is set. */
export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "").replace(/\s/g, "");
  if (!EMAIL_RE.test(email)) redirect("/login?e=email");
  const sent = stamp(formData.get("sent"));
  if (!CODE.test(code)) redirect(codeStep(email, sent, "code"));
  // Counted before Supabase is asked, so parallel requests cannot all pass the check before any of them is counted.
  const ip = clientIp(await headers());
  if (!(await allowAttempt(email, ip))) redirect(codeStep(email, sent, "locked"));

  if (!(await verifyEmailCode(email, code))) {
    const locked = await lockedOut(email, ip);
    await noteFailure(email, "wrong or expired code", locked);
    redirect(codeStep(email, sent, locked ? "locked" : "code"));
  }
  if (!(await canSignIn(email))) redirect("/login?e=access");

  await clearAttempts(email, ip);
  await afterProof(email, "code", ip);
}

const MFA_COOKIE = "mz_mfa";
const MFA_MS = 5 * 60_000;

/** The highest logins pass through here once their code is right: network gate, then the fingerprint / Face ID step. */
async function afterProof(email: string, method: "code" | "password", ip: string): Promise<never> {
  const owner = email === getConfig().ownerEmail;
  const role = person(email)?.role || "";
  // A key list that cannot be read stops the sign-in: treating it as "no keys" would skip the fingerprint step.
  let keys = 0;
  if (isPrivileged(role, owner)) {
    try {
      keys = (await passkeysOf(email, true)).length;
    } catch (e) {
      console.error("[login] key list not readable:", e instanceof Error ? e.message : "failed");
      redirect("/login?e=keys");
    }
  }
  const decision: SignInDecision = decideSignIn({ role, isOwnerEmail: owner, method, ip, gate: parseGate(process.env.ADMIN_SIGNIN_IPS), requireKey: process.env.ADMIN_REQUIRE_KEY === "true", keys, passwordOk: passwordOkFor(email, process.env.BLOCK_ADMIN_PASSWORD, process.env.PASSWORD_OK_EMAILS) });
  if (decision === "network") {
    await noteFailure(email, "sign-in from outside the approved network", false);
    redirect("/login?e=network");
  }
  if (decision === "needkey") redirect("/login?e=needkey");
  if (decision === "password") redirect("/login?e=password");
  if (decision === "key") {
    const jar = await cookies();
    jar.set(MFA_COOKIE, signShort(email, "mfa", method, MFA_MS), { httpOnly: true, sameSite: "strict", path: "/", maxAge: MFA_MS / 1000, secure: process.env.NODE_ENV === "production" });
    redirect("/login/key");
  }
  await startSession(email, method);
  redirect("/");
}

/** The person who passed the code and is waiting at the fingerprint step, or null. */
async function pendingKey(): Promise<{ email: string; method: "code" | "password" } | null> {
  const token = (await cookies()).get(MFA_COOKIE)?.value;
  const email = token ? safeEmail(token) : "";
  const method = email ? openShort(token, email, "mfa") : null;
  return email && (method === "code" || method === "password") ? { email, method } : null;
}

function safeEmail(token: string): string {
  try {
    return String(JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8")).e || "");
  } catch {
    return "";
  }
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
  const who = await pendingKey();
  if (!who) redirect("/login?e=key");
  const ip = clientIp(await headers());
  if (!(await allowAttempt(`key:${who!.email}`, ip))) redirect("/login?e=locked");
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
  await clearAttempts(`key:${who!.email}`, ip);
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
  await recordEvent({ email, kind: "signin_failed", detail, ip: clientIp(h), userAgent: h.get("user-agent") });
}

/** Sets the session cookie for an email that has passed sign-in. Both sign-in paths end here. */
async function startSession(email: string, method: "code" | "password"): Promise<never> {
  const h = await headers();
  const sid = await startLogin(email, method, clientIp(h), h.get("user-agent") || "");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession(email, sid ?? undefined), SESSION_COOKIE_OPTIONS);
  redirect("/");
}

/** Password sign-in (temporary, alongside the email code). Access is checked the same way as for codes. */
export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!EMAIL_RE.test(email)) redirect("/login?e=email");
  if (!password || !(await canSignIn(email))) redirect("/login?e=password");
  // Every login may use a password. With BLOCK_ADMIN_PASSWORD=true the highest logins lose it (unless PASSWORD_OK_EMAILS names them); same message as a wrong password.
  if (isPrivileged(person(email)?.role || "", email === getConfig().ownerEmail) && !passwordOkFor(email, process.env.BLOCK_ADMIN_PASSWORD, process.env.PASSWORD_OK_EMAILS)) redirect("/login?e=password");
  // Counted before the password is checked; see verifyCode.
  const ip = clientIp(await headers());
  if (!(await allowAttempt(email, ip))) redirect("/login?e=locked");
  if (!(await passwordSignIn(email, password))) {
    const locked = await lockedOut(email, ip);
    await noteFailure(email, "wrong password", locked);
    redirect(locked ? "/login?e=locked" : "/login?e=password");
  }

  await clearAttempts(email, ip);
  await afterProof(email, "password", ip);
}

/**
 * Mobile number + password (staff logins, set on Users > Staff logins). The attempt counter is per number, like the
 * email paths. Access is checked the same way: a login turned off on Access cannot sign in by mobile either.
 */
export async function signInWithMobile(formData: FormData) {
  const mobile = normMobile(String(formData.get("mobile") || ""));
  const password = String(formData.get("password") || "");
  if (!mobile || !password) redirect("/login?mode=mobile&e=mobile");
  const key = `mobile:${mobile}`;
  const ip = clientIp(await headers());
  if (!(await allowAttempt(key, ip))) redirect("/login?mode=mobile&e=locked");
  let email = "";
  try {
    email = await mobileSignIn(mobile, password);
  } catch {
    redirect("/login?mode=mobile&e=send");
  }
  if (!email) {
    redirect((await lockedOut(key, ip)) ? "/login?mode=mobile&e=locked" : "/login?mode=mobile&e=mobile");
  }
  if (!(await canSignIn(email)) || isPrivileged(person(email)?.role || "", email === getConfig().ownerEmail)) redirect("/login?mode=mobile&e=mobile");
  await clearAttempts(key, ip);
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
