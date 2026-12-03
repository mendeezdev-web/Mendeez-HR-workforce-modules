// Sign-in by emailed 6-digit code through Supabase Auth. Supabase emails the code (the "Magic Link" and "Confirm signup"
// templates must contain {{ .Token }}). The person types it on /login, and verifyEmailCode asks Supabase to check it and
// tell us which email it belongs to. Only people who may sign in get a code: lib/actions/login.ts checks canSignIn first.
//
// Server-only. Uses SUPABASE_PUBLISHABLE_KEY (the public key) and falls back to the service key if it is not set. The
// service key also creates the Auth account the first time an allowed person signs in, since public signups are off.
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";

function apiKey() {
  return (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
}

/** "recent" means Supabase already emailed this address a code in the last minute, so it did not send another. */
export type SendResult = "ok" | "recent" | "rate" | "config" | "send";

type AuthError = { msg?: string; error_description?: string; message?: string; error_code?: string };

function errorText(err: AuthError) {
  return err.msg || err.error_description || err.message || "";
}

function askForCode(key: string, email: string) {
  return supabaseRequest(`${supabaseBase()}/auth/v1/otp`, () => ({
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: true }),
  }));
}

/**
 * Creates the Supabase Auth account for an email the app already allows (the caller has checked canSignIn). Needed
 * because the project has public signups turned off, so /otp will not create the account itself. An account that
 * already exists counts as success.
 */
async function createAuthUser(email: string): Promise<boolean> {
  if (!process.env.SUPABASE_SERVICE_KEY) return false;
  const res = await supabaseRequest(`${supabaseBase()}/auth/v1/admin/users`, () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({ email, email_confirm: true }),
  }));
  if (res.ok) return true;
  const err = (await res.json().catch(() => ({}))) as AuthError;
  if (err.error_code === "email_exists" || /already (been )?registered/i.test(errorText(err))) return true;
  console.warn(`[email-code] creating the auth account failed with HTTP ${res.status}: ${errorText(err) || "no message"}`);
  return false;
}

/**
 * Asks Supabase to email a sign-in code. Only call it for an email that may sign in: when Supabase refuses because
 * public signups are off and this person has no account yet, it creates the account and asks again.
 */
export async function sendSignInCode(email: string): Promise<SendResult> {
  const key = apiKey();
  if (!key || !process.env.SUPABASE_URL) return "config";
  try {
    let res = await askForCode(key, email);
    let err: AuthError = {};
    if (!res.ok) {
      err = (await res.json().catch(() => ({}))) as AuthError;
      const signupsOff = err.error_code === "signup_disabled" || /signups? not allowed/i.test(errorText(err));
      if (signupsOff && (await createAuthUser(email))) {
        res = await askForCode(key, email);
        err = res.ok ? {} : ((await res.json().catch(() => ({}))) as AuthError);
      }
    }
    if (res.ok) return "ok";
    if (res.status === 429) {
      // Supabase answers 429 for two different limits. "...you can only request this after N seconds" is the
      // one-code-per-minute rule for this email: a second request (a double click, or Resend pressed early) arrived
      // while the first code is still fresh. Any other 429 is the project-wide limit on emails.
      return /after \d+ seconds/i.test(errorText(err)) ? "recent" : "rate";
    }
    console.warn(`[email-code] send failed with HTTP ${res.status}: ${errorText(err) || "no message"}`);
    return "send";
  } catch (e) {
    console.warn("[email-code] send failed:", e instanceof Error ? e.message : "unknown error");
    return "send";
  }
}

/**
 * True when Supabase accepts the code for this email. A wrong, expired, or superseded code returns false. Supabase uses
 * different verify types for new and existing accounts, so both are tried. The code itself is never logged.
 */
export async function verifyEmailCode(email: string, code: string): Promise<boolean> {
  const key = apiKey();
  if (!key || !process.env.SUPABASE_URL || !email || !code) return false;
  for (const type of ["email", "magiclink"] as const) {
    try {
      const res = await supabaseRequest(`${supabaseBase()}/auth/v1/verify`, () => ({
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify({ type, email, token: code }),
      }));
      if (res.ok) {
        const body = (await res.json()) as { user?: { email?: string } };
        if ((body.user?.email || "").trim().toLowerCase() === email) return true;
        console.warn(`[email-code] verify (${type}) returned a session for a different email`);
        continue;
      }
      const err = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string; message?: string };
      console.warn(`[email-code] verify (${type}) failed with HTTP ${res.status}: ${err.msg || err.error_description || err.message || "no message"}`);
    } catch (e) {
      console.warn(`[email-code] verify (${type}) error:`, e instanceof Error ? e.message : "unknown error");
    }
  }
  return false;
}

/** True when Supabase accepts this email and password. Used for the password sign-in on /login. */
export async function passwordSignIn(email: string, password: string): Promise<boolean> {
  const key = apiKey();
  if (!key || !process.env.SUPABASE_URL || !email || !password) return false;
  try {
    const res = await supabaseRequest(`${supabaseBase()}/auth/v1/token?grant_type=password`, () => ({
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }));
    if (res.ok) {
      const body = (await res.json()) as { user?: { email?: string } };
      return (body.user?.email || "").trim().toLowerCase() === email;
    }
    return false;
  } catch {
    return false;
  }
}
