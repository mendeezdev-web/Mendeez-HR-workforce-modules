/**
 * Saved feeds: the second level of the feed cache (lib/services/cache.ts).
 *
 * Each heavy feed is saved to the Supabase table `app_feed_cache` after it is built, so a server that has just started
 * (a deploy, a new Vercel instance, a restart) reads the saved copy in a fraction of a second instead of waiting minutes
 * for GTech. The schedule (app/api/cron/build-feeds) keeps the copies current. See docs/SPEED_PLAN.md.
 *
 * - Off unless FEED_STORE=1 and Supabase is configured, so nothing changes until the table exists.
 * - Values are stored with Node's own serializer and gzipped, so dates, Maps and Sets come back as they went in.
 * - Every row carries the data-code fingerprint that wrote it (see deployVersion). A copy written by other data code is
 *   never read: its shape may not match. A deploy that leaves lib/ alone keeps the copies; one that changes it starts
 *   fresh, and the first scheduled run after it rebuilds every tier.
 * - The table holds cost and margin figures. Row-level security is on with no policy, so only the service key (this
 *   server) can read it; the browser never can. See docs/sql/feed_cache.sql.
 * - Every failure is logged and ignored: the feed is then built from GTech as before.
 */

import { FEED_STORE_MAX_BYTES, FEED_STORE_TABLE } from "@/lib/constants";
import type { FeedStoreRow } from "@/lib/types";
import { readFileSync } from "node:fs";
import path from "node:path";
import { deserialize, serialize } from "node:v8";
import { gunzipSync, gzipSync } from "node:zlib";
import { dbDelete, dbInsert, dbSelect, dbUpdate, dbUpsert } from "@/lib/api/db";
import { supabaseConfigured } from "@/lib/api/supabase";
import { timed } from "@/lib/services/timing";

let version: string | null = null;

/**
 * Which saved copies this server may read: the data-code fingerprint (FEED_FORMAT, set at build time in next.config.ts),
 * per Vercel environment, so a deploy that does not change lib/ keeps every saved copy. Without a fingerprint (an old
 * build) it falls back to Vercel's deployment id, else the Next build id, else "dev". A local server never shares
 * copies with Vercel.
 */
export function deployVersion(): string {
  if (version) return version;
  const format = process.env.FEED_FORMAT || "";
  if (process.env.VERCEL && format) {
    version = `${process.env.VERCEL_ENV || "vercel"}:${format}`;
    return version;
  }
  let id = process.env.VERCEL_DEPLOYMENT_ID || "";
  if (!id) {
    try {
      id = readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
    } catch {
      id = "";
    }
  }
  version = id ? (process.env.VERCEL ? id : `dev:${id}`) : "dev";
  return version;
}

/**
 * The version label of copies that outlive a deploy. A saved feed is normally tied to the data code that wrote it
 * (deployVersion), because its shape may change with the code. A copy saved with `shared: true` is for plain history
 * whose shape is fixed by its own key (put a v1, v2 in the key when the shape changes): a deploy leaves it alone.
 */
export const SHARED_VERSION = "shared";

function versionFor(opts?: { shared?: boolean }) {
  return opts?.shared ? SHARED_VERSION : deployVersion();
}

export function feedStoreOn(): boolean {
  return process.env.FEED_STORE === "1" && supabaseConfigured();
}

