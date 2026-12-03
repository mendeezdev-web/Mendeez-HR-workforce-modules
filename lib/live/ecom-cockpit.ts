// Performance cockpit for the e-com report. Port of the legacy Cockpit view (finance-dashboard/ecom-report/index.html).
// Live inputs: the editable targets in Supabase (readAppConfig: perf_targets, category_targets), the live Shopify
// new-customer feed (getNewCustomers) and the live stock guard (getStockAdsGuard). Everything else is not computed
// live yet and returns null with the reason in fallbackFor(...); the view shows that reason.
// Margin is never shown: the legacy cockpit showed profit as "delivered POAS" and booked revenue per Rs 1, not margin.
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

export type CockpitMove = { src: string; text: string } | string;

export type PerfCockpit = {
  refreshed_at: string;
  month: string;
  mode: string;
  mode_why: string;
  pace: {
    sales_target_booked: number;
    booked_mtd: number;
    projected_eom: number;
    gap_to_target: number;
    pace_pct: number;
    required_per_day: number;
    run_rate_per_day: number;
    days_elapsed: number;
    days_left: number;
    delivered_sales_if_hit: number;
    delivered_factor: number;
  };
  spend: { spend_target: number; spend_30d_rate: number; spend_pace_pct: number; booked_mer_actual: number; booked_mer_target: number };
  profit: { delivered_poas: number; delivered_roas: number; breakeven_roas: number; target_delivered_poas: number };
  category_priority: { cat: string; cover_days: number | null; stock_flag: string; per_mo_ecom: number; lost_ecom_per_mo: number; demand: number; score: number }[];
  push_list: string[];
  restock_risk: { cat: string; cover_days: number | null; stock_flag: string; sellable_units: number }[];
  channel_headroom: { bucket: string; spend_pkr: number; roas: number; target_roas: number; headroom_pct: number }[];
  guards: {
    creative: { live_winners: number; fatiguing: number; live_total: number; pipeline_last_updated: string; pipeline_stale: boolean; basis: string };
    live_sale: { label: string; end: string; days_left: number; why: string } | null;
    next_moment: { label: string; date: string; in_days: number; why: string } | null;
  };
  moves: CockpitMove[];
  note: string;
};

export type PerfTargets = {
  refreshed_at: string;
  month: string;
  targets: { sales_target_booked: number; spend_target: number; booked_mer_target: number };
  pace: { booked_mtd: number; projected_eom: number; gap_to_target: number; required_per_day: number; status: string; days_left: number };
  spend_30d_rate: number;
  spend_pace_pct: number;
  focus_categories: string[];
  restock_risk_categories: string[];
  roas_targets: { gate: number; scale: number; floor: number };
  mode: string;
  mode_note: string;
  moves: string[];
  creative_live_winners: number;
  creative_fatiguing: number;
  live_sale: { label: string; end: string; days_left: number } | null;
  note: string;
};

export type Scoreboard = {
  generated: string;
  available: boolean;
  month: string;
  in_sale: boolean;
  sale: { label: string; start: string; end: string } | null;
  days_elapsed: number;
  days_in_month: number;
  thresholds: { basis: string; blended_rto_pct: number; rto_window: string; roas_floor: number; roas_gate: number; roas_scale: number; step_pct: number; sample_floor_spend_30d_pkr: number };
  margin: { ecom_margin_pct: number; breakeven_roas: number; delivered_factor: number };
  plan: { month_total: number; plan_to_date: number; this_week: { start: string; end: string; total: number; per_day: number } | null };
  deployment: { plan_per_day_this_week: number; actual_7d_per_day: number; deployed_pct: number; gap_per_day: number; actual_mtd: number; plan_to_date: number };
  headline: string;
  mode: string;
  platforms: {
    key: string;
    label: string;
    status_label: string;
    reason_short: string;
    rule_roas: number | null;
    returns_adjusted_roas_30d: number | null;
    plan_per_day_this_week: number | null;
    spend_7d_per_day: number | null;
    deployed_pct_yesterday: number | null;
    deployed_pct: number | null;
    spend_mtd: number | null;
    plan_to_date: number | null;
    suggested_delta_pct: number | null;
    suggested_next_week_per_day: number | null;
    status: string;
    reason: string;
  }[];
  notes: string[];
};

export type PoasTrend = {
  generated: string;
  available: boolean;
  window: string;
  margin_pct: number;
  delivered_factor: number;
  breakeven_roas: number;
  target_floor_poas: number;
  series: {
    date: string;
    spend: number;
    shop_net: number;
    mer: number | null;
    delivered_mer: number | null;
    delivered_poas: number | null;
    delivered_poas_7d: number | null;
  }[];
  latest: { date: string; delivered_poas: number | null; delivered_poas_7d: number | null; prior_7d: number | null; change_7d_pct: number | null } | null;
  flags: { decaying: boolean; below_target: boolean; in_sale: boolean };
  note: string;
};

export type CategoryTargets = {
  generated: string;
  available: boolean;
  month: string;
  days_in_month: number;
  days_elapsed: number;
  days_left: number;
  categories: {
    category: string;
    share_pct: number;
    target: number;
    mtd: number;
    pace_pct: number | null;
    status: string;
    required_per_day: number | null;
    stock_flag: string;
    cover_days: number | null;
    sellable_units: number | null;
    push: boolean;
  }[];
  totals: { target: number; mtd: number; pace_pct: number; required_per_day: number; run_rate_per_day: number; status: string };
  note: string;
};

/** Keys the cockpit uses to record why a card is empty. The view reads fallbackFor(key). */
export const COCKPIT_FALLBACK_KEYS = {
  cockpit: "ecom-cockpit",
  scoreboard: "ecom-scoreboard",
  trend: "ecom-poas-trend",
  targets: "ecom-config-perf_targets",
  categories: "ecom-config-category_targets",
} as const;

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
