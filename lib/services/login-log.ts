// The login log behind the Users tab (/users). One row per sign-in in login_sessions.
//
// The calls here do not throw. startLogin answers null when the row could not be written, and the sign-in is then refused
// (lib/actions/login.ts): a session without a row could not be ended from Users. The other writes fail soft, with a
// warning for the operator. Server-only: uses the service key through lib/live/app-config.ts.
import { LOGIN_LOG_TABLE, TOUCH_EVERY_MS, touched } from "@/lib/constants";
import type { LoginMethod, LoginRow } from "@/lib/types";
import { after } from "next/server";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";
import { dbSelect } from "@/lib/api/db";
import { accessVerified } from "@/lib/services/cf-access";
import { markEnded } from "@/lib/services/user-activity";

/**
 * The client's address, for the attempt limits, the network gate and the log. Only headers the visitor cannot write count:
 *   - Cloudflare's, when the request also carries a valid Access token. Without the token anyone could send it.
 *   - Vercel's own x-vercel-forwarded-for. Vercel sets it on every request and replaces whatever the visitor sent.
 * The last two are for a server that is not on Vercel (npm run dev); on Vercel they are never reached.
 */
export async function clientIp(h: Headers): Promise<string> {
  const cf = h.get("cf-connecting-ip");
  if (cf && (await accessVerified(h))) return cf.trim();
  const vercel = h.get("x-vercel-forwarded-for");
  if (vercel) return vercel.split(",").at(-1)!.trim();
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return (h.get("x-real-ip") || "").trim();
}

/** Opens a log row for a sign-in. Returns its id, or null when it could not be written. */
export async function startLogin(email: string, method: LoginMethod, ip: string, userAgent: string): Promise<string | null> {
  try {
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${LOGIN_LOG_TABLE}`, () => ({
      method: "POST",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify([{ email, method, ip: ip || null, user_agent: userAgent.slice(0, 300) || null }]),
    }));
    if (!res.ok) {
      console.warn(`[login-log] could not record sign-in (HTTP ${res.status})`);
      return null;
    }
    const rows = (await res.json()) as { id?: string }[];
    return rows[0]?.id ?? null;
  } catch (e) {
    console.warn("[login-log] could not record sign-in:", e instanceof Error ? e.message : "unknown error");
    return null;
  }
}

/** Marks a session as seen now. Called on page loads; writes at most once per TOUCH_EVERY_MS per session. */
export async function touchLogin(sid: string): Promise<void> {
  const last = touched.get(sid) ?? 0;
  const now = Date.now();
  if (now - last < TOUCH_EVERY_MS) return;
  touched.set(sid, now);
  if (touched.size > 5000) touched.clear();
  const write = () => touchRow(sid, new Date(now).toISOString());
  try {
    // after the response: a page load never waits on the log write (patch never throws)
    after(write);
  } catch {
    // not inside a request (a script, a test): write now
    await write();
  }
}

/**
 * Moves last_seen_at on an open session only. When no open row matches, the session was ended (from Users, from My
 * profile on another device, or a sign-out elsewhere), so this server marks it and requireUser signs it out at the
 * next page load. A failed request marks nothing. Never throws.
 */
async function touchRow(sid: string, at: string) {
  if (!/^[0-9a-f-]{36}$/i.test(sid)) return;
  try {
    const res = await supabaseRequest(
      `${supabaseBase()}/rest/v1/${LOGIN_LOG_TABLE}?id=eq.${encodeURIComponent(sid)}&signed_out_at=is.null`,
      () => ({
        method: "PATCH",
        headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ last_seen_at: at }),
      }),
    );
    if (!res.ok) {
      console.warn(`[login-log] could not update session (HTTP ${res.status})`);
      return;
    }
    const rows = (await res.json()) as unknown[];
    if (rows.length === 0) markEnded(sid);
  } catch (e) {
    console.warn("[login-log] could not update session:", e instanceof Error ? e.message : "unknown error");
  }
}

/** Closes a session at logout. */
export async function endLogin(sid: string): Promise<void> {
  touched.delete(sid);
  await patch(sid, { signed_out_at: new Date().toISOString() });
}

async function patch(sid: string, body: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/i.test(sid)) return;
  try {
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${LOGIN_LOG_TABLE}?id=eq.${encodeURIComponent(sid)}`, () => ({
      method: "PATCH",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(body),
    }));
    if (!res.ok) console.warn(`[login-log] could not update session (HTTP ${res.status})`);
  } catch (e) {
    console.warn("[login-log] could not update session:", e instanceof Error ? e.message : "unknown error");
  }
}

/** Sign-ins since `since` (newest first), capped so one page load stays small. Empty when the log cannot be read. */
export async function loginsSince(since: Date, limit = 5000): Promise<LoginRow[]> {
  try {
    const cols = "id,email,method,signed_in_at,last_seen_at,signed_out_at,ip,user_agent";
    // dbSelect reads past Supabase's 1000-row page; id breaks ties so the pages do not overlap
    return await dbSelect<LoginRow>(LOGIN_LOG_TABLE, `select=${cols}&signed_in_at=gte.${encodeURIComponent(since.toISOString())}&order=signed_in_at.desc,id.desc&limit=${limit}`);
  } catch (e) {
    console.warn("[login-log] could not read the log:", e instanceof Error ? e.message : "unknown error");
    return [];
  }
}
