// Control card reviews and escalations, in app_control_reviews: one row, id 'control-review-latest', holding the old
// data/app/control_reviews.json document (`cards` keyed by card, `escalations` list; other keys are kept untouched).
// Saves are compare-and-set on `version`. Server-only. Throws when Supabase cannot be read.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

const TABLE = "app_control_reviews";
const ID = "control-review-latest";

export type CardReview = { reviewed_at: string; reviewed_by: string; reviewed_by_name?: string; note?: string };
export type Escalation = { at: string; by: string; by_name?: string; card: string; title: string; value: string; note?: string; task_id?: string };
export type ControlReviewDoc = Record<string, unknown> & { cards?: Record<string, CardReview>; escalations?: Escalation[] };

export async function readControlReviews(): Promise<{ doc: ControlReviewDoc; version: number } | null> {
  const rows = await dbSelect<{ doc: ControlReviewDoc; version: number }>(TABLE, `select=doc,version&id=${eq(ID)}&limit=1`);
  return rows[0] ?? null;
}

/** Applies `change` to the stored document at `version` (0 = no row yet). False when someone saved first. */
export async function saveControlReviews(doc: ControlReviewDoc, version: number, by: string): Promise<boolean> {
  if (version === 0) {
    const rows = await dbInsert<{ id: string }>(TABLE, [{ id: ID, period: "", doc, updated_by: by }]);
    return rows.length === 1;
  }
  const rows = await dbUpdate<{ id: string }>(TABLE, `id=${eq(ID)}&version=eq.${Number(version)}`, { doc, updated_by: by });
  return rows.length === 1;
}
