// Typed-table access to Supabase (PostgREST) for the app's own entities (see supabase/migrations/0001_app_tables.sql).
//
// Server-only. Uses the service key through lib/live/app-config.ts (shared retry and timeout rules).
// Every call THROWS on failure. Nothing here returns an empty list when the database cannot be read,
// so a page shows an error instead of looking empty, and a save never writes over data it could not see.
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

/** Rows matching a PostgREST query string, e.g. `select=*&order=at.desc`, `id=eq.abc`, `limit=200`. */
export async function dbSelect<T>(table: string, query = "select=*"): Promise<T[]> {
  ensure();
  const res = await supabaseRequest(url(table, query), () => ({ headers: supabaseServiceAuth() }));
  if (!res.ok) await failed(res, `${table} read`);
  return (await res.json()) as T[];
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

/** PostgREST equality filter value, safely encoded. */
export function eq(value: string | number): string {
  return `eq.${encodeURIComponent(String(value))}`;
}
