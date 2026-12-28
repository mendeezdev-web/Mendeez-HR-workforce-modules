// Sign-in attempt limits, shared by every server.
//
// Three counts per attempt, each over the same 15-minute window:
//   - this login from this network address (MAX_ATTEMPTS): the normal "too many wrong codes" lock. Because the address
//     is part of the key, someone typing wrong codes for another person's email locks only their own address, not the
//     person.
//   - this login from anywhere (MAX_ATTEMPTS_PER_LOGIN): stops guessing one login from many addresses.
//   - this address for any login (MAX_ATTEMPTS_PER_IP): stops one address trying many logins.
//
// Each attempt is counted before it is checked. The counts are kept in this server's memory (lib/services/rate-limit)
// and in the table login_attempts (scripts/sql/security-logs.sql), which every server reads. If the table cannot be
// read or written the memory counts still apply, so a database fault never opens the door and never locks everyone out.
import { LOGIN_ATTEMPTS_KEEP_MS, LOGIN_ATTEMPTS_TABLE, MAX_ATTEMPTS, MAX_ATTEMPTS_PER_IP, MAX_ATTEMPTS_PER_LOGIN, WINDOW_MS } from "@/lib/constants";
import { dbDelete, dbInsert, dbSelect } from "@/lib/api/db";
import { clearFailures, isLocked, tryAttempt } from "@/lib/services/rate-limit";

/** Marks a request to email a code, counted apart from the attempts to use one. */
export const SEND = "send:";

type Limit = { key: string; max: number };

/** The counters one attempt touches. `id` is the email, or "mobile:<number>"; `ip` may be empty when it is not known. */
export function limitsFor(id: string, ip: string): Limit[] {
  const who = id.trim().toLowerCase();
  const from = ip.trim().slice(0, 64);
  const out: Limit[] = [
    { key: `pair:${who}|${from || "-"}`, max: MAX_ATTEMPTS },
    { key: `id:${who}`, max: MAX_ATTEMPTS_PER_LOGIN },
  ];
  // code requests have their own count for the address, so an office signing in at 9 does not use up its attempts
  if (from) out.push({ key: `${who.startsWith(SEND) ? "send-ip" : "ip"}:${from}`, max: MAX_ATTEMPTS_PER_IP });
  return out;
}

const keyList = (limits: Limit[]) => `in.(${limits.map((l) => `"${encodeURIComponent(l.key.replace(/"/g, ""))}"`).join(",")})`;

let warned = false;
function storeFault(e: unknown) {
  if (!warned) console.warn("[login-guard] shared attempt count not available (run scripts/sql/security-logs.sql):", e instanceof Error ? e.message.slice(0, 120) : "failed");
  warned = true;
}

/** How many attempts each key has in the window, from the shared table. Null when the table cannot be read. */
async function sharedCounts(limits: Limit[]): Promise<Map<string, number> | null> {
  try {
    const since = new Date(Date.now() - WINDOW_MS).toISOString();
    const most = limits.reduce((n, l) => n + l.max, 0);
    const rows = await dbSelect<{ key: string }>(LOGIN_ATTEMPTS_TABLE, `select=key&key=${keyList(limits)}&at=gte.${encodeURIComponent(since)}&limit=${most}`);
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.key, (counts.get(r.key) ?? 0) + 1);
    return counts;
  } catch (e) {
    storeFault(e);
    return null;
  }
}

/** True when any of the counters for this login and address is at its limit (memory or shared). Counts nothing. */
export async function lockedOut(id: string, ip: string): Promise<boolean> {
  const limits = limitsFor(id, ip);
  if (limits.some((l) => isLocked(l.key, l.max))) return true;
  const counts = await sharedCounts(limits);
  return !!counts && limits.some((l) => (counts.get(l.key) ?? 0) >= l.max);
}

/**
 * Counts one attempt, before the attempt is checked. False means the attempt must not be checked (a limit is reached).
 * Nothing is counted when it returns false.
 */
export async function allowAttempt(id: string, ip: string): Promise<boolean> {
  const limits = limitsFor(id, ip);
  if (limits.some((l) => isLocked(l.key, l.max))) return false;
  const counts = await sharedCounts(limits);
  if (counts && limits.some((l) => (counts.get(l.key) ?? 0) >= l.max)) return false;
  // memory first: it is immediate, so parallel requests on one server cannot all pass before any is counted
  for (const l of limits) if (!tryAttempt(l.key, l.max)) return false;
  if (counts) {
    try {
      await dbInsert(LOGIN_ATTEMPTS_TABLE, limits.map((l) => ({ key: l.key })));
      // now and then, drop rows that no window can reach any more
      if (Math.random() < 0.02) await dbDelete(LOGIN_ATTEMPTS_TABLE, `at=lt.${encodeURIComponent(new Date(Date.now() - LOGIN_ATTEMPTS_KEEP_MS).toISOString())}`);
    } catch (e) {
      storeFault(e);
    }
  }
  return true;
}

/** After a successful sign-in: forget this login's failures (from this address and in total). The address count stays. */
export async function clearAttempts(id: string, ip: string): Promise<void> {
  const mine = limitsFor(id, ip).filter((l) => !l.key.startsWith("ip:"));
  for (const l of mine) clearFailures(l.key);
  try {
    await dbDelete(LOGIN_ATTEMPTS_TABLE, `key=${keyList(mine)}`);
  } catch (e) {
    storeFault(e);
  }
}
