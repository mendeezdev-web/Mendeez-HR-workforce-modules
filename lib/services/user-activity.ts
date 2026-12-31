// What people do after they sign in: the pages they open (their journey), failed sign-ins on their email, and
// sessions ended from the Users screen or My profile. Rows live in user_events (scripts/sql/user-events.sql); the
// sign-ins themselves stay in login_sessions (lib/services/login-log.ts).
//
// Every write fails soft, like the login log: a missing table or a Supabase outage never stops a page or a sign-in.
// Reads say whether the table could be read (`ready`), so a screen can tell "nothing happened" from "not set up".
// Server-only: uses the service key through lib/live/app-config.ts.
import {
  EVENTS_RETRY_MS,
  LOGIN_LOG_TABLE,
  MODULES,
  NAV_CHILDREN,
  PAGE_TIME_CAP_MS,
  SESSION_CHECK_MS,
  SESSION_MS,
  TRACK_DEDUPE_MS,
  TRACK_PARAMS,
  USER_EVENTS_TABLE,
  userActivityStore as store,
} from "@/lib/constants";
import type { Device, JourneyStep, LoginRow, SessionView, UserEvent, UserEventKind, UserEventsRead } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";

const SID_RE = /^[0-9a-f-]{36}$/i;

// ---- writing ----

