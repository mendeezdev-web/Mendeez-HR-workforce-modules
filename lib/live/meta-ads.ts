// Live Meta ad-level creatives, ad-set tree, budget pacing and change log. Read-only GETs only.
// Ports finance-dashboard/tools/build_ad_creatives.mjs (creatives board, same tags and thresholds) and
// tools/build_perf_report.mjs with tools/refresh_ads_deep.mjs (tree, pacing, change log).
// Not ported: the landing-page funnel and the curated MENDEEZ directives (no source for them in this app yet).
import { graphRows, metaAccounts, purchases, scrubMeta } from "@/lib/api/meta";
import type { AdCreativesFile, PerfReport } from "./ecom-campaigns";
import { loadMetaCore, metaCard, num, pktStamp, r2, type MetaCore } from "./meta-campaigns";

type Row = Record<string, unknown>;

const AD_FIELDS =
  "ad_id,ad_name,campaign_id,campaign_name,adset_id,date_start,spend,impressions,reach,frequency,clicks,inline_link_clicks,actions,action_values";

// Creative tags. Order matters: the first rule that matches wins. Copied from build_ad_creatives.mjs.
function creativeTag(r: { spend: number; roas: number; freq: number }) {
  if (r.spend >= 4000 && r.roas < 3) return "CUT";
  if (r.freq >= 2.5) return "FATIGUE";
  if (r.spend >= 2000 && r.roas >= 5) return "SCALE";
  if (r.roas >= 3.5) return "HOLD";
  if (r.roas >= 3) return "WATCH";
  return "LOW";
}

/** Ad-level rows for the last 14 days across the Mendeez accounts, read in full. A failing non-primary account is named in the note. */
async function adRows(): Promise<{ rows: Row[]; skipped: string[] }> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const accounts = await metaAccounts();
  const rows: Row[] = [];
  const skipped: string[] = [];
  let good = 0;
  for (const ac of accounts) {
    try {
      rows.push(
        ...(await graphRows(`/act_${ac.id}/insights`, {
          level: "ad",
          date_preset: "last_14d",
          time_increment: "1",
          fields: AD_FIELDS,
        })),
      );
      good++;
    } catch (e) {
      if (ac.id === primary) throw e;
      skipped.push(`act_${ac.id} (${scrubMeta(e instanceof Error ? e.message : "error")})`);
    }
  }
  if (!good) throw new Error("no Meta ad account could be read");
  return { rows, skipped };
}

async function pullCreatives(): Promise<AdCreativesFile> {
  const { rows, skipped } = await adRows();
  type Acc = { name: string; campaign: string; spend: number; rev: number; imp: number; clicks: number; purch: number; freqSum: number; days: number };
  const byAd = new Map<string, Acc>();
  for (const r of rows) {
    const id = String(r.ad_id || "");
    if (!id) continue;
    const a = byAd.get(id) ?? { name: String(r.ad_name || id), campaign: String(r.campaign_name || ""), spend: 0, rev: 0, imp: 0, clicks: 0, purch: 0, freqSum: 0, days: 0 };
    a.spend += num(r.spend);
    a.rev += purchases(r.action_values);
    a.imp += num(r.impressions);
    a.clicks += num(r.inline_link_clicks);
    a.purch += purchases(r.actions);
    a.freqSum += num(r.frequency);
    a.days++;
    byAd.set(id, a);
  }
  const top = [...byAd.values()]
    .map((a) => {
      const roas = a.spend ? a.rev / a.spend : 0;
      const ctr = a.imp ? (100 * a.clicks) / a.imp : 0;
      const cpa = a.purch ? a.spend / a.purch : null;
      const freq = a.days ? a.freqSum / a.days : 0;
      const row = {
        name: a.name,
        campaign: a.campaign,
        spend: Math.round(a.spend),
        revenue: Math.round(a.rev),
        roas: r2(roas),
        purchases: Math.round(a.purch),
        cpa: cpa !== null ? Math.round(cpa) : null,
        ctr: r2(ctr),
        freq: r2(freq),
      };
      return { ...row, tag: creativeTag(row) };
    })
    .filter((r) => r.spend >= 1500)
    .sort((x, y) => y.spend - x.spend);

  const dates = [...new Set(rows.map((r) => String(r.date_start || "")).filter(Boolean))].sort();
  return {
    refreshed_at: pktStamp(),
    window: dates.length ? `${dates[0]} .. ${dates[dates.length - 1]} (~${dates.length}d)` : "no ad-level rows in the last 14 days",
    source:
      "Live ad-level Meta insights for the last 14 days, read per day across the Mendeez ad accounts. ROAS = Meta-attributed revenue / spend (platform attribution, over-counts; use as a triage prompt). Frequency = average of the daily frequency.",
    note: "Tags, first match wins: CUT (spend at least Rs4k and ROAS under 3), FATIGUE (average daily frequency at least 2.5), SCALE (spend at least Rs2k and ROAS at least 5), HOLD (ROAS at least 3.5), WATCH (ROAS at least 3), LOW (thin). Spend only, no cost or margin." +
      (skipped.length ? ` Not read: ${skipped.join("; ")}.` : ""),
    count: top.length,
    top: top.slice(0, 24),
  };
}

