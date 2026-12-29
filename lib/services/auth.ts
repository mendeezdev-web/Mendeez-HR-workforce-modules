import { LEGACY_SESSION_MS, SESSION_MS } from "@/lib/constants";
import type { Payload } from "@/lib/types";
import { createHmac, timingSafeEqual } from "node:crypto";
import { assertAuthSecret, getConfig } from "@/lib/config";

/**
 * How the session cookie is set. Secure in production, so the browser only sends it over HTTPS there. Outside
 * production (npm run dev on http://localhost) it is left off so local sign-in keeps working.
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MS / 1000,
  secure: process.env.NODE_ENV === "production",
};

function secret() {
  return assertAuthSecret(getConfig().authSecret);
}

const SID = /^[0-9a-f-]{36}$/i;

/**
 * `sid` is the login_sessions row for this sign-in (lib/services/login-log.ts). A session without one is never made and
 * never accepted: it could not be ended from the Users screen, and nobody would see it there.
 */
export function signSession(email: string, sid: string) {
  if (!SID.test(sid)) throw new Error("a session needs the id of its sign-in record");
  const now = Date.now();
  const payload = { email, iat: now, exp: now + SESSION_MS, sid };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** The signed payload, or null when the token is missing, forged, expired, or has no session id. */
function openSession(token: string | undefined | null): Payload | null {
  if (!token || !token.includes(".")) return null;
  const dot = token.indexOf(".");
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (!payload.email || !payload.exp || payload.exp < Date.now()) return null;
    if (typeof payload.sid !== "string" || !SID.test(payload.sid)) return null;
    // The 9-hour limit counts from sign-in, so it also ends older 12-hour tokens once they pass 9 hours.
    const signedIn = typeof payload.iat === "number" ? payload.iat : payload.exp - LEGACY_SESSION_MS;
    if (signedIn + SESSION_MS < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function readSession(token: string | undefined | null): string | null {
  return openSession(token)?.email ?? null;
}

/** The login_sessions id stored in the token, or null when the token is not a valid session. */
export function readSessionId(token: string | undefined | null): string | null {
  return openSession(token)?.sid ?? null;
}

/**
 * A person's name in a web address (/users/<key>). Addresses end up in browser history, server logs and referrers, so
 * they carry this instead of the email. Keyed with the session secret, so an email cannot be tested against it.
 */
export function userKey(email: string): string {
  return createHmac("sha256", secret()).update(`user-link.${email.trim().toLowerCase()}`).digest("base64url").slice(0, 16);
}

/**
 * A short-lived signed value for one person (the fingerprint / Face ID challenge). `purpose` keeps a challenge made
 * for adding a key from being used to check in, and the other way round.
 */
export function signShort(email: string, purpose: string, value: string, ms: number): string {
  const body = Buffer.from(JSON.stringify({ e: email, p: purpose, v: value, x: Date.now() + ms })).toString("base64url");
  const sig = createHmac("sha256", secret()).update(`short.${body}`).digest("base64url");
  return `${body}.${sig}`;
}

/** The value signed by signShort, or null when it is missing, forged, expired, or for another person or purpose. */
export function openShort(token: string | undefined | null, email: string, purpose: string): string | null {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".", 2);
  const expected = createHmac("sha256", secret()).update(`short.${body}`).digest("base64url");
  const a = Buffer.from(sig || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { e?: string; p?: string; v?: string; x?: number };
    if (p.e !== email || p.p !== purpose || typeof p.v !== "string" || !p.x || p.x < Date.now()) return null;
    return p.v;
  } catch {
    return null;
  }
}

/** Whose value a signShort token holds, with the value: for a step where the token itself says who the person is. */
export function openShortOwner(token: string | undefined | null, purpose: string): { email: string; value: string } | null {
  try {
    const email = String(JSON.parse(Buffer.from(String(token || "").split(".")[0], "base64url").toString("utf8")).e || "");
    const value = email ? openShort(token, email, purpose) : null;
    return value === null ? null : { email, value };
  } catch {
    return null;
  }
}
