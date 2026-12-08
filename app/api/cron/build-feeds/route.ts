import { after } from "next/server";
import { cronAuthorized } from "@/lib/cron/auth";
import { TIERS, isTier, type Tier } from "@/lib/cron/feed-schedule";
import { rebuildFeeds } from "@/lib/services/cache";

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

async function runTier(tier: Tier): Promise<Outcome[]> {
  const { minAgeMinutes, jobs } = TIERS[tier];
  const out: Outcome[] = [];
  runningTiers.add(tier);
  try {
    for (const { name, run } of jobs()) {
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
  }
  const failed = out.filter((o) => !o.ok);
  const total = out.reduce((sum, o) => sum + o.ms, 0);
  console.log(`[build-feeds] ${tier}: ${out.length - failed.length}/${out.length} ok in ${Math.round(total / 1000)}s` + (failed.length ? `; failed: ${failed.map((f) => f.name).join(", ")}` : ""));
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
  after(() => runTier(tier));
  return Response.json({ ok: true, tier, status: "started" }, { status: 202 });
}
