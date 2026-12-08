// Live Meta campaign insights for the e-com report. Read-only GETs only.
// Port of finance-dashboard/tools/refresh_marketing.ps1: the same seven date presets, the same purchase and revenue
// rules (purchase, omni_purchase, pixel purchase), the same 14-day daily series per campaign, the same blended ROAS.
// Shape: MetaCampaignsFile in ./ecom-campaigns.
// Each account is read on its own. A failing primary account fails the pull; a failing other account is left out and
// named in ad_accounts[].error.
import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { graphRows, metaAccounts, metaGate, purchases, scrubMeta } from "@/lib/api/meta";
import type { MetaCampaignSnap, MetaCampaignsFile } from "./ecom-campaigns";

type Row = Record<string, unknown>;

export const CAMPAIGN_PERIODS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last_7d", label: "Last 7 days" },
  { key: "last_14d", label: "Last 14 days" },
  { key: "last_30d", label: "Last 30 days" },
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
] as const;

export const INSIGHT_FIELDS =
  "campaign_id,campaign_name,date_start,date_stop,spend,impressions,clicks,ctr,cpc,frequency,reach,inline_link_clicks,actions,action_values";

export type MetaCampaignInfo = {
  name: string;
  objective: string;
  status: string;
  since: string | null;
  until: string | null;
  daily_budget_pkr: number | null;
};

export type MetaDailyRow = {
  date: string;
  campaign_id: string;
  name: string;
  account: string;
  account_name: string;
  effective_status: string;
  spend_pkr: number;
  purchases: number;
  revenue_pkr: number;
  impressions: number;
  clicks: number;
  ctr_pct: number;
  cpc_pkr: number;
  frequency: number;
  reach: number;
};

export type MetaCore = {
  file: MetaCampaignsFile;
  daily: MetaDailyRow[];
  info: Map<string, MetaCampaignInfo>;
  accounts: { id: string; name: string }[];
  yesterday: string;
};

export const r2 = (x: number) => Math.round(x * 100) / 100;
export const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
export const dateOnly = (v: unknown) => (v ? String(v).slice(0, 10) : null);

/** Runs one live Meta read for a card. Returns null, with the reason stored for the card, when the token is missing or Meta fails. */
export async function metaCard<T>(name: string, pull: () => Promise<T>): Promise<T | null> {
  const markKey = `ecom-meta-${name}`;
  const gate = metaGate();
  if (gate) {
    markFallback(markKey, `${gate}.`);
    return null;
  }
  try {
    const value = await cached(`meta:${name}`, TTL.ads, pull, SERVE_STALE);
    clearFallback(markKey);
    return value;
  } catch (e) {
    const why = scrubMeta(e instanceof Error ? e.message : "unknown error");
    console.warn(`[meta] ${name}: ${why}`);
    markFallback(markKey, `The live Meta read failed (${why}).`);
    return null;
  }
}

