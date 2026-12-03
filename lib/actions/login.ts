"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn } from "@/lib/access";
import { SESSION_COOKIE, signSession } from "@/lib/auth";
import { sendSignInCode, verifyEmailCode } from "@/lib/email-code";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^\d{6}$/;

function codeStep(email: string, error?: string) {
  const qs = `step=code&email=${encodeURIComponent(email)}${error ? `&e=${error}` : ""}`;
  return `/login?${qs}`;
}

/**
 * Step 1: emails a 6-digit code. Unknown emails get the same "enter your code" screen with no code sent, so the form
 * does not reveal who has access.
 */
export async function requestCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!EMAIL.test(email)) redirect("/login?e=email");

  if (await canSignIn(email)) {
    const sent = await sendSignInCode(email);
    if (sent !== "ok") redirect(`/login?e=${sent}`);
  }
  redirect(codeStep(email));
}

/** Step 2: checks the code with Supabase, then starts the session. Access is checked again before the cookie is set. */
export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "").replace(/\s/g, "");
  if (!EMAIL.test(email)) redirect("/login?e=email");
  if (!CODE.test(code)) redirect(codeStep(email, "code"));

  if (!(await verifyEmailCode(email, code))) redirect(codeStep(email, "code"));
  if (!(await canSignIn(email))) redirect("/login?e=access");

  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession(email), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 12 * 60 * 60,
  });
  redirect("/");
}

export async function logout() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
