// Feed health, checked when a page asks instead of by a daily job. Server-only.
//
// The check reads the retail and e-com feeds (their own caches decide whether that means a fresh GTech query) at most
// once every five minutes. When a feed fails, the CEO's phone gets one push per feed per day: the feed's name is saved
// in app_config 'feed_health_alerts' first, and the push goes out only if that save went through, so two servers that
// find the same failure do not both push. Nothing is checked while nobody opens a page that shows the strip.
import { notify } from "@/lib/cron/notify";
import { FEED_PROBLEM_HINT, gatherChecks, pendingAlerts, type FeedCheck } from "@/lib/cron/feed-health";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";

const KEY = "feed_health_alerts";
const TTL_S = 5 * 60;

export type FeedHealth = { checks: FeedCheck[]; at: string; pushed: string[] };

type AlertsDoc = { date: string; sent: string[] };

async function alertOnce(failing: FeedCheck[]): Promise<string[]> {
  if (!failing.length) return [];
  try {
    const row = await readAppConfigRow<AlertsDoc>(KEY);
    const { send, next } = pendingAlerts(row?.value ?? null, pktToday(), failing.map((c) => c.name));
    if (!send.length) return [];
    if (!(await writeAppConfigIf<AlertsDoc>(KEY, next, "live:feed-health", row?.updated_at ?? null))) return [];
    const body = failing.filter((c) => send.includes(c.name)).map((c) => `- ${c.name}: ${c.detail}`).join("\n") + "\n\n" + FEED_PROBLEM_HINT;
    await notify("Mendeez live - feed problem", body, { priority: "high", tags: "warning" });
    return send;
  } catch (e) {
    console.warn("[feed-health] alert failed:", e instanceof Error ? e.message : "unknown");
    return [];
  }
}

async function build(): Promise<FeedHealth> {
  const checks = await gatherChecks();
  const pushed = await alertOnce(checks.filter((c) => !c.ok));
  const at = new Date(Date.now() + 5 * 3600_000).toISOString().slice(11, 16);
  return { checks, at, pushed };
}

/** The two feed checks, at most five minutes old. Never throws. */
export function getFeedHealth(): Promise<FeedHealth> {
  return cached("feed:health", TTL_S, build);
}
