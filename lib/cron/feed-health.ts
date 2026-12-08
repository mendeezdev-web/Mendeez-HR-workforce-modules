// Feed health: the live GTech reads (retail and e-commerce) still answer, and their latest day is recent. Pushes to the
// CEO's phone only when something is wrong, plus a test ping on request. Replaces the old health check, which watched the
// old app's GitHub commits; the live app has no nightly commits to watch.
import { notify } from "@/lib/cron/notify";
import { getEcomDaily } from "@/lib/live/ecom-report-snapshot";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { addDays, pktToday } from "@/lib/services/dates";
import { feedStoreOn, savedFeedTimes } from "@/lib/services/feed-store";

export type FeedCheck = { name: string; ok: boolean; detail: string };

/**
 * Pure judgement. A feed is fine when it answered and its latest day is today or yesterday (PKT): today is partial
 * in both feeds, so yesterday is the oldest latest day that still counts as fresh.
 */
export function judgeFeeds(input: {
  today: string;
  retailMax: string | null;
  retailError?: string;
  ecomLatest: string | null;
  ecomError?: string;
}): FeedCheck[] {
  const oldest = addDays(input.today, -1);
  const judge = (name: string, latest: string | null, error?: string): FeedCheck => {
    if (error) return { name, ok: false, detail: `could not be read (${error.slice(0, 120)})` };
    if (!latest) return { name, ok: false, detail: "returned no days" };
    if (latest < oldest) return { name, ok: false, detail: `latest day is ${latest}, expected ${oldest} or later` };
    return { name, ok: true, detail: `latest day ${latest}` };
  };
  return [
    judge("Retail sales (GTech)", input.retailMax, input.retailError),
    judge("E-commerce (GTech)", input.ecomLatest, input.ecomError),
  ];
}

/** Shop hours in Pakistan time, when the "today" feeds are rebuilt every 5 minutes (docs/sql/feed_cache.sql). */
const SHOP_HOURS_PKT = { from: 10, to: 24 };
/** How long without any saved feed before the schedule counts as stopped: 4 missed runs in shop hours, 1.5 hours at night. */
const SCHEDULE_LIMIT_MIN = { shop: 20, night: 90 };

/**
 * Pure judgement of the feed schedule (docs/SPEED_PLAN.md, step 3). It is fine when the newest saved feed is recent
 * enough for the time of day. `saved` holds the build times (ms) of every saved feed of this deploy.
 */
export function judgeSchedule(now: number, saved: number[] | null, uptimeMin: number): FeedCheck {
  const name = "Feed schedule";
  const pktHour = new Date(now + 5 * 3600_000).getUTCHours();
  const shop = pktHour >= SHOP_HOURS_PKT.from && pktHour < SHOP_HOURS_PKT.to;
  const limit = shop ? SCHEDULE_LIMIT_MIN.shop : SCHEDULE_LIMIT_MIN.night;
  const clock = (ms: number) => new Date(ms + 5 * 3600_000).toISOString().slice(11, 16);
  if (saved === null) return { name, ok: false, detail: "the saved feeds could not be read from Supabase" };
  if (!saved.length) {
    // a new deploy has saved nothing until the first scheduled run: only a server that has been up longer is a problem
    if (uptimeMin <= limit) return { name, ok: true, detail: "waiting for the first scheduled run of this deploy" };
    return { name, ok: false, detail: "no feed has been saved by this deploy yet: check the Supabase Cron jobs" };
  }
  const newest = Math.max(...saved);
  const oldest = Math.min(...saved);
  const ago = Math.round((now - newest) / 60_000);
  if (ago > limit) {
    return { name, ok: false, detail: `no feed saved for ${ago} min (last at ${clock(newest)} PKT): the schedule may have stopped` };
  }
  return { name, ok: true, detail: `${saved.length} ${saved.length === 1 ? "feed" : "feeds"} saved, newest ${clock(newest)}, oldest ${clock(oldest)} PKT` };
}

/**
 * The weekly heartbeat slot: a Monday morning in Pakistan time (before noon). Same rule as the old health check's
 * Monday push. The heartbeat is how the CEO learns the check itself still runs: no push on a Monday means it did not.
 */
export function isMondayMorningPkt(now: Date): boolean {
  const pkt = new Date(now.getTime() + 5 * 3600_000);
  return pkt.getUTCDay() === 1 && pkt.getUTCHours() < 12;
}

export type FeedHealthResult = { ok: true; healthy: boolean; sent: boolean; heartbeat: boolean; checks: FeedCheck[] };

/** Reads both feeds and judges them. Never throws: a feed that fails becomes a failing check. */
export async function gatherChecks(): Promise<FeedCheck[]> {
  let retailMax: string | null = null;
  let retailError: string | undefined;
  try {
    retailMax = (await getRetailDaily()).max_date || null;
  } catch (e) {
    retailError = e instanceof Error ? e.message : "unknown error";
  }

  let ecomLatest: string | null = null;
  let ecomError: string | undefined;
  try {
    const snap = await getEcomDaily();
    if (!snap) ecomError = "no snapshot";
    else ecomLatest = snap.daily.reduce<string | null>((max, row) => (max === null || row.d > max ? row.d : max), null);
  } catch (e) {
    ecomError = e instanceof Error ? e.message : "unknown error";
  }

  const checks = judgeFeeds({ today: pktToday(), retailMax, retailError, ecomLatest, ecomError });
  // The schedule is only watched once saved feeds are switched on (FEED_STORE=1).
  if (feedStoreOn()) {
    const saved = await savedFeedTimes();
    const times = saved === null ? null : saved.filter((s) => !s.key.startsWith("build-feeds:")).map((s) => s.at).filter(Number.isFinite);
    checks.push(judgeSchedule(Date.now(), times, process.uptime() / 60));
  }
  return checks;
}

export const FEED_PROBLEM_HINT = "The dashboards show the last numbers they had until the feed answers again. Check the GTech connection and the feed's query.";

/**
 * Which failing feeds still need a push today, and the alerts document to save first. Pure. The document keeps only
 * today's names, so a feed that fails again tomorrow is pushed again, once.
 */
export function pendingAlerts(prev: { date?: string; sent?: string[] } | null, today: string, failing: string[]): { send: string[]; next: { date: string; sent: string[] } } {
  const already = prev?.date === today ? prev.sent ?? [] : [];
  const send = failing.filter((n) => !already.includes(n));
  return { send, next: { date: today, sent: [...already, ...send] } };
}

export async function runFeedHealth(opts: { test?: boolean } = {}): Promise<FeedHealthResult> {
  if (opts.test) {
    const sent = await notify("Mendeez live - TEST", "Test ping from the feed health check. If you can read this, alerts are working.", { priority: "default", tags: "white_check_mark" });
    return { ok: true, healthy: true, sent, heartbeat: false, checks: [] };
  }

  const checks = await gatherChecks();
  const failing = checks.filter((c) => !c.ok);
  let sent = false;
  let heartbeat = false;
  if (failing.length) {
    const body = failing.map((c) => `- ${c.name}: ${c.detail}`).join("\n") + "\n\n" + FEED_PROBLEM_HINT;
    sent = await notify("Mendeez live - feed problem", body, { priority: "high", tags: "warning" });
  } else if (isMondayMorningPkt(new Date())) {
    heartbeat = await notify("Mendeez live - weekly check", "Both live feeds answered with recent data this week. Weekly heartbeat: the check itself ran. No action needed.", { priority: "default", tags: "white_check_mark" });
    sent = heartbeat;
  }
  return { ok: true, healthy: failing.length === 0, sent, heartbeat, checks };
}
