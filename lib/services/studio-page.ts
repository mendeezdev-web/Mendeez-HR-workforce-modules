// What a Creative Studio page shows when it cannot load. Server-only.
import { DbError } from "@/lib/api/db";

/** Words for the page when the studio tables cannot be read. */
export function studioLoadProblem(e: unknown): string {
  const text = e instanceof Error ? e.message : "";
  if (e instanceof DbError && /\(404\)|PGRST205|does not exist|schema cache/i.test(text)) {
    return "The Creative Studio tables are not in the database yet. Run scripts/sql/creative-studio.sql once in the Supabase SQL editor, then reload this page.";
  }
  if (/not configured/i.test(text)) return "Supabase is not set up (SUPABASE_URL and SUPABASE_SERVICE_KEY).";
  return "The Creative Studio could not be loaded. Reload the page to try again.";
}
