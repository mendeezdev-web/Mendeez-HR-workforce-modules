// Campaigns for the e-com report. Port of the legacy Campaigns view (finance-dashboard/ecom-report/index.html).
// Every feed is read live. Meta cards come from the Meta Marketing API (lib/live/meta-*.ts) and need META_ACCESS_TOKEN.
// Any card whose source is not live returns null and records the plain reason with markFallback; the view shows it.
// Nothing here reads a bundled or saved file.
import { markFallback } from "@/lib/live/fallback-state";
import { getStockAdsGuard, type StockAdsGuardFeed } from "./stock-ads-guard";
import { loadPoasTrend, type PoasTrend } from "./ecom-cockpit";
import { buildAdsDaily } from "./meta-ads-daily";
import { loadMetaCore } from "./meta-campaigns";
import { loadMetaCreatives, loadMetaPerfReport } from "./meta-ads";

export type MetaCampaignSnap = {
  id: string;
  name: string;
  objective: string;
  effective_status: string;
  account?: string;
  account_name: string;
  since?: string | null;
  daily_budget_pkr: number | null;
  spend_pkr: number;
  purchases: number;
  revenue_pkr: number;
  roas: number;
  frequency: number;
  impressions: number;
  ctr_pct: number;
  cpc_pkr: number;
};

export type MetaCampaignsFile = {
  refreshed_at: string;
  data_source: string;
  data_source_note: string;
  ad_accounts: { id: string; name: string; error?: string }[];
  period_options: { key: string; label: string; is_default?: boolean }[];
  periods: Record<
    string,
    {
      date_range?: string;
      summary: { active_campaigns: number; total_spend_pkr: number; total_purchases: number; estimated_revenue_pkr: number; blended_roas: number };
      campaigns: MetaCampaignSnap[];
    }
  >;
};

// Google, Snapchat and TikTok share one shape in the feeds: a summary and a campaign list per window.
export type OtherChannelFile = {
  as_of: string;
  source: string;
  account: string;
  currency: string;
  connected?: boolean;
  active?: boolean;
  note?: string;
  attribution_note?: string;
  periods: Record<
    string,
    {
      summary: { spend_pkr: number; roas: number; value_pkr?: number; conversions?: number; purchases?: number; clicks?: number; impressions?: number };
      campaigns: { name: string; spend_pkr: number; roas?: number; conversions?: number; value_pkr?: number }[];
    }
  >;
};

// Curated MENDEEZ -> agency priorities. No source in this app yet, so the report always carries directives: null.
export type CuratedDirectives = {
  updated: string;
  title: string;
  note: string;
  actions: { priority: number; tag: string; added?: string; text: string }[];
};

export type PerfReport = {
  generated: string;
  available: boolean;
  latest_day: string;
  window: string;
  note: string;
  tree: {
    campaign: {
      id: string;
      name: string;
      status: string;
      objective: string;
      since: string | null;
      budget: number | null;
      metrics: { spend: number; purchases: number; revenue: number; roas: number; frequency?: number };
    };
    adsets: {
      id: string;
      name: string;
      status: string;
      optimization: string;
      learning?: string | null;
      start?: string | null;
      end?: string | null;
      budget: number | null;
      metrics: { spend: number; purchases: number; revenue: number; roas: number };
    }[];
  }[];
  budget_pacing: { id: string; name: string; status: string; daily_budget: number | null; spend_yesterday: number | null; util_pct: number | null }[];
  change_log: { at: string; actor: string; type: string; label: string; object_name: string; old?: unknown; new?: unknown }[];
  directives?: CuratedDirectives | null;
};

export type ThinkActions = {
  generated: string;
  available: boolean;
  window: { from: string; to: string; data_dates: number };
  summary: { calls_actionable: number; compliance_pct: number | null; judged_calls: number; median_hours_to_act: number | null; agency_changes_7d: number; meta_auto_changes_7d: number };
  calls: {
    data_date: string;
    campaign: string;
    action: string;
    label: string;
    status: string;
    what: string;
    issued_at_pkt: string;
    acted_at_pkt: string | null;
    hours_to_act: number | null;
    spend_7d: number | null;
  }[];
  open_items: { data_date: string; campaign: string; action: string; status: string; spend_7d: number | null; hours_open: number | null; reason: string }[];
  note: string;
};

