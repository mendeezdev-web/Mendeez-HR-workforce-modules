import { BUILD_FEEDS_BUDGET_MS, BUILD_FEEDS_LOCK_MS, BUILD_FEEDS_MAX_CHAIN, BUILD_FEEDS_START_WAIT_MS, runningTiers } from "@/lib/constants";
import type { BuildFeedsOutcome, FeedTier } from "@/lib/types";
import { after } from "next/server";
import { cronAuthorized } from "@/lib/cron/auth";
import { startRun } from "@/lib/cron/job-log";
import { TIERS, isTier } from "@/lib/cron/feed-schedule";
import { rebuildFeeds } from "@/lib/services/cache";
import { kickAfterToday, kickFromSchedule } from "@/lib/cron/deploy-kick";
import { nextCursor, planRound, type RoundCursor } from "@/lib/cron/tier-round";
import { claimKey, loadSaved, releaseKey, saveFeed } from "@/lib/services/feed-store";

export const dynamic = "force-dynamic";

const cursorKey = (tier: FeedTier) => `build-feeds:cursor:${tier}`;
const lockKey = (tier: FeedTier) => `build-feeds:claim:${tier}`;

// A tier runs on one server at a time. runningTiers only knows this server, so the claim is also saved where every
// server reads it: two calls that land on two servers used to build the same feeds twice, side by side, against GTech.
// The claim is taken in one database step (claimKey), so two calls in the same second cannot both get it. It ends when
// the run reports back, or by itself after the time budget if the server was stopped.
const claimTier = (tier: FeedTier) => claimKey(lockKey(tier), BUILD_FEEDS_LOCK_MS);

/** Starts the same tier again for the feeds this run did not reach. Never throws. */
async function continueTier(req: Request, tier: FeedTier, chain: number) {
  try {
    const url = new URL(req.url);
    url.searchParams.set("tier", tier);
    url.searchParams.set("chain", String(chain));
    url.searchParams.delete("wait");
    await fetch(url, { headers: { authorization: req.headers.get("authorization") || "" }, cache: "no-store", signal: AbortSignal.timeout(BUILD_FEEDS_START_WAIT_MS) });
  } catch (e) {
    console.warn(`[build-feeds] ${tier}: could not continue:`, e instanceof Error ? e.message : e);
  }
}

async function runTier(req: Request, tier: FeedTier, chain: number): Promise<{ jobs: BuildFeedsOutcome[]; left: number }> {
  const { minAgeMinutes, jobs } = TIERS[tier];
  const list = jobs();
  const out: BuildFeedsOutcome[] = [];
  const began = Date.now();
  runningTiers.add(tier);
  const finish = await startRun(`build-feeds:${tier}`, req);
  const saved = (await loadSaved(cursorKey(tier)))?.value as RoundCursor | undefined;
  // a chained call finishes the round the first call began; it does not wrap to the top and rebuild what that call just built
  const plan = planRound(saved, list.length, chain);
  const first = plan.first;
  let done = 0;
  try {
    for (; done < plan.limit; done++) {
      if (Date.now() - began > BUILD_FEEDS_BUDGET_MS) break;
      const { name, run } = list[(first + done) % list.length];
      const t0 = Date.now();
      try {
        await rebuildFeeds(minAgeMinutes * 60_000, run);
        out.push({ name, ms: Date.now() - t0, ok: true });
      } catch (e) {
        const error = e instanceof Error ? e.message.slice(0, 200) : "failed";
        out.push({ name, ms: Date.now() - t0, ok: false, error });
      }
    }
  } finally {
    runningTiers.delete(tier);
    // a finished round starts from the top next time; a cut one from the first job it did not reach
    await saveFeed(cursorKey(tier), nextCursor(plan, done, list.length), Date.now());
    await releaseKey(lockKey(tier));
  }
  const failed = out.filter((o) => !o.ok);
  await finish(!failed.length ? "ok" : failed.length < out.length ? "partial" : "failed", failed.map((f) => `${f.name}: ${f.error}`).join(", "));
  const total = out.reduce((sum, o) => sum + o.ms, 0);
  const left = plan.limit - out.length;
  console.log(
    `[build-feeds] ${tier}: ${out.length - failed.length}/${out.length} ok in ${Math.round(total / 1000)}s` +
      (left ? `; ${left} left for the next run` : "") +
      (failed.length ? `; failed: ${failed.map((f) => `${f.name} (${f.error})`).join(", ")}` : ""),
  );
  return { jobs: out, left };
}

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const tier = params.get("tier");
  if (!isTier(tier)) return Response.json({ ok: false, error: "tier must be today, stock or slow" }, { status: 400 });
  if (runningTiers.has(tier)) return Response.json({ ok: true, tier, status: "already running" }, { status: 202 });
  if (!(await claimTier(tier))) return Response.json({ ok: true, tier, status: "already running on another server" }, { status: 202 });
  const chain = Math.max(0, Math.min(BUILD_FEEDS_MAX_CHAIN, Number(params.get("chain")) || 0));

  if (params.get("wait") === "1") {
    const { jobs, left } = await runTier(req, tier, chain);
    return Response.json({ ok: jobs.every((j) => j.ok), tier, jobs, left });
  }
  after(async () => {
    await kickFromSchedule(req, tier); // first call on a new data-code version starts the other tiers (lib/cron/deploy-kick.ts)
    const { left } = await runTier(req, tier, chain);
    // out of time with feeds still to build: go on in a new call (its own time budget) instead of waiting for the schedule
    if (left > 0 && chain < BUILD_FEEDS_MAX_CHAIN) await continueTier(req, tier, chain + 1);
    // the today tier is warm (or out of chained calls): now the tiers a deploy held back may start
    else if (tier === "today") await kickAfterToday(req);
  });
  return Response.json({ ok: true, tier, status: "started" }, { status: 202 });
}
