// Reads the push planner's form fields (from the URL on the build step, or the form on the lock step).
// Shared by the page and the server action, so both read the same names the same way.
import type { Pools } from "@/lib/push-allocator";

const POOL_IDS: (keyof Pools)[] = ["rn", "b5", "b3", "sale", "b2g1"];

export type ParsedPush = {
  requests: Record<string, number>;
  pools: Pools;
  tol: number;
  note: string;
  expect: number | null;
};

/** Entries as [name, value]. A name repeated in the URL or the form arrives as several entries. */
export function parsePush(entries: Iterable<[string, string]>): ParsedPush {
  const requests: Record<string, number> = {};
  const pools: Pools = { rn: false, b5: false, b3: false, sale: false, b2g1: false };
  let tol = 0.1;
  let note = "";
  let expect: number | null = null;
  for (const [name, raw] of entries) {
    if (name.startsWith("r_")) {
      const n = Math.round(Number(raw));
      if (raw.trim() !== "" && n > 0) requests[name.slice(2)] = n;
    } else if (name === "pool") {
      if ((POOL_IDS as string[]).includes(raw)) pools[raw as keyof Pools] = true;
    } else if (name === "tol") {
      const t = Number(raw);
      if (Number.isFinite(t) && t > 0) tol = t;
    } else if (name === "note") {
      note = raw.slice(0, 200);
    } else if (name === "expect") {
      const e = Math.round(Number(raw));
      expect = Number.isFinite(e) && e >= 0 ? e : null;
    }
  }
  return { requests, pools, tol, note, expect };
}

/** Turns Next's searchParams (values may be arrays) into entries for parsePush. */
export function entriesOf(params: Record<string, string | string[] | undefined>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) out.push([k, x]);
  }
  return out;
}
