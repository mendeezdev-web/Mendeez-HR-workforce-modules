// Editable JSON documents for the dashboard, stored in the Supabase table app_config (one row per key, `value` is the JSON).
// This replaces the GitHub repo copies and the bundled data/*.json snapshots for inputs that people type in.
// Seed the rows from the files with scripts/seed-app-config.mjs (idempotent). Keys are listed in that script.
//
// Server-only: uses the service key through lib/api/supabase.ts.
import { APP_CONFIG_TABLE, TTL_S_1_MIN } from "@/lib/constants";
import { supabaseConfigured } from "@/lib/api/supabase";
import { cached, invalidate } from "@/lib/services/cache";
import { supabaseLabel, timed } from "@/lib/services/timing";

function base() {
  return process.env.SUPABASE_URL!.trim().replace(/\/$/, "");
}

function serviceKey() {
  return process.env.SUPABASE_SERVICE_KEY!.trim();
}

/**
 * fetch with retries for network-level failures only (socket reset, HTTP/2 stream error, timeout). An HTTP error
 * status is returned as-is and not retried. Each attempt gets its own timeout signal. Every call here is a read or an
 * upsert on the primary key, so a retry cannot duplicate data.
 */
async function request(url: string, make: () => RequestInit, tries = 3): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const init = make();
      return await timed("supabase", supabaseLabel(url, init.method), () =>
        fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) }),
      );
    } catch (e) {
      last = e;
      await new Promise((resolve) => setTimeout(resolve, 300 * (i + 1)));
    }
  }
  throw last instanceof Error ? last : new Error("Supabase request failed");
}

const auth = () => ({ apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}` });

// Shared with the users table (lib/access-store.ts) so every Supabase call uses the same retry and timeout rules.
export const supabaseBase = base;
export const supabaseServiceAuth = auth;
export const supabaseRequest = request;

/**
 * The stored document for `key`, or null when the row is missing, Supabase is not configured, or the read fails
 * (a warning is logged). There is no file fallback: callers show "not available" when this is null.
 *
 * `{ fresh: true }` bypasses the 60 s cache and reads the row now. Use it before a read-modify-write save. Unlike the
 * default, it throws when Supabase cannot be read, so a save never writes over a row it could not see. It returns
 * null only when the row is missing.
 */
export async function readAppConfig<T>(key: string, opts?: { fresh?: boolean }): Promise<T | null> {
  if (opts?.fresh) {
    if (!supabaseConfigured()) throw new Error("Supabase is not configured");
    return fetchRow<T>(key);
  }
  if (!supabaseConfigured()) return null;
  try {
    return await cached<T | null>(`app-config:${key}`, TTL_S_1_MIN, () => fetchRow<T>(key));
  } catch (e) {
    console.warn(`[app-config] ${key}:`, e instanceof Error ? e.message : "read failed");
    return null;
  }
}

async function fetchRow<T>(key: string): Promise<T | null> {
  const res = await request(`${base()}/rest/v1/${APP_CONFIG_TABLE}?select=value&key=eq.${encodeURIComponent(key)}&limit=1`, () => ({
    headers: auth(),
  }));
  if (!res.ok) throw new Error(`app_config ${key} read failed (${res.status})`);
  const rows = (await res.json()) as { value: T }[];
  return rows[0]?.value ?? null;
}

/** The row for `key` with its version stamp, read now (never cached). Throws when Supabase cannot be read. Null when missing. */
export async function readAppConfigRow<T>(key: string): Promise<{ value: T; updated_at: string; updated_by: string | null } | null> {
  if (!supabaseConfigured()) throw new Error("Supabase is not configured");
  const res = await request(
    `${base()}/rest/v1/${APP_CONFIG_TABLE}?select=value,updated_at,updated_by&key=eq.${encodeURIComponent(key)}&limit=1`,
    () => ({ headers: auth() }),
  );
  if (!res.ok) throw new Error(`app_config ${key} read failed (${res.status})`);
  const rows = (await res.json()) as { value: T; updated_at: string; updated_by: string | null }[];
  return rows[0] ?? null;
}

/** Saves the whole document for `key` (upsert). Throws with the Supabase status on failure. Clears the cached read. */
export async function writeAppConfig<T>(key: string, value: T, by: string): Promise<void> {
  if (!supabaseConfigured()) throw new Error("Supabase is not configured");
  const body = JSON.stringify([{ key, value, updated_by: by, updated_at: new Date().toISOString() }]);
  const res = await request(`${base()}/rest/v1/${APP_CONFIG_TABLE}?on_conflict=key`, () => ({
    method: "POST",
    headers: {
      ...auth(),
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body,
  }));
  if (!res.ok) throw new Error(`app_config ${key} write failed (${res.status})`);
  invalidate(`app-config:${key}`);
}

/**
 * Saves the document only if nobody has saved since it was read: `seenUpdatedAt` is the updated_at the caller read
 * (null when the key did not exist). Returns false when the document changed in between, so nothing was written.
 */
export async function writeAppConfigIf<T>(key: string, value: T, by: string, seenUpdatedAt: string | null): Promise<boolean> {
  if (!supabaseConfigured()) throw new Error("Supabase is not configured");
  const now = new Date().toISOString();
  const headers = { ...auth(), "Content-Type": "application/json", Prefer: "return=representation" };
  let rows: unknown[];
  if (seenUpdatedAt == null) {
    const res = await request(`${base()}/rest/v1/${APP_CONFIG_TABLE}?on_conflict=key`, () => ({
      method: "POST",
      headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify([{ key, value, updated_by: by, updated_at: now }]),
    }));
    if (!res.ok) throw new Error(`app_config ${key} write failed (${res.status})`);
    rows = (await res.json()) as unknown[];
  } else {
    const res = await request(`${base()}/rest/v1/${APP_CONFIG_TABLE}?key=eq.${encodeURIComponent(key)}&updated_at=eq.${encodeURIComponent(seenUpdatedAt)}`, () => ({
      method: "PATCH",
      headers,
      body: JSON.stringify({ value, updated_by: by, updated_at: now }),
    }));
    if (!res.ok) throw new Error(`app_config ${key} write failed (${res.status})`);
    rows = (await res.json()) as unknown[];
  }
  invalidate(`app-config:${key}`);
  return rows.length === 1;
}
