import { after } from "next/server";
import { cronAuthorized } from "@/lib/cron/auth";
import { TIERS, isTier, type Tier } from "@/lib/cron/feed-schedule";
import { rebuildFeeds } from "@/lib/services/cache";
import { feedStoreOn, loadSaved, saveFeed } from "@/lib/services/feed-store";

export const dynamic = "force-dynamic";

/**
 * Rebuilds one tier of the heavy feeds and saves them (docs/SPEED_PLAN.md, step 3). Called by Supabase Cron:
 *   GET /api/cron/build-feeds?tier=today|stock|slow   with   Authorization: Bearer <CRON_SECRET>
 *
 * It answers at once (202) and builds after the reply, so the caller's short HTTP timeout never cuts a build off.
 * Add ?wait=1 to wait and get each job's time and result (for a manual check). A tier already running on this server
 * is not started a second time.
 */
const runningTiers = new Set<Tier>();

type Outcome = { name: string; ms: number; ok: boolean; error?: string };

/**
 * Vercel stops a function after 300 s. A cold tier takes longer than that, and a run cut off in the middle always lost
 * the same jobs: the ones at the end of the list. So no job is started after BUDGET_MS, and the run saves where it
 * stopped; the next run of the tier starts there and goes round the list.
 */
const BUDGET_MS = 200_000;
const cursorKey = (tier: Tier) => `build-feeds:cursor:${tier}`;

async function runTier(tier: Tier): Promise<Outcome[]> {
  const { minAgeMinutes, jobs } = TIERS[tier];
  const list = jobs();
  const out: Outcome[] = [];
  const began = Date.now();
  runningTiers.add(tier);
  const saved = (await loadSaved(cursorKey(tier)))?.value as { next?: number } | undefined;
  const first = Number.isInteger(saved?.next) && saved!.next! >= 0 && saved!.next! < list.length ? saved!.next! : 0;
  let done = 0;
  try {
    for (; done < list.length; done++) {
      if (Date.now() - began > BUDGET_MS) break;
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
    await saveFeed(cursorKey(tier), { next: done < list.length ? (first + done) % list.length : 0 }, Date.now());
  }
  const failed = out.filter((o) => !o.ok);
  const total = out.reduce((sum, o) => sum + o.ms, 0);
  const left = list.length - out.length;
  console.log(
    `[build-feeds] ${tier}: ${out.length - failed.length}/${out.length} ok in ${Math.round(total / 1000)}s` +
      (left ? `; ${left} left for the next run` : "") +
      (failed.length ? `; failed: ${failed.map((f) => f.name).join(", ")}` : ""),
  );
  return out;
}

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const tier = params.get("tier");
  if (!isTier(tier)) return Response.json({ ok: false, error: "tier must be today, stock or slow" }, { status: 400 });
  if (runningTiers.has(tier)) return Response.json({ ok: true, tier, status: "already running" }, { status: 202 });

  if (params.get("wait") === "1") {
    const jobs = await runTier(tier);
    return Response.json({ ok: jobs.every((j) => j.ok), tier, jobs });
  }
  after(async () => {
    await kickOtherTiersAfterDeploy(req, tier);
    await runTier(tier);
  });
  return Response.json({ ok: true, tier, status: "started" }, { status: 202 });
}

const KICK_KEY = "build-feeds:deploy-kick";

/**
 * Saved copies belong to one version of the data code (lib/services/feed-store.ts, deployVersion), so after a deploy that
 * changes it every feed is cold. The today tier is called every 5 minutes, but stock waits up to 15 minutes and slow up
 * to an hour, and until then the first person to open those pages waits for GTech. So the first scheduled call that
 * version sees also starts the other two tiers, each in its own call (its own time budget). A marker saved for the
 * version makes this happen once, whichever server answers; a deploy that keeps the copies keeps the marker too.
 */
async function kickOtherTiersAfterDeploy(req: Request, tier: Tier) {
  if (!feedStoreOn()) return;
  if (await loadSaved(KICK_KEY)) return;
  await saveFeed(KICK_KEY, { by: tier }, Date.now());
  const base = new URL(req.url);
  const auth = req.headers.get("authorization") || "";
  await Promise.all(
    (["today", "stock", "slow"] as const)
      .filter((t) => t !== tier)
      .map(async (t) => {
        try {
          const url = new URL(base.pathname, base.origin);
          url.searchParams.set("tier", t);
          // the other call answers 202 at once and builds after its reply
          await fetch(url, { headers: { authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
        } catch (e) {
          console.warn(`[build-feeds] could not start ${t} after deploy:`, e instanceof Error ? e.message : e);
        }
      }),
  );
}
