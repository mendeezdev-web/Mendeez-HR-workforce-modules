import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "mendeez_session";
const DAY_MS = 12 * 60 * 60 * 1000;

function secret() {
  const s = process.env.AUTH_SECRET || "";
  if (s.length < 16) throw new Error("AUTH_SECRET is missing");
  return s;
}

export function signSession(email: string) {
  const body = Buffer.from(JSON.stringify({ email, exp: Date.now() + DAY_MS })).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token: string | undefined | null): string | null {
  if (!token || !token.includes(".")) return null;
  const dot = token.indexOf(".");
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { email?: string; exp?: number };
    if (!payload.email || !payload.exp || payload.exp < Date.now()) return null;
    return payload.email;
  } catch {
    return null;
  }
}
