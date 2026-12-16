"use server";

import { COOLDOWN_MS, WAIT_MS } from "@/lib/constants";
import type { RebuildResult } from "@/lib/types";
import { requireUser } from "@/lib/session";
import { rebuildNow } from "@/lib/services/cache";

/**
 * The refresh button in the page header. Rebuilds the feeds the page read; the button then reloads the page.
 * Any signed-in person may press it: it returns no data, only rebuilds feeds this server already knows,
 * and the page that reloads still runs that person's access checks.
 */
export async function refreshFeeds(keys: unknown): Promise<RebuildResult> {
  await requireUser({ own: true });
  const list = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string" && k.length <= 200) : [];
  // the button reloads the page itself when the result is "done"
  return rebuildNow(list, COOLDOWN_MS, WAIT_MS);
}
