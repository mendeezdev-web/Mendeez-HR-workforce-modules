// PostEx merchant API: the one place that talks to it. Used by lib/live/postex-rto.ts (returns feeds, courier card) and
// lib/live/ecom-postex-desk.ts (E-com Ops board).
//
// READ-ONLY: GET requests only. POSTEX_API_TOKEN stays on the server and is never logged or put in an error message.
// The address comes from the environment too (POSTEX_API_BASE, ending in /order/v1).
//
// Measured on 2026-12-08: /get-all-order takes about 13 ms per parcel (one full month, 2,650 parcels: 36 s; 10 days: 9-10 s).
// The order list is therefore always read in pieces of at most LIST_CHUNK_DAYS days, each with a long timeout. The
// returns reader used to ask for a whole month with a 20 s timeout, so every month timed out and the courier card
// never loaded.
import { DETAIL_TIMEOUT_MS, LIST_CHUNK_DAYS, LIST_TIMEOUT_MS, TRIES } from "@/lib/constants";
import { after } from "next/server";

export const postexToken = () => process.env.POSTEX_API_TOKEN?.trim() ?? "";
export const postexBase = () => (process.env.POSTEX_API_BASE?.trim() ?? "").replace(/\/+$/, "");
/** Which PostEx setting is missing, as a sentence for a page. "" when both are set. */
export const postexMissing = () => (!postexToken() ? "POSTEX_API_TOKEN is not set" : !postexBase() ? "POSTEX_API_BASE is not set" : "");
export const postexConfigured = () => !postexMissing();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A short reason for a failed PostEx read that is safe to show on a page (never contains the token). */
export function postexWhy(e: unknown): string {
  if (!(e instanceof Error)) return "PostEx did not answer";
  if (e.name === "TimeoutError" || e.name === "AbortError") return "PostEx took too long to answer";
  const http = e.message.match(/HTTP (\d+)/);
  if (http) return `PostEx answered HTTP ${http[1]}`;
  if (/unexpected answer/.test(e.message)) return "PostEx sent an answer the dashboard could not read";
  const unset = e.message.match(/^POSTEX_API_(TOKEN|BASE) is not set$/);
  if (unset) return unset[0];
  return "PostEx did not answer";
}

/**
 * GET one PostEx path. Retries on 429, 5xx, timeouts and dropped connections (2 s, then 4 s); a 4xx other than 429 is
 * final. Throws an Error whose message never includes the token.
 */
export async function postexGet(path: string, timeoutMs = DETAIL_TIMEOUT_MS): Promise<Record<string, unknown>> {
  const tk = postexToken();
  const base = postexBase();
  if (!tk || !base) throw new Error(postexMissing());
  let last: unknown = new Error("PostEx unreachable");
  for (let attempt = 0; attempt < TRIES; attempt++) {
    if (attempt) await sleep(2000 * attempt);
    let res: Response;
    try {
      res = await fetch(base + path, { method: "GET", headers: { token: tk }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      last = e; // timeout or network error: try again
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      last = new Error(`PostEx HTTP ${res.status}`);
      continue;
    }
    if (!res.ok) throw new Error(`PostEx HTTP ${res.status}`);
    try {
      return (await res.json()) as Record<string, unknown>;
    } catch {
      last = new Error("PostEx: unexpected answer (not JSON)");
    }
  }
  throw last;
}

/** [from, to] PKT days split into pieces of at most LIST_CHUNK_DAYS days. */
export function listRanges(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  for (let a = from; a <= to; ) {
    const endMs = Date.parse(a + "T00:00:00Z") + (LIST_CHUNK_DAYS - 1) * 864e5;
    const b = new Date(endMs).toISOString().slice(0, 10);
    out.push([a, b < to ? b : to]);
    a = new Date(endMs + 864e5).toISOString().slice(0, 10);
  }
  return out;
}

/** Runs `fn` over `items`, at most `limit` at a time, keeping the order. Rejects on the first failure. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Every parcel booked between two PKT days (inclusive), as PostEx sends it. Read in 10-day pieces. */
export async function postexOrders(from: string, to: string, concurrency = 3): Promise<Record<string, unknown>[]> {
  const pieces = await mapLimit(listRanges(from, to), concurrency, async ([a, b]) => {
    const j = await postexGet(`/get-all-order?orderStatusId=0&startDate=${a}&endDate=${b}`, LIST_TIMEOUT_MS);
    if (String(j.statusCode) !== "200" || !Array.isArray(j.dist)) throw new Error("PostEx get-all-order: unexpected answer");
    return j.dist as Record<string, unknown>[];
  });
  return pieces.flat();
}

/**
 * Lets a PostEx read started by a page finish after the page has been sent. On Vercel the function is frozen when the
 * response ends unless the work is handed to after(); without it a read that misses the page's deadline never ends.
 */
export function keepRunning(p: Promise<unknown>) {
  const done = p.then(
    () => undefined,
    () => undefined,
  );
  try {
    after(() => done);
  } catch {
    // not inside a request (a script, the schedule): the promise runs to the end on its own
  }
}