/** The saved copy of `key` written by this deploy (or a shared one, with `shared: true`), or null. Never throws. */
export async function loadSaved(key: string, opts?: { shared?: boolean }): Promise<{ at: number; value: unknown } | null> {
  if (!feedStoreOn()) return null;
  try {
    const rows = await timed("supabase", `feed-store load ${key}`, () =>
      dbSelect<FeedStoreRow>(FEED_STORE_TABLE, `select=payload,built_at,version&key=eq.${encodeURIComponent(key)}&version=eq.${encodeURIComponent(versionFor(opts))}&limit=1`),
    );
    const row = rows[0];
    if (!row) return null;
    const at = Date.parse(row.built_at);
    if (!Number.isFinite(at)) return null;
    return { at, value: deserialize(gunzipSync(Buffer.from(row.payload, "base64"))) };
  } catch (e) {
    console.warn(`[feed-store] ${key}: load failed, building from GTech:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/** When the saved copy of `key` (this deploy's) was built, in ms, without reading the copy itself. Null if none or unreadable. Never throws. */
export async function savedAt(key: string): Promise<number | null> {
  if (!feedStoreOn()) return null;
  try {
    const rows = await timed("supabase", `feed-store age ${key}`, () =>
      dbSelect<{ built_at: string }>(FEED_STORE_TABLE, `select=built_at&key=eq.${encodeURIComponent(key)}&version=eq.${encodeURIComponent(deployVersion())}&limit=1`),
    );
    const at = rows[0] ? Date.parse(rows[0].built_at) : NaN;
    return Number.isFinite(at) ? at : null;
  } catch (e) {
    console.warn(`[feed-store] ${key}: age read failed:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Takes `key` for `holdMs`, or says no because another caller holds it. One database statement decides, so of two
 * servers asking in the same instant exactly one gets it (a read followed by a write let both through: on 2026-12-16
 * a scheduled call and a deploy's own call landed one second apart and built the same tier twice, side by side).
 *
 * The row's built_at is when it was taken; it is free again once that is older than `holdMs` (the holder was stopped)
 * or after releaseKey. With the store off, or when the database cannot be asked, the answer is yes: the work matters
 * more than the rare double run. Never throws.
 */
export async function claimKey(key: string, holdMs: number): Promise<boolean> {
  if (!feedStoreOn()) return true;
  const now = Date.now();
  // the same shape a saved feed has (the table's own rules are not in git), holding nothing
  const packed = gzipSync(serialize(null));
  const row = { payload: packed.toString("base64"), built_at: new Date(now).toISOString(), version: deployVersion(), bytes: packed.length };
  try {
    const free = encodeURIComponent(new Date(now - holdMs).toISOString());
    const taken = await dbUpdate<{ key: string }>(FEED_STORE_TABLE, `key=eq.${encodeURIComponent(key)}&built_at=lt.${free}`, row);
    if (taken.length) return true;
  } catch (e) {
    console.warn(`[feed-store] ${key}: claim not checked:`, e instanceof Error ? e.message : e);
    return true;
  }
  try {
    // no free row: either it is held (the insert is refused, the key being unique) or it was never made (the insert wins)
    await dbInsert(FEED_STORE_TABLE, [{ key, ...row }]);
    return true;
  } catch {
    return false;
  }
}

/** Gives `key` back before its time is up. Never throws. */
export async function releaseKey(key: string): Promise<void> {
  if (!feedStoreOn()) return;
  try {
    await dbUpdate(FEED_STORE_TABLE, `key=eq.${encodeURIComponent(key)}`, { built_at: new Date(0).toISOString() });
  } catch (e) {
    console.warn(`[feed-store] ${key}: not released:`, e instanceof Error ? e.message : e);
  }
}

/** Saves the copy of `key` built at `at` (shared across deploys with `shared: true`). Never throws. */
export async function saveFeed(key: string, value: unknown, at: number, opts?: { shared?: boolean }): Promise<void> {
  if (!feedStoreOn()) return;
  try {
    const packed = gzipSync(serialize(value));
    if (packed.length > FEED_STORE_MAX_BYTES) {
      console.warn(`[feed-store] ${key}: ${Math.round(packed.length / 1024)} KB compressed, too big to save`);
      return;
    }
    await timed("supabase", `feed-store save ${key} (${Math.round(packed.length / 1024)} KB)`, () =>
      dbUpsert(
        FEED_STORE_TABLE,
        [{ key, payload: packed.toString("base64"), built_at: new Date(at).toISOString(), version: versionFor(opts), bytes: packed.length }],
        "key",
      ),
    );
  } catch (e) {
    console.warn(`[feed-store] ${key}: save failed:`, e instanceof Error ? e.message : e);
  }
}

/** When each saved feed of this deploy was last built, for the feed-health check. Null when the table could not be read. Never throws. */
export async function savedFeedTimes(): Promise<{ key: string; at: number; bytes: number }[] | null> {
  if (!feedStoreOn()) return [];
  try {
    const rows = await dbSelect<{ key: string; built_at: string; bytes: number }>(
      FEED_STORE_TABLE,
      `select=key,built_at,bytes&version=eq.${encodeURIComponent(deployVersion())}&order=key.asc`,
    );
    return rows.map((r) => ({ key: r.key, at: Date.parse(r.built_at), bytes: r.bytes }));
  } catch (e) {
    console.warn("[feed-store] saved feed list could not be read:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Deletes the saved copies whose key starts with `prefix`, except `keep`. Never throws. */
export async function dropOlderSaved(prefix: string, keep: string): Promise<void> {
  if (!feedStoreOn()) return;
  try {
    const like = encodeURIComponent(prefix.replace(/[\\%_*]/g, (c) => "\\" + c));
    await dbDelete(FEED_STORE_TABLE, `key=like.${like}*&key=neq.${encodeURIComponent(keep)}`);
  } catch (e) {
    console.warn(`[feed-store] ${prefix}: old copies not deleted:`, e instanceof Error ? e.message : e);
  }
}

/** Deletes the saved copy of `key`, or of every key starting with it when `prefix` is true. Never throws. */
export async function dropSaved(keyOrPrefix: string, prefix: boolean): Promise<void> {
  if (!feedStoreOn()) return;
  try {
    // PostgREST "like" uses * as the wildcard; escape the pattern characters a key could contain
    const filter = prefix ? `key=like.${encodeURIComponent(keyOrPrefix.replace(/[\\%_*]/g, (c) => "\\" + c))}*` : `key=eq.${encodeURIComponent(keyOrPrefix)}`;
    await dbDelete(FEED_STORE_TABLE, filter);
  } catch (e) {
    console.warn(`[feed-store] ${keyOrPrefix}: delete failed:`, e instanceof Error ? e.message : e);
  }
}