/** Adds one row to the events table. Never throws. Stops trying for a while when the table does not exist. */
export async function recordEvent(e: {
  email: string;
  kind: UserEventKind;
  sid?: string | null;
  path?: string | null;
  detail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  if (Date.now() < store.missingUntil) return;
  try {
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${USER_EVENTS_TABLE}`, () => ({
      method: "POST",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify([
        {
          email: e.email.toLowerCase(),
          kind: e.kind,
          sid: e.sid && SID_RE.test(e.sid) ? e.sid : null,
          path: e.path ? e.path.slice(0, 300) : null,
          detail: e.detail ? e.detail.slice(0, 300) : null,
          ip: e.ip || null,
          user_agent: e.userAgent ? e.userAgent.slice(0, 300) : null,
        },
      ]),
      // one try: an insert repeated after a dropped connection would log the step twice
    }), 1);
    if (res.status === 404) {
      store.missingUntil = Date.now() + EVENTS_RETRY_MS;
      console.warn("[user-activity] the user_events table is missing; run scripts/sql/user-events.sql");
      return;
    }
    if (!res.ok) console.warn(`[user-activity] could not record ${e.kind} (HTTP ${res.status})`);
  } catch (err) {
    console.warn("[user-activity] could not record:", err instanceof Error ? err.message : "unknown error");
  }
}

/**
 * The part of a visited address worth keeping: the path plus the few params that pick a tab or a shop. Searches and
 * anything else are dropped, so the log does not collect what people typed. Null for addresses that are not pages.
 */
export function cleanPath(raw: string): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(raw, "http://x");
  } catch {
    return null;
  }
  const path = url.pathname;
  if (path.startsWith("/api/") || path.startsWith("/_next/") || path === "/login" || path.startsWith("/auth/")) return null;
  const keep = new URLSearchParams();
  for (const name of TRACK_PARAMS) {
    const v = url.searchParams.get(name);
    if (v && /^[\w.-]{1,40}$/.test(v)) keep.set(name, v);
  }
  const q = keep.toString();
  return (q ? `${path}?${q}` : path).slice(0, 300);
}

/** True the first time a session sends this step, false for a repeat within TRACK_DEDUPE_MS. */
export function firstSend(sid: string, kind: string, path: string): boolean {
  const key = `${sid}|${kind}|${path}`;
  const now = Date.now();
  const last = store.tracked.get(key) ?? 0;
  if (now - last < TRACK_DEDUPE_MS) return false;
  store.tracked.set(key, now);
  if (store.tracked.size > 5000) store.tracked.clear();
  return true;
}

// ---- ending sessions ----

/** True once this server knows the session was ended (signed out elsewhere, or from the Users screen). */
export function isSessionEnded(sid: string): boolean {
  return store.ended.has(sid);
}

export function markEnded(sid: string) {
  store.ended.add(sid);
  // Forget the oldest, never the whole list: clearing it would let every ended session back in on this server.
  if (store.ended.size > 5000) for (const first of store.ended) { store.ended.delete(first); break; }
}

/**
 * The check every page, action and route makes. isSessionEnded only knows what this server has seen, so a session
 * ended on another server (or before this one started) is looked up in the sign-in log: at once the first time this
 * server meets it, then every SESSION_CHECK_MS. If the log cannot be read the last answer stands: an outage of the log
 * does not sign everybody out.
 */
export async function sessionEnded(sid: string): Promise<boolean> {
  if (!SID_RE.test(sid)) return false;
  if (store.ended.has(sid)) return true;
  // a store created before this field existed (a hot reload) has no map yet
  const checked = (store.checked ??= new Map<string, number>());
  const now = Date.now();
  if (now - (checked.get(sid) ?? 0) < SESSION_CHECK_MS) return false;
  try {
    const rows = await dbSelect<{ signed_out_at: string | null }>(LOGIN_LOG_TABLE, `select=signed_out_at&id=eq.${sid}&limit=1`);
    checked.set(sid, now);
    if (checked.size > 5000) checked.clear();
    if (rows[0]?.signed_out_at) {
      markEnded(sid);
      return true;
    }
  } catch (e) {
    console.warn("[sessions] could not check whether a session was ended:", e instanceof Error ? e.message : "unknown error");
  }
  return false;
}

/**
 * Ends open sessions of `email`: all of them, or only `ids`, never `keep`. Returns how many were ended.
 * The person's other tabs notice at their next page load on this server, and on other servers within the
 * last-seen interval (lib/services/login-log.ts touchLogin). Throws when Supabase cannot be written.
 */
export async function endSessions(email: string, by: string, opts: { ids?: string[]; keep?: string | null } = {}): Promise<number> {
  const filters = [`email=eq.${encodeURIComponent(email.toLowerCase())}`, "signed_out_at=is.null"];
  const ids = (opts.ids || []).filter((id) => SID_RE.test(id));
  if (opts.ids && !ids.length) return 0;
  if (ids.length) filters.push(`id=in.(${ids.join(",")})`);
  if (opts.keep && SID_RE.test(opts.keep)) filters.push(`id=neq.${opts.keep}`);
  const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${LOGIN_LOG_TABLE}?${filters.join("&")}`, () => ({
    method: "PATCH",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ signed_out_at: new Date().toISOString() }),
  }));
  if (!res.ok) throw new Error(`login_sessions update failed (${res.status})`);
  const rows = (await res.json()) as { id: string }[];
  for (const r of rows) {
    markEnded(r.id);
    await recordEvent({ email, kind: "session_ended", sid: r.id, detail: by === email ? "by themselves" : `by ${by}` });
  }
  return rows.length;
}

// ---- reading ----

/** Sign-ins of one person since `since`, newest first. Empty when the log cannot be read. */
export async function loginsOf(email: string, since: Date, limit = 1000): Promise<LoginRow[]> {
  try {
    const cols = "id,email,method,signed_in_at,last_seen_at,signed_out_at,ip,user_agent";
    return await dbSelect<LoginRow>(
      LOGIN_LOG_TABLE,
      `select=${cols}&email=eq.${encodeURIComponent(email.toLowerCase())}&signed_in_at=gte.${encodeURIComponent(since.toISOString())}&order=signed_in_at.desc,id.desc&limit=${limit}`,
    );
  } catch (e) {
    console.warn("[user-activity] could not read sign-ins:", e instanceof Error ? e.message : "unknown error");
    return [];
  }
}

