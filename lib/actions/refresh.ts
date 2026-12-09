"use server";

import type { RebuildResult } from "@/lib/types";
import { requireUser } from "@/lib/session";
import { rebuildNow } from "@/lib/services/cache";

/** A feed rebuilt this recently is not rebuilt again, however often the button is pressed. */
const COOLDOWN_MS = 60_000;
/** How long one press waits for the rebuild. A longer one keeps running, and the button asks again to join it. */
const WAIT_MS = 45_000;

/**
 * The refresh button in the page header. Rebuilds the feeds the page read; the button then reloads the page.
 * Any signed-in person may press it: it returns no data, only rebuilds feeds this server already knows,
 * and the page that reloads still runs that person's access checks.
 */
export async function refreshFeeds(keys: unknown): Promise<RebuildResult> {
  await requireUser();
  const list = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string" && k.length <= 200) : [];
  // the button reloads the page itself when the result is "done"
  return rebuildNow(list, COOLDOWN_MS, WAIT_MS);
}
