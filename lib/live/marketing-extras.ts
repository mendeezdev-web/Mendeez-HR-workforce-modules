// Marketing spend ledger types and the source notes for the Marketing files.
// Nothing here reads the legacy snapshot files in data/marketing/. The spend ledger has no live feed yet,
// so getSpendLedger is gone: the views show "not connected" instead of old numbers.

export type SpendLine = {
  key: string;
  label: string;
  group: string;
  budget: number | null;
  spent: number;
  basis: string;
  basis_note: string;
  fresh_to: string | null;
  left: number | null;
  used_pct: number | null;
  sends?: { date: string; name: string; recipients: number; cost: number }[];
};

export type SpendLedger = {
  generated: string;
  month: string;
  days_elapsed: number;
  days_in_month: number;
  month_elapsed_pct: number;
  lines: SpendLine[];
  totals: {
    ads: { budget: number | null; spent: number; left: number | null; used_pct: number | null };
    sms: { budget: number | null; spent: number; left: number | null; used_pct: number | null };
    all: { budget: number | null; spent: number; left: number | null; used_pct: number | null; partial_budget?: boolean };
  };
  next_month: { month: string; ads_budget: number; sms_budget: number; total: number; note: string };
  notes: string[];
};

// Where each marketing file gets its numbers today. No file here has a live loader yet: every key or table
// named in "needs" is missing from mendeez-live/.env.local (checked by name), or the file is typed in by people.
// "snapshot" = read from data/marketing/ as built by the legacy tools; "authored" = typed in by people.
export type MarketingSource = { file: string; mode: "snapshot" | "authored"; needs: string };

export const MARKETING_SOURCES: MarketingSource[] = [
  { file: "channel_scoreboard.json", mode: "snapshot", needs: "META_ACCESS_TOKEN, plus the Google, Snapchat and TikTok feeds below" },
  { file: "google_ads.json", mode: "snapshot", needs: "a Google Ads API key (none set; the feed is a Google Ads script that publishes to a sheet)" },
  { file: "snapchat.json", mode: "snapshot", needs: "a Supermetrics key or Snapchat Ads API credentials (none set)" },
  { file: "tiktok.json", mode: "snapshot", needs: "a Supermetrics key or TikTok Business API credentials (none set)" },
  { file: "campaigns.json", mode: "snapshot", needs: "META_ACCESS_TOKEN (META_AD_ACCOUNT_ID is set)" },
  { file: "perf_cockpit.json", mode: "snapshot", needs: "META_ACCESS_TOKEN, plus the Google, Snapchat and TikTok feeds" },
  { file: "perf_report.json", mode: "snapshot", needs: "META_ACCESS_TOKEN" },
  { file: "poas_trend.json", mode: "snapshot", needs: "META_ACCESS_TOKEN, plus the Google, Snapchat and TikTok feeds" },
  { file: "new_customers.json", mode: "snapshot", needs: "META_ACCESS_TOKEN for Meta spend and cost per new customer (new-customer counts are live from Shopify in lib/live/new-customers.ts); Google, Snapchat and TikTok spend, the courier return rate and the break-even ROAS have no live feed yet" },
  { file: "billing.json", mode: "authored", needs: "a Supabase table for marketing billing lines" },
  { file: "spend_ledger.json", mode: "authored", needs: "a Supabase table for budgets and SMS sends; ad spend also needs META_ACCESS_TOKEN" },
  { file: "stock_ads_guard.json", mode: "snapshot", needs: "META_ACCESS_TOKEN for the weak-landings check (publish gap and oversell are live in lib/live/stock-ads-guard.ts)" },
  { file: "think_actions.json", mode: "snapshot", needs: "META_ACCESS_TOKEN; the human decisions and call history also need a Supabase table" },
  { file: "influencers.json", mode: "authored", needs: "Supabase tables for influencers and their posts" },
];

// One line for a Marketing tab: what the file is and what would make it live.
export function sourceNote(file: string): string {
  const s = MARKETING_SOURCES.find((x) => x.file === file);
  if (!s) return "";
  return `${s.mode === "authored" ? "Typed in, not live" : "Snapshot, not live"}: needs ${s.needs}.`;
}
