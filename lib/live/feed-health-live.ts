// Feed health, checked when a page asks as well as by the scheduled job (lib/cron/feed-health.ts). Server-only.
//
// The check reads the retail and e-com feeds (their own caches decide whether that means a fresh GTech query) at most
// once every five minutes. When a feed fails, the CEO's phone gets one push per feed per day: the feed's name is saved
// in app_config 'feed_health_alerts' first, and the push goes out only if that save went through, so two servers that
// find the same failure do not both push. The job and the pages share that list.
import { FEED_HEALTH_LIVE_TTL_S } from "@/lib/constants";
import type { FeedHealth } from "@/lib/types";
import { alertOnce, gatherChecks } from "@/lib/cron/feed-health";
import { cached } from "@/lib/services/cache";

async function build(): Promise<FeedHealth> {
  const checks = await gatherChecks();
  const { claimed: pushed } = await alertOnce(checks, "live:feed-health");
  const at = new Date(Date.now() + 5 * 3600_000).toISOString().slice(11, 16);
  return { checks, at, pushed };
}

/** The two feed checks, at most five minutes old. Never throws. */
export function getFeedHealth(): Promise<FeedHealth> {
  return cached("feed:health", FEED_HEALTH_LIVE_TTL_S, build);
}