/** Yesterday in Pakistan time, the fallback when Meta returns no yesterday rows. */
export function pktYesterday() {
  const d = new Date(Date.now() + 5 * 3600_000);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Current time in Pakistan time, as "YYYY-MM-DD HH:mm". */
export function pktStamp() {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

export async function campaignInfo(accountId: string): Promise<Map<string, MetaCampaignInfo>> {
  const rows = await graphRows(`/act_${accountId}/campaigns`, {
    fields: "id,name,objective,effective_status,start_time,stop_time,daily_budget",
  });
  const out = new Map<string, MetaCampaignInfo>();
  for (const c of rows) {
    out.set(String(c.id), {
      name: String(c.name || ""),
      objective: String(c.objective || ""),
      status: String(c.effective_status || ""),
      since: dateOnly(c.start_time),
      until: dateOnly(c.stop_time),
      daily_budget_pkr: c.daily_budget ? Math.round(num(c.daily_budget) / 100) : null,
    });
  }
  return out;
}

function snapOf(row: Row, info: MetaCampaignInfo | undefined, account: { id: string; name: string }): MetaCampaignSnap {
  const spend = num(row.spend);
  const revenue = purchases(row.action_values);
  return {
    id: String(row.campaign_id || ""),
    name: info?.name || String(row.campaign_name || ""),
    objective: info?.objective || "",
    effective_status: info?.status || "",
    account: `act_${account.id}`,
    account_name: account.name,
    since: info?.since ?? null,
    daily_budget_pkr: info?.daily_budget_pkr ?? null,
    spend_pkr: r2(spend),
    purchases: Math.round(purchases(row.actions)),
    revenue_pkr: Math.round(revenue),
    roas: spend > 0 ? r2(revenue / spend) : 0,
    frequency: r2(num(row.frequency)),
    impressions: Math.round(num(row.impressions)),
    ctr_pct: r2(num(row.ctr)),
    cpc_pkr: r2(num(row.cpc)),
  };
}

function dailyOf(row: Row, info: MetaCampaignInfo | undefined, account: { id: string; name: string }): MetaDailyRow {
  return {
    date: String(row.date_start || ""),
    campaign_id: String(row.campaign_id || ""),
    name: info?.name || String(row.campaign_name || ""),
    account: `act_${account.id}`,
    account_name: account.name,
    effective_status: info?.status || "",
    spend_pkr: r2(num(row.spend)),
    purchases: Math.round(purchases(row.actions)),
    revenue_pkr: Math.round(purchases(row.action_values)),
    impressions: Math.round(num(row.impressions)),
    clicks: Math.round(num(row.clicks)),
    ctr_pct: r2(num(row.ctr)),
    cpc_pkr: r2(num(row.cpc)),
    frequency: r2(num(row.frequency)),
    reach: Math.round(num(row.reach)),
  };
}

function summarize(snaps: MetaCampaignSnap[]) {
  const spend = r2(snaps.reduce((s, c) => s + c.spend_pkr, 0));
  const revenue = Math.round(snaps.reduce((s, c) => s + c.revenue_pkr, 0));
  return {
    active_campaigns: snaps.filter((c) => c.effective_status === "ACTIVE").length,
    total_spend_pkr: spend,
    total_purchases: snaps.reduce((s, c) => s + c.purchases, 0),
    estimated_revenue_pkr: revenue,
    blended_roas: spend > 0 ? r2(revenue / spend) : 0,
  };
}

async function pullCore(): Promise<MetaCore> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const accounts = await metaAccounts();
  const adAccounts: MetaCampaignsFile["ad_accounts"] = [];
  const byPeriod: Record<string, MetaCampaignSnap[]> = {};
  for (const p of CAMPAIGN_PERIODS) byPeriod[p.key] = [];
  const daily: MetaDailyRow[] = [];
  const info = new Map<string, MetaCampaignInfo>();
  let yesterday: string | null = null;
  let good = 0;

  for (const ac of accounts) {
    try {
      const inf = await campaignInfo(ac.id);
      const snaps: Record<string, MetaCampaignSnap[]> = {};
      let yDate: string | null = null;
      for (const p of CAMPAIGN_PERIODS) {
        const rows = await graphRows(`/act_${ac.id}/insights`, { level: "campaign", date_preset: p.key, fields: INSIGHT_FIELDS });
        snaps[p.key] = rows.map((r) => snapOf(r, inf.get(String(r.campaign_id)), ac));
        if (p.key === "yesterday" && rows[0]?.date_start) yDate = dateOnly(rows[0].date_start);
      }
      const series = await graphRows(`/act_${ac.id}/insights`, {
        level: "campaign",
        date_preset: "last_14d",
        time_increment: "1",
        fields: INSIGHT_FIELDS,
      });
      // The account is complete: commit it all at once.
      for (const p of CAMPAIGN_PERIODS) byPeriod[p.key].push(...snaps[p.key]);
      daily.push(...series.map((r) => dailyOf(r, inf.get(String(r.campaign_id)), ac)));
      for (const [id, v] of inf) info.set(id, v);
      adAccounts.push({ id: `act_${ac.id}`, name: ac.name });
      if (!yesterday && yDate) yesterday = yDate;
      good++;
    } catch (e) {
      if (ac.id === primary) throw e;
      adAccounts.push({ id: `act_${ac.id}`, name: ac.name, error: scrubMeta(e instanceof Error ? e.message : "unknown error") });
    }
  }
  if (!good) throw new Error("no Meta ad account could be read");

  const periods: MetaCampaignsFile["periods"] = {};
  for (const p of CAMPAIGN_PERIODS) {
    const campaigns = byPeriod[p.key].sort((a, b) => b.spend_pkr - a.spend_pkr);
    periods[p.key] = { date_range: p.key, summary: summarize(campaigns), campaigns };
  }

  const live = adAccounts.filter((a) => !a.error).map((a) => `${a.id} ${a.name}`.trim());
  const file: MetaCampaignsFile = {
    refreshed_at: new Date().toISOString(),
    data_source: "Meta Marketing API (live)",
    data_source_note: `Live read with META_ACCESS_TOKEN from ${live.join(", ")}. Spend is in the account currency (PKR). Each campaign row names its account.`,
    ad_accounts: adAccounts,
    period_options: CAMPAIGN_PERIODS.map((p) => ({ key: p.key, label: p.label, is_default: p.key === "yesterday" })),
    periods,
  };
  return { file, daily, info, accounts, yesterday: yesterday ?? pktYesterday() };
}

/** The shared Meta campaign pull. Every Meta-backed card builds on it. Null (with the reason marked) when unavailable. */
export function loadMetaCore(): Promise<MetaCore | null> {
  return metaCard("campaigns", pullCore);
}