async function readEvents(query: string): Promise<UserEventsRead> {
  try {
    const rows = await dbSelect<UserEvent>(USER_EVENTS_TABLE, `select=at,email,sid,kind,path,detail,ip,user_agent&${query}`);
    return { rows, ready: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown error";
    if (!/\(404\)/.test(msg)) console.warn("[user-activity] could not read events:", msg);
    return { rows: [], ready: false };
  }
}

/** One person's events since `since`, oldest first (journeys read forward). */
export function eventsOf(email: string, since: Date, limit = 5000): Promise<UserEventsRead> {
  return readEvents(`email=eq.${encodeURIComponent(email.toLowerCase())}&at=gte.${encodeURIComponent(since.toISOString())}&order=at.asc,id.asc&limit=${limit}`);
}

/** Everyone's latest events of the given kinds, newest first. */
export function recentEvents(since: Date, limit = 200, kinds: UserEventKind[] = ["page", "signin_failed", "session_ended"]): Promise<UserEventsRead> {
  return readEvents(`at=gte.${encodeURIComponent(since.toISOString())}&kind=in.(${kinds.join(",")})&order=at.desc,id.desc&limit=${limit}`);
}

/**
 * Time in app and pages opened per person since `since`, summed in the database (scripts/sql/user-active-time.sql).
 * `ready` is false while that function does not exist or cannot be called; the list then shows "–".
 */
export async function activeTimeSince(since: Date): Promise<{ by: Map<string, { ms: number; pages: number }>; ready: boolean }> {
  const by = new Map<string, { ms: number; pages: number }>();
  try {
    const res = await supabaseRequest(`${supabaseBase()}/rest/v1/rpc/user_active_time`, () => ({
      method: "POST",
      headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
      body: JSON.stringify({ since: since.toISOString(), cap_ms: PAGE_TIME_CAP_MS }),
    }));
    if (!res.ok) {
      if (res.status !== 404) console.warn(`[user-activity] time in app could not be read (HTTP ${res.status})`);
      return { by, ready: false };
    }
    for (const r of (await res.json()) as { email: string; active_ms: number; pages: number }[]) {
      by.set(r.email.toLowerCase(), { ms: Number(r.active_ms) || 0, pages: Number(r.pages) || 0 });
    }
    return { by, ready: true };
  } catch (e) {
    console.warn("[user-activity] time in app could not be read:", e instanceof Error ? e.message : "unknown error");
    return { by, ready: false };
  }
}

// ---- shaping ----

/** "Retail month › Daily ops · aed" for /retail/ops?tab=aed. Falls back to the path itself. */
export function pageLabel(path: string): string {
  const [visited, query = ""] = path.split("?");
  // Visits recorded under the page's old address read as the page they now open.
  const pathname = visited === "/outlets/red-november" ? "/outlets/today" : visited;
  const params = new URLSearchParams(query);
  const extra = ["tab", "view", "panel"].map((k) => params.get(k)).filter(Boolean).join(" · ");
  let label = "";
  if (pathname === "/profile") label = "My profile";
  else if (pathname === "/app") label = "Phone";
  else if (pathname === "/feedback") label = "Feedback";
  else {
    for (const [id, children] of Object.entries(NAV_CHILDREN)) {
      const child = children.find((c) => c.href.split("?")[0] === pathname);
      if (child) {
        const mod = MODULES.find((m) => m.id === id);
        label = mod ? `${mod.title} › ${child.title}` : child.title;
        break;
      }
    }
    if (!label) {
      const mod = [...MODULES]
        .filter((m) => (m.href === "/" ? pathname === "/" : pathname === m.href || pathname.startsWith(`${m.href}/`)))
        .sort((a, b) => b.href.length - a.href.length)[0];
      if (mod) {
        const rest = pathname.slice(mod.href.length).replace(/^\//, "");
        label = rest ? `${mod.title} › ${decodeURIComponent(rest).replace(/[-/]/g, " ")}` : mod.title;
      }
    }
  }
  if (!label) label = pathname;
  return extra ? `${label} · ${extra}` : label;
}

/** A rough device name from the browser's user agent. Good enough to tell a phone from the office computer. */
export function deviceOf(ua: string | null | undefined): Device {
  const s = ua || "";
  if (!s) return { kind: "", os: "", browser: "" };
  const os = /Android/i.test(s)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(s)
      ? "iOS"
      : /Windows/i.test(s)
        ? "Windows"
        : /Mac OS X|Macintosh/i.test(s)
          ? "macOS"
          : /CrOS/i.test(s)
            ? "ChromeOS"
            : /Linux/i.test(s)
              ? "Linux"
              : "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\/|Opera/.test(s)
      ? "Opera"
      : /SamsungBrowser/.test(s)
        ? "Samsung Internet"
        : /Firefox|FxiOS/.test(s)
          ? "Firefox"
          : /Chrome|CriOS/.test(s)
            ? "Chrome"
            : /Safari/.test(s)
              ? "Safari"
              : "";
  const kind = /iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s)) ? "Tablet" : /Mobi|iPhone|Android/i.test(s) ? "Phone" : "Computer";
  return { kind, os, browser };
}