export type StockAdsGuard = StockAdsGuardFeed;

// Daily engine: the campaign judgement built from the live Meta pull (lib/live/meta-ads-daily.ts).
export type AdsDailyFile = {
  data_date?: string;
  generated?: string;
  totals?: {
    yesterday?: { spend: number; roas: number | null; purchases: number };
    last_7d?: { spend: number; roas: number | null; purchases: number };
    prev_7d?: { spend: number; roas: number | null; purchases: number };
  };
  campaigns?: { name: string; action?: string | null; label?: string | null; reason?: string | null }[];
  portfolio_findings?: (string | { text?: string; label?: string })[];
};

// Ad-level creative board, built from the live Meta ad-level pull (lib/live/meta-ads.ts).
export type AdCreativesFile = {
  refreshed_at?: string;
  window?: string;
  source?: string;
  note?: string;
  count?: number;
  top: {
    name: string;
    campaign: string;
    status?: string;
    account?: string;
    spend: number;
    revenue?: number;
    roas: number;
    purchases?: number;
    cpa?: number | null;
    ctr: number;
    freq: number;
    tag: string;
  }[];
};

// Mergn retention journeys (email / SMS). Fields as the legacy renderMergn reads them.
export type MergnFile = {
  as_of?: string;
  window?: string;
  headline?: { attributed_revenue_pkr: number; conversions: number; journeys_share_pct: number | null };
  channels?: { channel: string; conv: number; revenue_pkr: number; roi_pct: number | null }[];
  journeys?: { name: string; status: string; ctr: number | null; conv: number; revenue_pkr: number }[];
  flags?: string[];
};

// Non-Meta channels have no live feed built in this app, so each one says so. No file is read in their place.
export const CHANNEL_REASONS = {
  google: "Google Ads is not connected to this app yet. No live Google Ads feed is built, so its spend and ROAS are not shown.",
  snapchat: "Snapchat is not connected to this app yet. No live Snapchat feed is built, so its spend and ROAS are not shown.",
  tiktok: "TikTok is not connected to this app yet. No live TikTok feed is built, so its spend and ROAS are not shown.",
  mergn: "Mergn retention journeys are not connected to this app yet. No live Mergn feed is built, so journeys and revenue are not shown.",
} as const;

function notConnected<T>(key: string, reason: string): T | null {
  markFallback(key, reason);
  return null;
}

export const FALLBACK_KEYS = {
  google: "ecom-google",
  snapchat: "ecom-snapchat",
  tiktok: "ecom-tiktok",
  mergn: "ecom-mergn",
  think: "ecom-think",
  meta: "ecom-meta-campaigns",
  creatives: "ecom-meta-creatives",
  perf: "ecom-meta-perf",
  poas: "ecom-poas-trend",
} as const;

/** Every feed the campaigns view reads. A null feed comes with its reason in fallbackFor(FALLBACK_KEYS[name]). */
export async function loadCampaigns() {
  const core = await loadMetaCore();
  const [creatives, perf, stock] = await Promise.all([loadMetaCreatives(), loadMetaPerfReport(), getStockAdsGuard()]);
  const trend: PoasTrend | null = loadPoasTrend();
  return {
    meta: core?.file ?? null,
    adsDaily: core ? buildAdsDaily(core) : null,
    creatives,
    perf,
    google: notConnected<OtherChannelFile>(FALLBACK_KEYS.google, CHANNEL_REASONS.google),
    snapchat: notConnected<OtherChannelFile>(FALLBACK_KEYS.snapchat, CHANNEL_REASONS.snapchat),
    tiktok: notConnected<OtherChannelFile>(FALLBACK_KEYS.tiktok, CHANNEL_REASONS.tiktok),
    mergn: notConnected<MergnFile>(FALLBACK_KEYS.mergn, CHANNEL_REASONS.mergn),
    think: notConnected<ThinkActions>(
      FALLBACK_KEYS.think,
      "The think log needs a saved history of the daily calls and what the agency did after each one. This app does not keep that history yet.",
    ),
    stock,
    trend,
  };
}
