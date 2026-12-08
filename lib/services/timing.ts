/**
 * Timing logs for the slow parts of a page: GTech SQL, Supabase, the GTech ledger API and the feed cache.
 *
 * Each line looks like
 *   [timing]   2345ms sql      feed=retail-daily:540  SELECT ... FROM ...
 *   [timing]   4512ms cache    retail-daily:540 miss
 * so a page's log shows which feed it waited for and which query inside that feed was slow.
 *
 * What is logged:
 * - in `next dev`, or with TIMING_LOG=1: every call, including cache hits.
 * - otherwise (production): only calls that took at least TIMING_SLOW_MS (default 1000 ms).
 *
 * Nothing here changes what a page shows. It only writes to the server log, and never an email address: every
 * line goes through noEmails, whatever the SQL text, Supabase filter or cache key held.
 */

import { AsyncLocalStorage } from "node:async_hooks";

const feedScope = new AsyncLocalStorage<string>();

function verbose() {
  return process.env.TIMING_LOG === "1" || process.env.NODE_ENV === "development";
}

function slowMs() {
  const n = Number(process.env.TIMING_SLOW_MS);
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export type TimingKind = "sql" | "supabase" | "gl" | "cache";

// An email address, plain or URL-encoded (@ as %40, as in a Supabase filter such as email=eq.a%40b.com).
const EMAIL = /[\w.+%-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/gi;

/** Replaces every email address in a log text with [email]. */
export function noEmails(text: string): string {
  return text.replace(EMAIL, "[email]");
}

/** Writes one timing line, if it passes the verbose / slow filter. Email addresses never reach the log. */
export function logTiming(kind: TimingKind, ms: number, label: string) {
  if (!verbose() && ms < slowMs()) return;
  const feed = kind !== "cache" ? feedScope.getStore() : undefined;
  const where = feed ? `feed=${feed}  ` : "";
  console.log(noEmails(`[timing] ${String(Math.round(ms)).padStart(7)}ms ${kind.padEnd(8)} ${where}${label}`));
}

/** Times a promise and logs it, success or failure. The result or error is passed through unchanged. */
export async function timed<T>(kind: TimingKind, label: string | (() => string), work: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  let failed = false;
  try {
    return await work();
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    const text = typeof label === "function" ? label() : label;
    logTiming(kind, performance.now() - t0, failed ? `${text}  FAILED` : text);
  }
}

/** Runs `fn` with `key` as the current feed, so the SQL and Supabase lines it causes name the feed they belong to. */
export function inFeed<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return feedScope.run(key, fn);
}

/** A one-line label for a SQL text: whitespace collapsed, comments dropped, cut to `max` characters. */
export function sqlLabel(text: unknown, max = 120): string {
  if (typeof text !== "string") return "(sql)";
  const flat = text
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
}

/** A label for a Supabase URL: the table and the query, without the host or any key. */
export function supabaseLabel(url: string, method = "GET"): string {
  const i = url.indexOf("/rest/v1/");
  const path = i >= 0 ? url.slice(i + 9) : url;
  const short = path.length > 120 ? path.slice(0, 120) + "…" : path;
  return `${method} ${short}`;
}
