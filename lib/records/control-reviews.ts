// Control card reviews and escalations, in app_control_reviews: one row, id 'control-review-latest', holding the old
// data/app/control_reviews.json document (`cards` keyed by card, `escalations` list; other keys are kept untouched).
// Saves are compare-and-set on `version`. Server-only. Throws when Supabase cannot be read.
import { CONTROL_REVIEWS_ID, CONTROL_REVIEWS_TABLE } from "@/lib/constants";
import type { ControlReviewDoc } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export async function readControlReviews(): Promise<{ doc: ControlReviewDoc; version: number } | null> {
  const rows = await dbSelect<{ doc: ControlReviewDoc; version: number }>(CONTROL_REVIEWS_TABLE, `select=doc,version&id=${eq(CONTROL_REVIEWS_ID)}&limit=1`);
  return rows[0] ?? null;
}

/** Applies `change` to the stored document at `version` (0 = no row yet). False when someone saved first. */
export async function saveControlReviews(doc: ControlReviewDoc, version: number, by: string): Promise<boolean> {
  if (version === 0) {
    const rows = await dbInsert<{ id: string }>(CONTROL_REVIEWS_TABLE, [{ id: CONTROL_REVIEWS_ID, period: "", doc, updated_by: by }]);
    return rows.length === 1;
  }
  const rows = await dbUpdate<{ id: string }>(CONTROL_REVIEWS_TABLE, `id=${eq(CONTROL_REVIEWS_ID)}&version=eq.${Number(version)}`, { doc, updated_by: by });
  return rows.length === 1;
}
