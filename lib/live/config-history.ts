// The history of settings documents (app_config rows that people edit on the Config screens): one row per save with
// who, when, and the document before and after. Table app_config_history (scripts/sql/security-logs.sql).
// Append-only: nothing here updates or deletes a row.
import { CONFIG_HISTORY_TABLE } from "@/lib/constants";
import type { ConfigChange } from "@/lib/types";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";

/**
 * Records one save. Called after the document was written. A failure is reported in the server log and returned as
 * false; the save itself has already happened and stands.
 */
export async function recordConfigChange(entry: { key: string; by: string; screen: string; before: unknown; after: unknown }): Promise<boolean> {
  try {
    await dbInsert(CONFIG_HISTORY_TABLE, [{ key: entry.key, by: entry.by, screen: entry.screen, before: entry.before ?? null, after: entry.after }]);
    return true;
  } catch (e) {
    console.warn(`[config-history] change to ${entry.key} by ${entry.by} not recorded (run scripts/sql/security-logs.sql):`, e instanceof Error ? e.message.slice(0, 120) : "failed");
    return false;
  }
}

/** The newest saves of one document (who and when), or null when the history cannot be read. */
export async function configChanges(key: string, limit = 10): Promise<ConfigChange[] | null> {
  try {
    return await dbSelect<ConfigChange>(CONFIG_HISTORY_TABLE, `select=id,at,by,screen&key=${eq(key)}&order=id.desc&limit=${limit}`);
  } catch {
    return null;
  }
}
