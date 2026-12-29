import { approvedOnly, pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfig } from "@/lib/live/app-config";

/**
 * The `targets` document (app_config key "targets") is AUTHORED CONFIG - the active month, the store/staff roster and
 * the commission bands Ata sets by hand. It is not a data feed, so every number derived from it (achievement, pace,
 * commission, payout) is computed live in lib/live/target-progress.ts rather than shipped as target_progress.json.
 *
 * Returning null when the row is missing (or Supabase is not set up) keeps the old readers' "no targets, carry on" behaviour.
 * This month and later ones are left out until Ata approves them, so no screen or feed can use a target before that.
 */
export async function readTargetsConfig(): Promise<Record<string, unknown> | null> {
  const doc = await readAppConfig<Record<string, unknown>>("targets");
  return doc && approvedOnly(doc, pakistanNow(new Date()).month);
}

/** The regional sales territories (South, Central, ...) with their shop codes, from the targets document. */
export async function readTerritories(): Promise<Record<string, { label?: string; shops?: string[] }> | null> {
  const targets = await readTargetsConfig();
  const regional = (targets?.commission_v2 as { regional?: { territories?: Record<string, { label?: string; shops?: string[] }> } } | undefined)?.regional;
  return regional?.territories ?? null;
}
