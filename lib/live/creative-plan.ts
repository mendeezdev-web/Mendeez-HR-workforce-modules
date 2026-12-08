import { after } from "next/server";
import { buildLiveCreativePlan } from "@/lib/live/creative-feed-build";

// Creative engine feed (tools/build_creative_plan.mjs in the legacy app). Units and public prices only.
// getCreativePlan() builds the feed LIVE (Shopify + GTech, Meta only when its token is set) and caches it in memory
// for 15 minutes. When the live build fails it returns null; there is no snapshot fallback.
const TTL_MS = 15 * 60_000;
const RETRY_AFTER_FAILURE_MS = 3 * 60_000;
const WAIT_FOR_BUILD_MS = 45_000;
/** past the TTL, the last feed is still shown at once for this long while one rebuild runs behind the page */
const STALE_MS = 60 * 60_000;

export type CreativeCandidate = {
  id: string;
  signal: string;
  rank: number;
  score: number;
  design: string;
  desc: string;
  cat?: string;
  item_base?: string;
  format?: string;
  format_options?: string[];
  channel?: string;
  colours?: string[];
  message?: string;
  why?: string;
  needs_shoot?: boolean;
  brief?: Record<string, string>;
  adset?: { id: string; name: string; campaign?: string } | null;
  ref_ad?: string | null;
  ad_numbers?: unknown;
  url?: string | null;
  due_by?: string | null;
  offer_text?: string | null;
  offer_pending?: boolean;
  campaign_dates?: unknown;
  title?: string | null;
};

export type CreativeShootItem = {
  design: string;
  desc: string;
  cat: string;
  units: number;
  online: number;
  offer: string | null;
  bonus_pct: number;
  score: number;
  colours: number;
};

export type CreativeRules = {
  week_jobs: number;
  mix: Record<string, number>;
  max_share_one_category?: number;
  no_repeat_days?: number;
  low_stock_units?: number;
  ad_need?: { cooldown_days?: number };
  // the plain-words reason for each signal, shown on the Rules tab
  formulas?: Record<string, string>;
};

export type CreativeCategoryRow = {
  cat: string;
  units: number;
  s30: number;
  designs: number;
  cover_months: number | null;
};

export type CreativePlan = {
  generated: string;
  stock_as_of: string;
  images_synced: string;
  note: string;
  totals: Record<string, number>;
  rules: CreativeRules;
  categories?: CreativeCategoryRow[];
  candidates: CreativeCandidate[];
  shoot_list: CreativeShootItem[];
  ad_sets?: Record<
    string,
    {
      name?: string;
      campaign?: string;
      campaign_since?: string | null;
      campaign_until?: string | null;
      adset_end?: string | null;
      ads?: { id: string; name?: string; spend_7d?: number; roas?: number | null; ctr?: number | null }[];
    }
  >;
  designs?: Record<string, CreativeDesignStock>;
};

// Per-design stock and price from the feed (units and public prices only).
export type CreativeDesignStock = {
  units: number;
  online: number;
  shops_units: number;
  ticket: number | null;
  now_price: number | null;
  offer: string | null;
  /** Shopify product photo URLs for the design (at most six), first one is the hero */
  images: string[];
};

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
  if (built && Date.now() - built.at < TTL_MS) return built.feed;
  // a feed that has just expired is shown (its "feed generated" time is on the page) while the next one builds,
  // so the team does not wait up to 45 s every 15 minutes
  if (built && Date.now() - built.at < TTL_MS + STALE_MS) {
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
  if (built && Date.now() - built.at < TTL_MS) return built.feed;
  return null;
}

export const SIGNAL_LABEL: Record<string, string> = {
  ad_need: "Ad need",
  new_arrival: "New arrival",
  ride_it: "Ride it",
  clear_it: "Clear it",
  category_push: "Category push",
  story: "Story",
  agency_request: "Agency request",
  freestyle: "Own idea",
  manual: "Added",
};
