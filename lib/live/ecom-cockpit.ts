// Performance cockpit for the e-com report. Port of the legacy Cockpit view (finance-dashboard/ecom-report/index.html).
// Live inputs: the editable targets in Supabase (readAppConfig: perf_targets, category_targets), the live Shopify
// new-customer feed (getNewCustomers) and the live stock guard (getStockAdsGuard). Everything else is not computed
// live yet and returns null with the reason in fallbackFor(...); the view shows that reason.
// Margin is never shown: the legacy cockpit showed profit as "delivered POAS" and booked revenue per Rs 1, not margin.
import { COCKPIT_FALLBACK_KEYS } from "@/lib/constants";
import type { CategoryTargets, PerfCockpit, PerfTargets, PoasTrend, Scoreboard } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

// These three need inputs this app does not compute live yet (the contribution margin and the delivered-sales model).
// Each returns null with the plain reason; nothing is estimated.
function loadPerfCockpit(): PerfCockpit | null {
  markFallback(
    COCKPIT_FALLBACK_KEYS.cockpit,
    "The performance cockpit needs the contribution margin and the delivered-sales model. This app does not compute them live yet.",
  );
  return null;
}

function loadScoreboard(): Scoreboard | null {
  markFallback(
    COCKPIT_FALLBACK_KEYS.scoreboard,
    "The channel scoreboard needs the weekly platform plan, the live Google Ads, Snapchat and TikTok feeds, and the contribution margin. None of those are connected to this app yet.",
  );
  return null;
}

/** Profit per Rs 1 of ads over time. Needs the contribution margin and daily Shopify net sales, which this app does not compute live yet. */
export function loadPoasTrend(): PoasTrend | null {
  markFallback(
    COCKPIT_FALLBACK_KEYS.trend,
    "Profit per Rs 1 of ads needs the contribution margin and daily Shopify net sales. This app does not compute them live yet.",
  );
  return null;
}

/** Reads one editable document from Supabase and records why it is missing. */
async function readConfigDoc<T>(key: string, label: string, markKey: string): Promise<T | null> {
  const doc = await readAppConfig<T>(key);
  if (doc) {
    clearFallback(markKey);
    return doc;
  }
  markFallback(markKey, `${label} are not saved in the app yet. The "${key}" document is missing or could not be read.`);
  return null;
}

// Everything the cockpit reads. Each value is null when its source is not live; fallbackFor(COCKPIT_FALLBACK_KEYS.*) says why.
export async function loadCockpit() {
  const [targets, categories] = await Promise.all([
    readConfigDoc<PerfTargets>("perf_targets", "Performance targets", COCKPIT_FALLBACK_KEYS.targets),
    readConfigDoc<CategoryTargets>("category_targets", "Category targets", COCKPIT_FALLBACK_KEYS.categories),
  ]);
  return {
    cockpit: loadPerfCockpit(),
    targets,
    scoreboard: loadScoreboard(),
    trend: loadPoasTrend(),
    categories,
  };
}
