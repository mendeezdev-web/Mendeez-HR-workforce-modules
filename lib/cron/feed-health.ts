// Feed health: the live GTech reads (retail and e-commerce) still answer, and their latest day is recent. Pushes to the
// CEO's phone only when something is wrong, plus a test ping on request. Replaces the old health check, which watched the
// old app's GitHub commits; the live app has no nightly commits to watch.
import { notify } from "@/lib/cron/notify";
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { addDays, pktToday } from "@/lib/services/dates";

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

/**
 * The weekly heartbeat slot: a Monday morning in Pakistan time (before noon). Same rule as the old health check's
 * Monday push. The heartbeat is how the CEO learns the check itself still runs: no push on a Monday means it did not.
 */
export function isMondayMorningPkt(now: Date): boolean {
  const pkt = new Date(now.getTime() + 5 * 3600_000);
  return pkt.getUTCDay() === 1 && pkt.getUTCHours() < 12;
}

export type FeedHealthResult = { ok: true; healthy: boolean; sent: boolean; heartbeat: boolean; checks: FeedCheck[] };

export async function runFeedHealth(opts: { test?: boolean } = {}): Promise<FeedHealthResult> {
  if (opts.test) {
    const sent = await notify("Mendeez live - TEST", "Test ping from the feed health check. If you can read this, alerts are working.", { priority: "default", tags: "white_check_mark" });
    return { ok: true, healthy: true, sent, heartbeat: false, checks: [] };
  }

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
    const snap = await getEcomSnapshot();
    if (!snap) ecomError = "no snapshot";
    else ecomLatest = snap.daily.reduce<string | null>((max, row) => (max === null || row.d > max ? row.d : max), null);
  } catch (e) {
    ecomError = e instanceof Error ? e.message : "unknown error";
  }

  const checks = judgeFeeds({ today: pktToday(), retailMax, retailError, ecomLatest, ecomError });
  const failing = checks.filter((c) => !c.ok);
  let sent = false;
  let heartbeat = false;
  if (failing.length) {
    const body = failing.map((c) => `- ${c.name}: ${c.detail}`).join("\n") + "\n\nThe dashboards show the last numbers they had until the feed answers again. Check the GTech connection and the feed's query.";
    sent = await notify("Mendeez live - feed problem", body, { priority: "high", tags: "warning" });
  } else if (isMondayMorningPkt(new Date())) {
    heartbeat = await notify("Mendeez live - weekly check", "Both live feeds answered with recent data this week. Weekly heartbeat: the check itself ran. No action needed.", { priority: "default", tags: "white_check_mark" });
    sent = heartbeat;
  }
  return { ok: true, healthy: failing.length === 0, sent, heartbeat, checks };
}
