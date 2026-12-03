"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn } from "@/lib/access";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, signSession } from "@/lib/services/auth";
import { passwordSignIn, sendSignInCode, verifyEmailCode } from "@/lib/services/email-code";
import { clearFailures, isLocked, recordFailure } from "@/lib/services/rate-limit";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^\d{6}$/;
const STAMP = /^\d{1,15}$/;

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
  if (!EMAIL.test(email)) redirect("/login?e=email");
  const resend = formData.get("resend") === "1";
  const now = String(Date.now());

  if (await canSignIn(email)) {
    const result = await sendSignInCode(email);
    // "recent" is not a failure: the code Supabase sent this email in the last minute still works, so show the code
    // screen. A failed resend also stays on the code screen, where the earlier code can still be typed.
    if (result !== "ok" && result !== "recent") redirect(resend ? codeStep(email, now, result) : `/login?e=${result}`);
  }
  redirect(codeStep(email, now));
}

/** Step 2: checks the code with Supabase, then starts the session. Access is checked again before the cookie is set. */
export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "").replace(/\s/g, "");
  if (!EMAIL.test(email)) redirect("/login?e=email");
  const sent = stamp(formData.get("sent"));
  if (!CODE.test(code)) redirect(codeStep(email, sent, "code"));
  if (isLocked(email)) redirect(codeStep(email, sent, "locked"));

  if (!(await verifyEmailCode(email, code))) {
    recordFailure(email);
    redirect(codeStep(email, sent, isLocked(email) ? "locked" : "code"));
  }
  if (!(await canSignIn(email))) redirect("/login?e=access");

  clearFailures(email);
  await startSession(email);
}

/** Sets the session cookie for an email that has passed sign-in. Both sign-in paths end here. */
async function startSession(email: string): Promise<never> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession(email), SESSION_COOKIE_OPTIONS);
  redirect("/");
}

/** Password sign-in (temporary, alongside the email code). Access is checked the same way as for codes. */
export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!EMAIL.test(email)) redirect("/login?e=email");
  if (isLocked(email)) redirect("/login?e=locked");
  if (!password || !(await canSignIn(email))) redirect("/login?e=password");
  if (!(await passwordSignIn(email, password))) {
    recordFailure(email);
    redirect(isLocked(email) ? "/login?e=locked" : "/login?e=password");
  }

  clearFailures(email);
  await startSession(email);
}

export async function logout() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
