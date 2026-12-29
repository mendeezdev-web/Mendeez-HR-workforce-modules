// The Cockpit's figures: gathers the day rows, the margin, the courier returns and the month's targets, and hands them to
// lib/marketing/cockpit-rules.ts. What each figure means is written in lib/marketing/ad-figures.ts.
// Margin and profit are only for people with the "performance" screen; the view asks before showing them.
import { COCKPIT_FALLBACK_KEYS, ECOM_TARGETS_KEY, POLICY } from "@/lib/constants";
import type { CategoryTargets, PerfTargets } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
import { getChannelDaily, pktDate, type ChannelState } from "@/lib/live/channel-daily";
import { getContributionMargin } from "@/lib/live/contribution-margin";
import { loadReturns } from "@/lib/live/ecom-returns";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { AD_PLATFORMS, addDays, type AdPlatform } from "@/lib/marketing/channel-math";
import { buildCockpit, buildScoreboard, buildTrend, goalsFor, type Cockpit, type Scoreboard, type Trend } from "@/lib/marketing/cockpit-rules";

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

export type CockpitData = {
  cockpit: Cockpit;
  scoreboard: Scoreboard;
  trend: Trend;
  states: ChannelState[];
  /** plain sentences: which inputs are missing and what is blank because of it */
  missing: string[];
  marginWindow: string | null;
  /** online units in the margin with no cost in GTech; null when not counted */
  noCostUnits: number | null;
  returnsWindow: string | null;
  targets: PerfTargets | null;
  categories: CategoryTargets | null;
};

export async function loadCockpit(): Promise<CockpitData> {
  const today = pktDate();
  const month = today.slice(0, 7);
  const [daily, margin, returns, targetsDoc, targets, categories] = await Promise.all([
    // the longest window anything here needs: 30 full days covers the month to date too, except on a 31st
    getChannelDaily({ from: addDays(today, -31), to: addDays(today, -1) }),
    getContributionMargin(),
    loadReturns(),
    readAppConfig<Record<string, unknown>>(ECOM_TARGETS_KEY),
    readConfigDoc<PerfTargets>("perf_targets", "Performance targets", COCKPIT_FALLBACK_KEYS.targets),
    readConfigDoc<CategoryTargets>("category_targets", "Category targets", COCKPIT_FALLBACK_KEYS.categories),
  ]);
  const goals = goalsFor(targetsDoc, month);
  const input = { marginPct: margin?.ecom_margin_pct ?? null, deliveredShare: returns.metrics?.delivered_factor ?? null };
  const cockpit = buildCockpit(daily.book, today, goals, input);
  const byChannel: Partial<Record<AdPlatform, number>> = {};
  if (returns.byChannel?.available) {
    for (const c of returns.byChannel.by_channel) {
      const p = AD_PLATFORMS.find((x) => x.key === c.channel);
      if (p && !c.low_n && c.rto_pct != null) byChannel[p.key] = c.rto_pct;
    }
  }
  const bars = { floor: POLICY.roas_floor, gate: POLICY.roas_gate, scale: POLICY.roas_scale };
  const missing: string[] = [];
  if (!targetsDoc) missing.push("The e-com targets could not be read, so targets, plans and the call are blank.");
  else if (!goals) missing.push(`The saved e-com targets are for another month, not ${month}. Targets, plans and the call stay blank until this month's are saved on the E-com targets page.`);
  if (input.marginPct == null) missing.push("The online margin could not be read from GTech, so profit and break-even are blank.");
  if (input.deliveredShare == null) missing.push("The courier return rate could not be read, so delivered figures are blank.");
  return {
    cockpit,
    scoreboard: buildScoreboard(daily.book, today, goals, cockpit.mode, { blendedPct: returns.metrics?.rto_pct ?? null, byChannel }, bars),
    trend: buildTrend(daily.book, today, goals?.bufferPct, input),
    states: daily.states,
    missing,
    marginWindow: margin ? `${margin.period_start} to ${margin.period_end}` : null,
    noCostUnits: margin?.by_channel.find((r) => r.channel === "ecom")?.units_no_cost ?? null,
    returnsWindow: returns.metrics?.settled_window?.replace("..", " to ") ?? null,
    targets,
    categories,
  };
}
