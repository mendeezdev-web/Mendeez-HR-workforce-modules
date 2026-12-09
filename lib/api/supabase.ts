// Server-only. Uses the Supabase service key, which bypasses row-level security.
// Never import this from a client component, and never prefix these env vars with NEXT_PUBLIC_.

import { SUPABASE_PAGE } from "@/lib/constants";
import { supabaseLabel, timed } from "@/lib/services/timing";

export function supabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_KEY?.trim());
}

/** Reads every row matching `query` (PostgREST params, without limit/offset). Pages until a short page comes back. */
export async function supabaseSelectAll<T>(table: string, query: string): Promise<T[]> {
  if (!supabaseConfigured()) throw new Error("missing-supabase-env");
  const base = process.env.SUPABASE_URL!.trim().replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_KEY!.trim();
  const out: T[] = [];
  for (let offset = 0; ; offset += SUPABASE_PAGE) {
    const url = `${base}/rest/v1/${table}?${query}&order=id.asc&limit=${SUPABASE_PAGE}&offset=${offset}`;
    const res = await timed("supabase", supabaseLabel(url), () =>
      fetch(url, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      }),
    );
    if (!res.ok) throw new Error(`supabase-${table}-${res.status}`);
    const rows = (await res.json()) as T[];
    out.push(...rows);
    if (rows.length < SUPABASE_PAGE) return out;
  }
}
