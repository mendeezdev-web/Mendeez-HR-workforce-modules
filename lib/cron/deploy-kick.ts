// Rebuilding every saved feed once the data code changes. Server-only.
//
// Saved copies belong to one version of the data code (lib/services/feed-store.ts, deployVersion), so after a deploy
// that changes it every feed is cold. The schedule alone reaches the slow tier only once an hour (at night every tier),
// and until then the first person to open a page waits for GTech. So whichever comes first, a server starting on the new
// version or a scheduled call, starts every tier at once, each in its own call (its own time budget). A marker saved
// for the version makes this happen once, whichever server gets there; a deploy that keeps the copies keeps the marker.

import { BUILD_FEEDS_START_WAIT_MS, DEPLOY_KICK_TIERS, KICK_KEY, KICK_PENDING_KEY } from "@/lib/constants";
import type { FeedTier } from "@/lib/types";
import { claimKey, feedStoreOn, loadSaved, saveFeed } from "@/lib/services/feed-store";

/** True for the one caller that should start the rebuild of this version; it marks the version as started. */
async function claim(by: string): Promise<boolean> {
  if (!feedStoreOn()) return false;
  if (await loadSaved(KICK_KEY)) return false;
  // two calls a second apart both used to find no marker and both start every tier; only one can take this
  if (!(await claimKey(`${KICK_KEY}:claim`, 60_000))) return false;
  await saveFeed(KICK_KEY, { by }, Date.now());
  return true;
}

/** Calls the schedule route for each tier; each answers at once and builds after its reply. Never throws. */
async function startTiers(origin: string, auth: string, tiers: FeedTier[]) {
  await Promise.all(
    tiers.map(async (t) => {
      try {
        const url = new URL("/api/cron/build-feeds", origin);
        url.searchParams.set("tier", t);
        await fetch(url, { headers: { authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(BUILD_FEEDS_START_WAIT_MS) });
      } catch (e) {
        console.warn(`[deploy-kick] could not start ${t}:`, e instanceof Error ? e.message : e);
      }
    }),
  );
}

/**
 * From the schedule route: the first scheduled call of a new version starts the other tiers.
 *
 * When that first call is the today tier, the other tiers are held back: they are only noted as waiting, and
 * kickAfterToday starts them once the today tier has finished a full pass. Until then the sale board and the period
 * figures (the Retail page) have GTech to themselves instead of sharing it with the stock and slow tiers. When the
 * first call is another tier, the today tier starts at once, as before. If the held-back start is ever missed, the
 * normal schedule still reaches the stock tier within 15 to 30 minutes and the slow tier within the hour.
 */
export async function kickFromSchedule(req: Request, tier: FeedTier) {
  if (!(await claim(`schedule:${tier}`))) return;
  const others = DEPLOY_KICK_TIERS.filter((t) => t !== tier);
  if (tier === "today") {
    await saveFeed(KICK_PENDING_KEY, { tiers: others }, Date.now());
    return;
  }
  await startTiers(new URL(req.url).origin, req.headers.get("authorization") || "", others);
}

/**
 * From the schedule route, when the today tier has finished a full pass (or used up its chained calls): starts the tiers
 * kickFromSchedule held back. Only one caller gets to start them. Never throws.
 */
export async function kickAfterToday(req: Request) {
  try {
    if (!feedStoreOn()) return;
    const waiting = (await loadSaved(KICK_PENDING_KEY))?.value as { tiers?: FeedTier[] } | undefined;
    const tiers = (waiting?.tiers || []).filter((t) => DEPLOY_KICK_TIERS.includes(t));
    if (!tiers.length) return;
    if (!(await claimKey(`${KICK_PENDING_KEY}:claim`, 60_000))) return;
    await saveFeed(KICK_PENDING_KEY, { tiers: [] }, Date.now());
    await startTiers(new URL(req.url).origin, req.headers.get("authorization") || "", tiers);
  } catch (e) {
    console.warn("[deploy-kick] could not start the held-back tiers:", e instanceof Error ? e.message : e);
  }
}

/**
 * From a server starting (instrumentation.ts), production only. A server can be frozen as soon as it has answered, so
 * this does not take the marker itself: when the version is not started yet it only calls the today tier, and that call
 * takes the marker after its reply and starts the other tiers (kickFromSchedule). Two servers starting together may both
 * call it; the second call finds the tier running or its feeds fresh. Does nothing without CRON_SECRET or the production
 * address. Never throws.
 */
export async function kickFromServerStart() {
  try {
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const secret = process.env.CRON_SECRET;
    if (process.env.VERCEL_ENV !== "production" || !host || !secret || !feedStoreOn()) return;
    if (await loadSaved(KICK_KEY)) return;
    console.log("[deploy-kick] new data-code version: starting the feed rebuild");
    await startTiers(`https://${host}`, `Bearer ${secret}`, ["today"]);
  } catch (e) {
    console.warn("[deploy-kick] server-start rebuild not started:", e instanceof Error ? e.message : e);
  }
}
