import { readAppConfig } from "@/lib/live/app-config";

/**
 * The `targets` document (app_config key "targets") is AUTHORED CONFIG - the active month, the store/staff roster and
 * the commission bands Ata sets by hand. It is not a data feed, so every number derived from it (achievement, pace,
 * commission, payout) is computed live in lib/live/target-progress.ts rather than shipped as target_progress.json.
 *
 * Returning null when the row is missing (or Supabase is not set up) keeps the old readers' "no targets, carry on" behaviour.
 */
export async function readTargetsConfig(): Promise<Record<string, unknown> | null> {
  return readAppConfig<Record<string, unknown>>("targets");
}

/** The regional sales territories (South, Central, ...) with their shop codes, from the targets document. */
export async function readTerritories(): Promise<Record<string, { label?: string; shops?: string[] }> | null> {
  const targets = await readTargetsConfig();
  const regional = (targets?.commission_v2 as { regional?: { territories?: Record<string, { label?: string; shops?: string[] }> } } | undefined)?.regional;
  return regional?.territories ?? null;
}
