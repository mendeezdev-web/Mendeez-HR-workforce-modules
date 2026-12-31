import { CREATIVE_PLAN_STALE_MS, CREATIVE_PLAN_TTL_MS, RETRY_AFTER_FAILURE_MS, WAIT_FOR_BUILD_MS } from "@/lib/constants";
import type { CreativePlan } from "@/lib/types";
import { after } from "next/server";
import { buildLiveCreativePlan } from "@/lib/live/creative-feed-build";

// ---- live build cache ------------------------------------------------------------------------------
let built: { at: number; feed: CreativePlan } | null = null;
let failure: { at: number; reason: string } | null = null;
let building: Promise<void> | null = null;

function reasonOf(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/\s+/g, " ").slice(0, 200);
}

// one build at a time; the outcome lands in `built` or `failure`
function runBuild(): Promise<void> {
  if (!building) {
    building = buildLiveCreativePlan()
      .then((feed) => {
        built = { at: Date.now(), feed };
        failure = null;
      })
      .catch((e: unknown) => {
        failure = { at: Date.now(), reason: reasonOf(e) };
        // the page only says the feed could not be built; the reason is in the server log
        console.warn("[creative-plan] live build failed:", failure.reason);
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

async function finishedWithin(p: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const done = p.then(() => true);
  const ok = await Promise.race([done, timeout]);
  clearTimeout(timer);
  return ok;
}

/**
 * The creative feed, live only. Cached 15 minutes, then served up to an hour longer while it rebuilds behind the page.
 * Waits up to 45 s for a cold build. Returns null while the build
 * is still running or has failed; the caller shows that as "not available". A failed build is retried after 3 minutes.
 */
export async function getCreativePlan(): Promise<CreativePlan | null> {
  if (built && Date.now() - built.at < CREATIVE_PLAN_TTL_MS) return built.feed;
  // a feed that has just expired is shown (its "feed generated" time is on the page) while the next one builds,
  // so the team does not wait up to 45 s every 15 minutes
  if (built && Date.now() - built.at < CREATIVE_PLAN_TTL_MS + CREATIVE_PLAN_STALE_MS) {
    if (!building && (!failure || Date.now() - failure.at >= RETRY_AFTER_FAILURE_MS)) {
      const run = runBuild();
      try {
        // on Vercel the function is frozen once the response ends unless the work is handed to after()
        after(() => run);
      } catch {
        // not inside a request: the build simply runs to the end
      }
    }
    return built.feed;
  }
  if (!building && (!failure || Date.now() - failure.at >= RETRY_AFTER_FAILURE_MS)) void runBuild();
  if (building) await finishedWithin(building, WAIT_FOR_BUILD_MS);
  if (built && Date.now() - built.at < CREATIVE_PLAN_TTL_MS) return built.feed;
  return null;
}