export function loadMetaCreatives(): Promise<AdCreativesFile | null> {
  return metaCard("creatives", pullCreatives);
}

type AdSetInfo = {
  name: string;
  campaign_id: string;
  status: string;
  optimization: string;
  learning: string | null;
  start: string | null;
  end: string | null;
  budget: number | null;
};

const minorToPkr = (v: unknown) => (v === undefined || v === null || v === "" ? null : Math.round(num(v) / 100));
const dateOnly = (v: unknown) => (v ? String(v).slice(0, 10) : null);

/** Old and new values from an activity's extra_data, read the way refresh_ads_deep.mjs reads them. */
function unwrap(v: unknown, key: "old_value" | "new_value"): unknown {
  if (v && typeof v === "object" && key in v) return (v as Record<string, unknown>)[key];
  return v;
}

function metrics(rows: { spend: number; purchases: number; revenue: number }[]) {
  const spend = rows.reduce((s, r) => s + r.spend, 0);
  const purchases = rows.reduce((s, r) => s + r.purchases, 0);
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  return { spend: Math.round(spend), purchases: Math.round(purchases), revenue: Math.round(revenue), roas: spend > 0 ? r2(revenue / spend) : 0 };
}

async function pullPerf(core: MetaCore): Promise<PerfReport> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const adsetInfo = new Map<string, AdSetInfo>();
  const adsetRows: Row[] = [];
  const activities: PerfReport["change_log"] = [];
  const skipped: string[] = [];
  let activityNote = "";
  const sinceTs = Math.floor((Date.parse(core.yesterday + "T00:00:00+05:00") - 86400000) / 1000);

  for (const ac of core.accounts) {
    const isPrimary = ac.id === primary;
    try {
      const sets = await graphRows(`/act_${ac.id}/adsets`, {
        fields: "id,name,campaign_id,effective_status,daily_budget,optimization_goal,learning_stage_info,start_time,end_time,created_time",
      });
      const daily = await graphRows(`/act_${ac.id}/insights`, {
        level: "adset",
        date_preset: "last_14d",
        time_increment: "1",
        fields: "adset_id,adset_name,campaign_id,date_start,spend,impressions,reach,inline_link_clicks,actions,action_values",
      });
      for (const s of sets) {
        const learning = s.learning_stage_info as { status?: unknown } | undefined;
        adsetInfo.set(String(s.id), {
          name: String(s.name || ""),
          campaign_id: String(s.campaign_id || ""),
          status: String(s.effective_status || ""),
          optimization: String(s.optimization_goal || ""),
          learning: learning?.status ? String(learning.status) : null,
          start: dateOnly(s.start_time || s.created_time),
          end: dateOnly(s.end_time),
          budget: minorToPkr(s.daily_budget),
        });
      }
      adsetRows.push(...daily);
    } catch (e) {
      if (isPrimary) throw e;
      skipped.push(`act_${ac.id} ad sets (${scrubMeta(e instanceof Error ? e.message : "error")})`);
    }
    try {
      const acts = await graphRows(`/act_${ac.id}/activities`, {
        fields: "event_type,event_time,object_id,object_name,object_type,extra_data,actor_name,translated_event_type",
        since: String(sinceTs),
      }, 5);
      for (const e of acts) {
        let oldV: unknown = null;
        let newV: unknown = null;
        try {
          const d = JSON.parse(String(e.extra_data || "{}")) as Record<string, unknown>;
          oldV = unwrap(d.old_value, "old_value");
          newV = unwrap(d.new_value, "new_value");
        } catch {
          // free text, no old or new value
        }
        activities.push({
          at: String(e.event_time || ""),
          actor: String(e.actor_name || ""),
          type: String(e.event_type || ""),
          label: String(e.translated_event_type || e.event_type || ""),
          object_name: String(e.object_name || ""),
          old: typeof oldV === "object" ? null : oldV,
          new: typeof newV === "object" ? null : newV,
        });
      }
    } catch (e) {
      if (isPrimary) throw e;
      activityNote = " Change log is incomplete: one ad account's activity log could not be read.";
    }
  }

  const dates = [...new Set([...core.daily.map((d) => d.date)])].sort();
  const latest = dates[dates.length - 1] ?? null;
  const last7from = dates.length ? dates[Math.max(0, dates.length - 7)] : null;
  const inLast7 = (d: string) => !!last7from && d >= last7from;

  const campRows = core.daily.filter((d) => inLast7(d.date));
  const campBy = new Map<string, typeof campRows>();
  for (const r of campRows) {
    const list = campBy.get(r.campaign_id) ?? [];
    list.push(r);
    campBy.set(r.campaign_id, list);
  }

  const setRows = adsetRows.filter((r) => inLast7(String(r.date_start || "")));
  const setsByCamp = new Map<string, Map<string, Row[]>>();
  for (const r of setRows) {
    const cid = String(r.campaign_id || "");
    const bySet = setsByCamp.get(cid) ?? new Map<string, Row[]>();
    const aid = String(r.adset_id || "");
    bySet.set(aid, [...(bySet.get(aid) ?? []), r]);
    setsByCamp.set(cid, bySet);
  }

  const tree = [...campBy.entries()]
    .map(([cid, rows]) => {
      const info = core.info.get(cid);
      const sets = [...(setsByCamp.get(cid) ?? new Map<string, Row[]>()).entries()]
        .map(([aid, rs]) => {
          const meta = adsetInfo.get(aid);
          return {
            id: aid,
            name: meta?.name || String(rs[0].adset_name || aid),
            status: meta?.status || "",
            optimization: meta?.optimization || "",
            learning: meta?.learning ?? null,
            start: meta?.start ?? null,
            end: meta?.end ?? null,
            budget: meta?.budget ?? null,
            metrics: metrics(rs.map((r) => ({ spend: num(r.spend), purchases: purchases(r.actions), revenue: purchases(r.action_values) }))),
          };
        })
        .filter((a) => a.metrics.spend > 0)
        .sort((a, b) => b.metrics.spend - a.metrics.spend);
      return {
        campaign: {
          id: cid,
          name: info?.name || rows[0].name,
          status: info?.status || rows[0].effective_status,
          objective: info?.objective || "",
          since: info?.since ?? null,
          budget: info?.daily_budget_pkr ?? null,
          metrics: metrics(rows.map((r) => ({ spend: r.spend_pkr, purchases: r.purchases, revenue: r.revenue_pkr }))),
        },
        adsets: sets,
      };
    })
    .filter((t) => t.campaign.metrics.spend > 0)
    .sort((a, b) => b.campaign.metrics.spend - a.campaign.metrics.spend);

  const spendYesterday = new Map<string, number>();
  for (const r of core.daily) {
    if (r.date === latest) spendYesterday.set(r.campaign_id, (spendYesterday.get(r.campaign_id) ?? 0) + r.spend_pkr);
  }
  const setBudgetByCamp = new Map<string, number>();
  for (const s of adsetInfo.values()) {
    setBudgetByCamp.set(s.campaign_id, (setBudgetByCamp.get(s.campaign_id) ?? 0) + (s.budget ?? 0));
  }
  const budget_pacing = [...core.info.entries()]
    .map(([id, info]) => {
      const bud = info.daily_budget_pkr || setBudgetByCamp.get(id) || 0;
      const sp = spendYesterday.get(id) ?? 0;
      return {
        id,
        name: info.name,
        status: info.status,
        daily_budget: Math.round(bud),
        spend_yesterday: Math.round(sp),
        util_pct: bud ? r2((sp / bud) * 100) : null,
      };
    })
    .filter((x) => x.daily_budget || x.spend_yesterday)
    .sort((a, b) => b.spend_yesterday - a.spend_yesterday);

  const change_log = activities.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 40);
  const skippedNote = skipped.length ? ` Not read: ${skipped.join("; ")}.` : "";

  return {
    generated: pktStamp(),
    available: true,
    latest_day: latest ?? "",
    window: last7from && latest ? `${last7from} .. ${latest}` : "",
    note:
      "Campaign, ad set and budget figures from the live Meta read (last 7 days for the tree; yesterday for pacing). Ad performance only: no COGS or margin. Meta can run about a day behind on the latest day." +
      skippedNote +
      activityNote,
    tree,
    budget_pacing,
    change_log,
    directives: null,
  };
}

export function loadMetaPerfReport(): Promise<PerfReport | null> {
  return metaCard("perf", async () => {
    const core = await loadMetaCore();
    if (!core) throw new Error("the campaign pull failed (see the campaign card)");
    return pullPerf(core);
  });
}
