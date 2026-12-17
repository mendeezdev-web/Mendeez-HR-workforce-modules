// Typed-table access to Supabase (PostgREST) for the app's own entities.
//
// Server-only. Uses the service key through lib/live/app-config.ts (shared retry and timeout rules).
// Every call THROWS on failure. Nothing here returns an empty list when the database cannot be read,
// so a page shows an error instead of looking empty, and a save never writes over data it could not see.
import { DB_PAGE_ROWS } from "@/lib/constants";
import { supabaseConfigured } from "@/lib/api/supabase";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";

export class DbError extends Error {}

function ensure() {
  if (!supabaseConfigured()) throw new DbError("Supabase is not configured");
}

function url(table: string, query = "") {
  return `${supabaseBase()}/rest/v1/${table}${query ? `?${query}` : ""}`;
}

async function failed(res: Response, what: string): Promise<never> {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 200);
  } catch {
    detail = "";
  }
  throw new DbError(`${what} failed (${res.status})${detail ? `: ${detail}` : ""}`);
}

/**
 * How a query is read: in one request, or in pages. A query that pages itself (has `offset`) or asks for at most one
 * page (`limit` up to DB_PAGE_ROWS) is one request. A query with no limit, or a larger one, is read page by page up to
 * that limit, so nothing past the first 1000 rows is silently dropped. `query` without its limit is returned for paging.
 */
export function selectPlan(query: string): { paged: false } | { paged: true; base: string; want: number } {
  const parts = query.split("&").filter(Boolean);
  if (parts.some((p) => p.startsWith("offset="))) return { paged: false };
  const limitPart = parts.find((p) => p.startsWith("limit="));
  const limit = limitPart ? Number(limitPart.slice(6)) : Infinity;
  if (Number.isFinite(limit) && limit <= DB_PAGE_ROWS) return { paged: false };
  return { paged: true, base: parts.filter((p) => p !== limitPart).join("&"), want: Number.isFinite(limit) && limit > 0 ? limit : Infinity };
}

async function selectOnce<T>(table: string, query: string): Promise<T[]> {
  const res = await supabaseRequest(url(table, query), () => ({ headers: supabaseServiceAuth() }));
  if (!res.ok) await failed(res, `${table} read`);
  return (await res.json()) as T[];
}

/**
 * Rows matching a PostgREST query string, e.g. `select=*&order=at.desc`, `id=eq.abc`, `limit=200`. Every row is
 * returned, read in pages of DB_PAGE_ROWS when there can be more than one page (see selectPlan). Give an `order` on a
 * query that can pass 1000 rows, so the pages do not overlap.
 */
export async function dbSelect<T>(table: string, query = "select=*"): Promise<T[]> {
  ensure();
  const plan = selectPlan(query);
  if (!plan.paged) return selectOnce<T>(table, query);
  const out: T[] = [];
  while (out.length < plan.want) {
    const size = Math.min(DB_PAGE_ROWS, plan.want - out.length);
    const page = await selectOnce<T>(table, `${plan.base ? `${plan.base}&` : ""}limit=${size}&offset=${out.length}`);
    out.push(...page);
    if (page.length < size) break;
  }
  return out;
}

/** Inserts rows and returns the stored rows. */
export async function dbInsert<T>(table: string, rows: object[]): Promise<T[]> {
  ensure();
  const res = await supabaseRequest(url(table), () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(rows),
  }));
  if (!res.ok) await failed(res, `${table} insert`);
  return (await res.json()) as T[];
}

/**
 * Inserts rows, skipping any whose key already exists (decided by the database, so two saves at the same moment cannot
 * both add the same row). Returns only the rows that were really inserted.
 */
export async function dbInsertIgnore<T>(table: string, rows: object[], onConflict: string): Promise<T[]> {
  ensure();
  const res = await supabaseRequest(url(table, `on_conflict=${encodeURIComponent(onConflict)}`), () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(rows),
  }));
  if (!res.ok) await failed(res, `${table} insert`);
  return (await res.json()) as T[];
}

/** Inserts or replaces rows by primary key (or by the columns in `onConflict`). */
export async function dbUpsert(table: string, rows: object[], onConflict: string): Promise<void> {
  ensure();
  const res = await supabaseRequest(url(table, `on_conflict=${encodeURIComponent(onConflict)}`), () => ({
    method: "POST",
    headers: {
      ...supabaseServiceAuth(),
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  }));
  if (!res.ok) await failed(res, `${table} upsert`);
}

/** Updates the rows matching `filter` (PostgREST, e.g. `id=eq.abc`) and returns the updated rows. */
export async function dbUpdate<T>(table: string, filter: string, values: object): Promise<T[]> {
  ensure();
  const res = await supabaseRequest(url(table, filter), () => ({
    method: "PATCH",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(values),
  }));
  if (!res.ok) await failed(res, `${table} update`);
  return (await res.json()) as T[];
}

/** Deletes the rows matching `filter`. Pass `"id=not.is.null"` to delete all rows deliberately. */
export async function dbDelete(table: string, filter: string): Promise<void> {
  ensure();
  const res = await supabaseRequest(url(table, filter), () => ({
    method: "DELETE",
    headers: { ...supabaseServiceAuth(), Prefer: "return=minimal" },
  }));
  if (!res.ok) await failed(res, `${table} delete`);
}

/** Calls a database function (PostgREST rpc). The function runs as one transaction. Throws on any failure. */
export async function dbRpc<T>(fn: string, args: object): Promise<T> {
  ensure();
  const res = await supabaseRequest(`${supabaseBase()}/rest/v1/rpc/${fn}`, () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
    body: JSON.stringify(args),
  }));
  if (!res.ok) await failed(res, `rpc ${fn}`);
  return (await res.json()) as T;
}

/** PostgREST equality filter value, safely encoded. */
export function eq(value: string | number): string {
  return `eq.${encodeURIComponent(String(value))}`;
}
