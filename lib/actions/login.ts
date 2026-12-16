"use server";

import { CODE, EMAIL_RE, SESSION_COOKIE, STAMP } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn } from "@/lib/access";
import { readSessionId, SESSION_COOKIE_OPTIONS, signSession } from "@/lib/services/auth";
import { passwordSignIn, sendSignInCode, verifyEmailCode } from "@/lib/services/email-code";
import { clientIp, endLogin, startLogin } from "@/lib/services/login-log";
import { allowAttempt, clearAttempts, lockedOut } from "@/lib/services/login-guard";
import { recordEvent } from "@/lib/services/user-activity";
import { mobileSignIn, normMobile } from "@/lib/services/staff-logins";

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
  await startSession(email, "code");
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
  // Counted before the password is checked; see verifyCode.
  const ip = clientIp(await headers());
  if (!(await allowAttempt(email, ip))) redirect("/login?e=locked");
  if (!(await passwordSignIn(email, password))) {
    const locked = await lockedOut(email, ip);
    await noteFailure(email, "wrong password", locked);
    redirect(locked ? "/login?e=locked" : "/login?e=password");
  }

  await clearAttempts(email, ip);
  await startSession(email, "password");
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
  if (!(await canSignIn(email))) redirect("/login?mode=mobile&e=mobile");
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
