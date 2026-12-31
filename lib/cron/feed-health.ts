// Feed health: the live GTech reads (retail and e-commerce) still answer, their latest day is recent, and every scheduled
// job ran and worked (job-log.ts). Pushes to the CEO's phone only when something is wrong, once a day for each problem. Replaces the old health check, which watched the
// old app's GitHub commits; the live app has no nightly commits to watch.
import { FEED_HEALTH_LIVE_KEY, FEED_PROBLEM_HINT, JOB_LOG_DAYS, SCHEDULE_LIMIT_MIN, SHOP_HOURS_PKT } from "@/lib/constants";
import type { AlertsDoc, FeedCheck, FeedHealthResult, NotifyOptions } from "@/lib/types";
import { dbDelete } from "@/lib/api/db";
import { jobChecks } from "@/lib/cron/job-log";
import { notify } from "@/lib/cron/notify";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { getEcomDaily } from "@/lib/live/ecom-report-snapshot";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { addDays, pktToday } from "@/lib/services/dates";
import { feedStoreOn, savedFeedTimes } from "@/lib/services/feed-store";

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
 * The weekly heartbeat slot: a Monday between 08:00 and noon in Pakistan time. The heartbeat is how the CEO learns the check itself still runs: no push on a Monday means it did not.
 */
export function isMondayMorningPkt(now: Date): boolean {
  const pkt = new Date(now.getTime() + 5 * 3600_000);
  return pkt.getUTCDay() === 1 && pkt.getUTCHours() >= 8 && pkt.getUTCHours() < 12;
}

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
  checks.push(...(await jobChecks()));
  return checks;
}

/**
 * Which failing feeds still need a push today, and the alerts document to save first. Pure. The document keeps only
 * today's names, so a feed that fails again tomorrow is pushed again, once.
 */
export function pendingAlerts(prev: { date?: string; sent?: string[] } | null, today: string, failing: string[]): { send: string[]; next: { date: string; sent: string[] } } {
  const already = prev?.date === today ? prev.sent ?? [] : [];
  const send = failing.filter((n) => !already.includes(n));
  return { send, next: { date: today, sent: [...already, ...send] } };
}

const WEEKLY = "weekly check";

/** Sends a push, twice if the first try fails: an alert that is lost is the one nobody can notice. */
async function pushTwice(title: string, body: string, opts: NotifyOptions): Promise<boolean> {
  const once = (again: boolean) => notify(title, body, { ...opts, again }).catch(() => false);
  return (await once(false)) || (await once(true));
}

/**
 * Of these names, the ones nobody was told about today. They are saved first, so two servers that find the same thing do
 * not both push. Throws when Supabase cannot be read or written.
 */
async function claimAlerts(names: string[], by: string): Promise<string[]> {
  if (!names.length) return [];
  const row = await readAppConfigRow<AlertsDoc>(FEED_HEALTH_LIVE_KEY);
  const { send, next } = pendingAlerts(row?.value ?? null, pktToday(), names);
  if (!send.length) return [];
  return (await writeAppConfigIf<AlertsDoc>(FEED_HEALTH_LIVE_KEY, next, by, row?.updated_at ?? null)) ? send : [];
}

/** One push per problem per day. `unsaved`: push even when the day's list cannot be read, because Supabase itself is down. */
export async function alertOnce(checks: FeedCheck[], by: string, { unsaved = false } = {}): Promise<{ claimed: string[]; sent: boolean }> {
  const failing = checks.filter((c) => !c.ok);
  let claimed: string[];
  try {
    claimed = await claimAlerts(failing.map((c) => c.name), by);
  } catch (e) {
    console.warn("[feed-health] the day's alerts could not be read:", e instanceof Error ? e.message : "unknown");
    claimed = unsaved ? failing.map((c) => c.name) : [];
  }
  if (!claimed.length) return { claimed, sent: false };
  const lines = failing.filter((c) => claimed.includes(c.name)).map((c) => `- ${c.name}: ${c.detail}`);
  const sent = await pushTwice("Mendeez live - needs attention", `${lines.join("\n")}\n\n${FEED_PROBLEM_HINT}`, { priority: "high", tags: "warning" });
  return { claimed, sent };
}

/**
 * The scheduled check: every 30 minutes from Supabase, and once a day from Vercel, which still speaks when the Supabase
 * scheduler is the thing that stopped. On Monday morning it also says that it is alive, whatever it found.
 */
export async function runFeedHealth(opts: { test?: boolean; now?: Date } = {}): Promise<FeedHealthResult> {
  if (opts.test) {
    const sent = await notify("Mendeez live - TEST", "Test ping from the feed health check. If you can read this, alerts are working.", { priority: "default", tags: "white_check_mark" });
    return { ok: true, healthy: true, sent, heartbeat: false, checks: [] };
  }

  const checks = await gatherChecks();
  const failing = checks.filter((c) => !c.ok);
  const alert = await alertOnce(checks, "cron:feed-health", { unsaved: true });
  let heartbeat = false;
  let due: string[] = [];
  if (isMondayMorningPkt(opts.now ?? new Date())) {
    due = await claimAlerts([WEEKLY], "cron:feed-health").catch(() => []);
    if (due.length) {
      const watched = checks.filter((c) => c.name.startsWith("Job: ")).map((c) => c.name.slice(5));
      const body = [
        failing.length ? `Needs attention: ${failing.map((c) => `${c.name} (${c.detail})`).join("; ")}.` : "Everything answered and every job ran.",
        watched.length ? `Watched jobs: ${watched.join(", ")}.` : "No scheduled job is watched yet.",
        "This message comes every Monday morning. If it does not come, the check itself has stopped.",
      ].join("\n");
      heartbeat = await pushTwice("Mendeez live - weekly: I am alive", body, { priority: "default", tags: failing.length ? "warning" : "white_check_mark" });
      await dbDelete("app_job_runs", `started_at=lt.${new Date(Date.now() - JOB_LOG_DAYS * 86_400_000).toISOString()}`).catch(() => {}); // no log table yet: nothing to clear
    }
  }
  const lost = (alert.claimed.length > 0 && !alert.sent) || (due.length > 0 && !heartbeat);
  return { ok: !lost, healthy: failing.length === 0, sent: alert.sent || heartbeat, heartbeat, checks };
}