export function deviceText(d: Device) {
  const parts = [d.kind, [d.browser, d.os].filter(Boolean).join(" on ")].filter(Boolean);
  return parts.join(" · ") || "Unknown device";
}

/** When a sign-in ended: the sign-out, or the last page load if the person never signed out. */
export function sessionEnd(row: LoginRow, now: number) {
  if (row.signed_out_at) return new Date(row.signed_out_at).getTime();
  return Math.min(new Date(row.last_seen_at).getTime(), now);
}

/**
 * Pages in the order they were opened, each with the time until the next step (a page, or the tab being hidden),
 * capped at PAGE_TIME_CAP_MS. A page with no following step (still open, or the browser closed without a word) has
 * no time.
 */
export function journeyOf(events: UserEvent[]): JourneyStep[] {
  const steps: JourneyStep[] = [];
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    if (e.kind !== "page" || !e.path) continue;
    const start = new Date(e.at).getTime();
    const next = sorted.slice(i + 1).find((n) => n.kind === "page" || n.kind === "leave");
    // The last page counts only up to a following step (same rule as user-active-time.sql), so screens agree.
    const until = next ? new Date(next.at).getTime() : null;
    const ms = until != null && until >= start ? Math.min(until - start, PAGE_TIME_CAP_MS) : null;
    // Coming back to a hidden tab sends the same page again: keep it as one step and add the time up.
    const prev = steps[steps.length - 1];
    if (prev && prev.path === e.path) {
      prev.ms = prev.ms == null && ms == null ? null : (prev.ms || 0) + (ms || 0);
      continue;
    }
    steps.push({ at: e.at, path: e.path, label: pageLabel(e.path), ms });
  }
  return steps;
}

/** Sign-ins joined with their page steps. Pages with no session id (older tabs) are not attached to any sign-in. */
export function sessionViews(logins: LoginRow[], events: UserEvent[], now: number): SessionView[] {
  const bySid = new Map<string, UserEvent[]>();
  for (const e of events) {
    if (!e.sid) continue;
    const list = bySid.get(e.sid);
    if (list) list.push(e);
    else bySid.set(e.sid, [e]);
  }
  return logins.map((row) => {
    const start = new Date(row.signed_in_at).getTime();
    const end = sessionEnd(row, now);
    const open = !row.signed_out_at && start + SESSION_MS > now;
    return {
      id: row.id || "",
      method: row.method,
      signedIn: row.signed_in_at,
      lastSeen: row.last_seen_at,
      signedOut: row.signed_out_at,
      ip: row.ip,
      device: deviceOf(row.user_agent),
      ms: Math.max(0, end - start),
      open,
      steps: row.id ? journeyOf(bySid.get(row.id) || []) : [],
    };
  });
}

/** Most opened pages first, with how often and how long in total. */
export function topPages(steps: JourneyStep[], n = 8) {
  const by = new Map<string, { label: string; count: number; ms: number }>();
  for (const s of steps) {
    const key = s.label;
    const cur = by.get(key) || { label: key, count: 0, ms: 0 };
    cur.count += 1;
    cur.ms += s.ms || 0;
    by.set(key, cur);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || b.ms - a.ms).slice(0, n);
}
