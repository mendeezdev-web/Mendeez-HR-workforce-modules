// The login log behind the Users tab (/users). One row per sign-in in login_sessions (supabase/migrations/0015).
//
// Every call here fails soft: if the table is missing or Supabase is down, the sign-in still works and only the log
// is missing. A warning is logged for the operator. Server-only: uses the service key through lib/live/app-config.ts.
import { after } from "next/server";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";
import { dbSelect } from "@/lib/api/db";

const TABLE = "login_sessions";
/** How often a page load may refresh last_seen_at for one session. Keeps the log from writing on every click. */
const TOUCH_EVERY_MS = 2 * 60 * 1000;
const touched = new Map<string, number>();

export type LoginMethod = "code" | "password";

/** The client's address. Cloudflare's header first, then the first hop of x-forwarded-for, then x-real-ip. */
export function clientIp(h: Headers): string {
  const cf = h.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return (h.get("x-real-ip") || "").trim();
}

/** Opens a log row for a sign-in. Returns its id, or null when it could not be written. */
export async function startLogin(email: string, method: LoginMethod, ip: string, userAgent: string): Promise<string | null> {
  try {
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${TABLE}`, () => ({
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
  const write = () => patch(sid, { last_seen_at: new Date(now).toISOString() });
  try {
    // after the response: a page load never waits on the log write (patch never throws)
    after(write);
  } catch {
    // not inside a request (a script, a test): write now
    await write();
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
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${TABLE}?id=eq.${encodeURIComponent(sid)}`, () => ({
      method: "PATCH",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(body),
    }));
    if (!res.ok) console.warn(`[login-log] could not update session (HTTP ${res.status})`);
  } catch (e) {
    console.warn("[login-log] could not update session:", e instanceof Error ? e.message : "unknown error");
  }
}

export type LoginRow = {
  email: string;
  method: string;
  signed_in_at: string;
  last_seen_at: string;
  signed_out_at: string | null;
  ip: string | null;
  user_agent: string | null;
};

/** Sign-ins since `since` (newest first), capped so one page load stays small. Empty when the log cannot be read. */
export async function loginsSince(since: Date, limit = 5000): Promise<LoginRow[]> {
  try {
    const cols = "email,method,signed_in_at,last_seen_at,signed_out_at,ip,user_agent";
    // dbSelect reads past Supabase's 1000-row page; id breaks ties so the pages do not overlap
    return await dbSelect<LoginRow>(TABLE, `select=${cols}&signed_in_at=gte.${encodeURIComponent(since.toISOString())}&order=signed_in_at.desc,id.desc&limit=${limit}`);
  } catch (e) {
    console.warn("[login-log] could not read the log:", e instanceof Error ? e.message : "unknown error");
    return [];
  }
}
