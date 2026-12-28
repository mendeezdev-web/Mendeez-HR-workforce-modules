// The users table (app_users) and the snapshot the access checks read.
//
// The checks in lib/access.ts are synchronous (about 30 callers), so they read a snapshot kept in memory. The
// snapshot is refreshed from Supabase by refreshAccess(), which requireUser() and the root layout call on every
// request. The read is cached for 60 seconds and runs once per process at a time. A save refreshes at once.
//
// If Supabase cannot be read, the snapshot keeps its last good value. If there never was one, nobody but the owner
// (LOGIN_EMAIL) gets in: the failure closes access rather than opening it.
//
// Server-only: uses the service key through lib/live/app-config.ts.
import { ACCESS_STORE_KEY, ACCESS_STORE_TABLE, COLUMNS, EMAIL_RE, ROLE_IDS, SHOPS, TTL_S_1_MIN, accessStoreStore } from "@/lib/constants";
import type { UserInput, UserRow } from "@/lib/types";
import { getConfig } from "@/lib/config";
import { cached, invalidate } from "@/lib/services/cache";
import { isRole } from "@/lib/access-roles";
import { supabaseConfigured } from "@/lib/api/supabase";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";

/** The last good read of app_users. Empty until the first successful refresh. */
export function usersSnapshot(): UserRow[] {
  return accessStoreStore.rows ?? [];
}

/** True for the owner (LOGIN_EMAIL) and for an active row in the snapshot. Call refreshAccess() first. */
export function isSignInAllowed(email: string): boolean {
  const addr = email.trim().toLowerCase();
  if (!addr) return false;
  if (addr === getConfig().ownerEmail) return true;
  return usersSnapshot().some((u) => u.email.toLowerCase() === addr && u.active);
}

async function fetchUsers(): Promise<UserRow[]> {
  const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${ACCESS_STORE_TABLE}?select=${COLUMNS}&order=email.asc`, () => ({
    headers: supabaseServiceAuth(),
  }));
  if (!res.ok) throw new Error(`app_users read failed (${res.status})`);
  return (await res.json()) as UserRow[];
}

/** Brings the snapshot up to date. Never throws: a failed read keeps the last good snapshot and logs a warning. */
export async function refreshAccess(): Promise<void> {
  if (!supabaseConfigured()) return;
  try {
    accessStoreStore.rows = await cached<UserRow[]>(ACCESS_STORE_KEY, TTL_S_1_MIN, fetchUsers);
  } catch (e) {
    console.warn("[access] users read failed:", e instanceof Error ? e.message : "unknown error");
  }
}

/** Checks one person's details. Throws with a plain reason when the details are not allowed. */
export function validateUser(input: UserInput) {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("bad-email");
  if (!isRole(input.role) || input.role === "aisha") throw new Error("bad-role");
  const shop = SHOPS.some((s) => s.code === input.shop) ? input.shop : "";
  // An outlet login must be locked to one shop; the outlet screens are not safe for head office.
  if (input.role === "outlet" && !shop) throw new Error("outlet-needs-shop");
  return { email, name: input.name.trim().slice(0, 80), role: input.role, shop, active: input.active };
}

/** Adds or changes one person (upsert on email). `by` is the signed-in owner, written to updated_by. */
export async function saveUser(input: UserInput, by: string): Promise<void> {
  const clean = validateUser(input);
  // The CEO-room role is not on the list here, so a save would take it away with no way to give it back on this screen.
  await refreshAccess();
  if (usersSnapshot().some((u) => u.email.toLowerCase() === clean.email && u.role === "aisha")) throw new Error("ceo-room");
  const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${ACCESS_STORE_TABLE}?on_conflict=email`, () => ({
    method: "POST",
    headers: {
      ...supabaseServiceAuth(),
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify([
      { email: clean.email, full_name: clean.name, role: clean.role, shop_code: clean.shop, active: clean.active, updated_by: by, updated_at: new Date().toISOString() },
    ]),
  }));
  if (!res.ok) throw new Error(`app_users write failed (${res.status})`);
  invalidate(ACCESS_STORE_KEY);
  await refreshAccess();
}

/** Turns one person's access on or off without changing their role or shop. */
export async function setUserActive(email: string, active: boolean, by: string): Promise<void> {
  const addr = email.trim().toLowerCase();
  if (!EMAIL_RE.test(addr)) throw new Error("bad-email");
  const res = await supabaseRequest(`${supabaseBase()}/rest/v1/${ACCESS_STORE_TABLE}?email=eq.${encodeURIComponent(addr)}`, () => ({
    method: "PATCH",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ active, updated_by: by, updated_at: new Date().toISOString() }),
  }));
  if (!res.ok) throw new Error(`app_users update failed (${res.status})`);
  invalidate(ACCESS_STORE_KEY);
  await refreshAccess();
}

/** The roles an owner can assign on /access. The CEO room and the owner are not assignable. */
export const ASSIGNABLE_ROLES = ROLE_IDS.filter((r) => r !== "aisha");
