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
