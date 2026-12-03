// Daily campaign judgement, built from the live Meta pull. Port of finance-dashboard/tools/build_ads_daily.mjs:
// the same windows (yesterday, last 3 and 7 days, the 7 days before yesterday), the same rule order, the same
// portfolio findings. Thresholds are POLICY below, copied from finance-dashboard/data/app/ads_policy.json.
// Not ported: the WhatsApp queue, the once-a-day repeat suppression (it needs saved state), and the opening verdict text.
import type { AdsDailyFile } from "./ecom-campaigns";
import { r2, type MetaCore, type MetaDailyRow } from "./meta-campaigns";

const POLICY = {
  roas_floor: 3.0,
  roas_gate: 3.5,
  roas_scale: 5.0,
  scale_days: 2,
  scale_budget_step_pct: 20,
  scale_cpa_worse_pct: 20,
  frequency_burnout: 4.5,
  frequency_fatigue: 3.5,
  ctr_decline_days: 3,
  dead_spend_pkr: 5000,
  learning_days: 3,
  learning_spend_pkr: 10000,
  cpa_spike_x: 1.5,
  cpa_spike_days: 2,
  fade_drop_pct: 50,
  min_daily_spend_pkr: 1000,
  portfolio_window_days: 14,
  portfolio_concentration_pct: 40,
  portfolio_starved_share_pct: 20,
  portfolio_min_premature_kills: 3,
  portfolio_remarketing_patterns: ["remarket", "retarget"],
};

type Action = "pause" | "fix" | "refresh" | "scale" | "watch" | "hold" | "learning" | "ok" | "small";
const ACTION_ORDER: Record<Action, number> = { pause: 0, fix: 1, refresh: 2, scale: 3, watch: 4, hold: 5, learning: 6, ok: 7, small: 8 };
const LABEL: Record<Action, string> = {
  pause: "PAUSE",
  fix: "FIX",
  refresh: "NEW CREATIVE",
  scale: "SCALE",
  watch: "WATCH",
  hold: "HOLD",
  learning: "TOO EARLY",
  ok: "OK",
  small: "SMALL",
};

const addDays = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const pkr = (n: number) => "Rs " + Math.round(n || 0).toLocaleString("en-US");
const win = (rows: MetaDailyRow[], from: string, to: string) => rows.filter((x) => x.date >= from && x.date <= to);
const sum = (rows: MetaDailyRow[], k: "spend_pkr" | "purchases" | "revenue_pkr" | "clicks" | "impressions") =>
  rows.reduce((a, x) => a + (Number(x[k]) || 0), 0);

type Agg = { spend: number; purchases: number; revenue: number; roas: number; cpa: number | null; ctr: number; days: number };
function agg(rows: MetaDailyRow[]): Agg {
  const spend = sum(rows, "spend_pkr");
  const purchases = sum(rows, "purchases");
  const revenue = sum(rows, "revenue_pkr");
  const clicks = sum(rows, "clicks");
  const impr = sum(rows, "impressions");
  return {
    spend,
    purchases,
    revenue,
    roas: spend > 0 ? r2(revenue / spend) : 0,
    cpa: purchases > 0 ? Math.round(spend / purchases) : null,
    ctr: impr > 0 ? r2((100 * clicks) / impr) : 0,
    days: rows.length,
  };
}

export function buildAdsDaily(core: MetaCore): AdsDailyFile {
  const yesterday = core.yesterday;
  const daily = core.daily;
  const periods = core.file.periods;
  const d7from = addDays(yesterday, -6);
  const p7from = addDays(yesterday, -13);
  const p7to = addDays(yesterday, -7);
  const d3from = addDays(yesterday, -2);

  const byCamp = new Map<string, MetaDailyRow[]>();
  for (const d of daily) {
    const list = byCamp.get(d.campaign_id) ?? [];
    list.push(d);
    byCamp.set(d.campaign_id, list);
  }
  for (const list of byCamp.values()) list.sort((a, b) => (a.date < b.date ? -1 : 1));

  const rows7 = periods.last_7d?.campaigns ?? [];
  const yById = new Map((periods.yesterday?.campaigns ?? []).map((c) => [c.id, c]));
  const windowDays = new Set(daily.map((d) => d.date)).size || 14;

  const judged = rows7.map((c) => {
    const y = yById.get(c.id);
    const series = byCamp.get(c.id) ?? [];
    const Y = agg(win(series, yesterday, yesterday));
    const D3 = agg(win(series, d3from, yesterday));
    const D7 = agg(win(series, d7from, yesterday));
    const P7 = agg(win(series, p7from, p7to));
    const B7 = agg(win(series, addDays(yesterday, -7), addDays(yesterday, -1)));
    const freq7 = Number(c.frequency) || 0;
    const daysRunning = c.since ? Math.max(0, Math.round((Date.parse(yesterday) - Date.parse(c.since)) / 86400000) + 1) : null;
    const ySpend = y?.spend_pkr || Y.spend;
    const last2 = win(series, addDays(yesterday, -1), yesterday);
    const roasDays = last2.map((x) => (x.spend_pkr > 0 ? r2((x.revenue_pkr || 0) / x.spend_pkr) : 0));
    const ctrDays = win(series, addDays(yesterday, -(POLICY.ctr_decline_days - 1)), yesterday).map((x) => x.ctr_pct || 0);
    const ctrFalling = ctrDays.length >= POLICY.ctr_decline_days && ctrDays.every((v, i) => i === 0 || v < ctrDays[i - 1]);
    const cpaDays = last2.map((x) => (x.purchases > 0 ? x.spend_pkr / x.purchases : null));
    const d7cpa = D7.cpa;
    const cpaSpike =
      !!d7cpa &&
      cpaDays.length >= POLICY.cpa_spike_days &&
      cpaDays.every((v) => v !== null && v > POLICY.cpa_spike_x * d7cpa);
    const cpaWorseMax = 1 + Math.max(0, POLICY.scale_cpa_worse_pct) / 100;
    const cpaSteady = !B7.cpa || Y.cpa === null ? true : Y.cpa <= cpaWorseMax * B7.cpa;
    const active = c.effective_status === "ACTIVE";
    const seriesSpend = sum(series, "spend_pkr");

    let action: Action = "ok";
    let reason = "";
    if (!active) {
      action = "small";
      reason =
        ySpend >= POLICY.min_daily_spend_pkr
          ? `already ${(c.effective_status || "off").toLowerCase()} (spent ${pkr(ySpend)} yesterday before it stopped)`
          : "not active, no spend";
    } else if (D3.spend >= POLICY.dead_spend_pkr && D3.purchases === 0) {
      action = "pause";
      reason = `${pkr(D3.spend)} over 3 days with 0 purchases: pause, check pixel and offer before relaunch`;
    } else if (ySpend < POLICY.min_daily_spend_pkr) {
      action = "small";
      reason = `only ${pkr(ySpend)} yesterday, too small to judge`;
    } else if (daysRunning !== null && daysRunning <= POLICY.learning_days) {
      action = "learning";
      reason = `new (${daysRunning} days), still learning: no changes`;
    } else if (seriesSpend < POLICY.learning_spend_pkr) {
      action = "learning";
      reason = `only ${pkr(seriesSpend)} spent in ${windowDays} days, too little to judge yet: no changes`;
    } else if (cpaSpike) {
      action = "pause";
      reason = `cost per purchase ${pkr(Y.cpa ?? 0)} vs 7-day ${pkr(d7cpa ?? 0)} two days running: pause and investigate`;
    } else if (freq7 >= POLICY.frequency_burnout) {
      action = "refresh";
      reason = `frequency ${freq7.toFixed(1)} over 7 days, audience saturated: new creative or pause`;
    } else if (freq7 >= POLICY.frequency_fatigue && ctrFalling) {
      action = "refresh";
      reason = `frequency ${freq7.toFixed(1)} and CTR falling ${POLICY.ctr_decline_days} days (${ctrDays.map((v) => v.toFixed(2) + "%").join(" > ")}): creative fatigue`;
    } else if (
      roasDays.length >= POLICY.scale_days &&
      roasDays.every((v) => v >= POLICY.roas_scale) &&
      freq7 < 3 &&
      cpaSteady
    ) {
      action = "scale";
      const cpaNote = Y.cpa !== null && B7.cpa ? `, ${pkr(Y.cpa)} a purchase vs ${pkr(B7.cpa)} the 7 days before` : "";
      reason = `ROAS ${roasDays.map((v) => v.toFixed(2)).join(" and ")} on the last ${POLICY.scale_days} days, frequency ${freq7.toFixed(1)}${cpaNote}: raise budget ${POLICY.scale_budget_step_pct}%, not more`;
    } else if (
      D7.roas > 0 &&
      Y.spend >= POLICY.min_daily_spend_pkr &&
      roasDays.length >= 2 &&
      roasDays.every((v) => v < (1 - POLICY.fade_drop_pct / 100) * D7.roas)
    ) {
      action = "watch";
      reason = `ROAS ${roasDays.map((v) => v.toFixed(2)).join(" and ")} on the last 2 days vs 7-day ${D7.roas.toFixed(2)}: watch, one more bad day means act`;
    } else if (D7.spend >= 5 * POLICY.min_daily_spend_pkr && D7.roas < POLICY.roas_floor) {
      action = "fix";
      reason = `7-day ROAS ${D7.roas.toFixed(2)} is under the ${POLICY.roas_floor.toFixed(1)} floor on ${pkr(D7.spend)}: cut budget 30% or pause, new angle needed`;
    } else if (D7.roas < POLICY.roas_gate) {
      action = "hold";
      reason = `7-day ROAS ${D7.roas.toFixed(2)}, between floor ${POLICY.roas_floor.toFixed(1)} and gate ${POLICY.roas_gate.toFixed(1)}: hold, fix before adding budget`;
    } else {
      action = "ok";
      reason = `7-day ROAS ${D7.roas.toFixed(2)}, frequency ${freq7.toFixed(1)}: leave as is`;
    }

    return {
      id: c.id,
      name: c.name,
      account: c.account,
      account_name: c.account_name,
      status: c.effective_status,
      since: c.since,
      days_running: daysRunning,
      daily_budget_pkr: c.daily_budget_pkr,
      yesterday: { spend: r2(ySpend), purchases: Y.purchases, revenue: Y.revenue, roas: Y.roas, cpa: Y.cpa, ctr: Y.ctr },
      last_7d: { spend: r2(D7.spend), purchases: D7.purchases, revenue: D7.revenue, roas: D7.roas, cpa: D7.cpa, ctr: D7.ctr, frequency: freq7 },
      action,
      label: LABEL[action],
      reason,
    };
  });
  judged.sort((a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || b.yesterday.spend - a.yesterday.spend);

  const totals = (from: string, to: string) => {
    const a = agg(win(daily, from, to));
    return { spend: a.spend, purchases: a.purchases, roas: a.roas };
  };

  // Portfolio findings: what is missing across the account. Each one only fires on a measured condition.
  const findings: string[] = [];
  const PW = POLICY.portfolio_window_days;
  const pFrom = addDays(yesterday, -(PW - 1));
  const pStats = [...byCamp.entries()]
    .map(([id, list]) => {
      const rows = win(list, pFrom, yesterday);
      const spend = sum(rows, "spend_pkr");
      const revenue = sum(rows, "revenue_pkr");
      const last = rows[rows.length - 1] ?? list[list.length - 1];
      return { id, name: last?.name ?? "", status: last?.effective_status ?? "", spend, roas: spend > 0 ? revenue / spend : 0 };
    })
    .filter((x) => x.spend > 0);
  const pTotal = pStats.reduce((a, x) => a + x.spend, 0);
  const pActive = pStats.filter((x) => x.status === "ACTIVE").sort((a, b) => b.spend - a.spend);
  const share = (x: { spend: number }) => (pTotal > 0 ? (100 * x.spend) / pTotal : 0);
  const nmq = (s: string) => '"' + String(s || "").replace(/"/g, "'") + '"';

  if (pTotal > 0 && pActive.length) {
    const topC = pActive[0];
    const bestC = pActive.slice().sort((a, b) => b.roas - a.roas)[0];
    if (share(topC) >= POLICY.portfolio_concentration_pct && topC.roas < POLICY.roas_gate) {
      findings.push(
        `Concentration: ${nmq(topC.name)} is ${Math.round(share(topC))}% of ${PW}-day spend at ROAS ${topC.roas.toFixed(2)}, under the ${POLICY.roas_gate.toFixed(1)} gate.`,
      );
    }
    if (bestC && bestC.id !== topC.id && bestC.roas >= POLICY.roas_gate && share(bestC) < POLICY.portfolio_starved_share_pct) {
      findings.push(
        `${nmq(bestC.name)} is the best at ROAS ${bestC.roas.toFixed(2)} but holds only ${Math.round(share(bestC))}% of spend. Move budget to it before building anything new.`,
      );
    }
    const accFreq = judged.filter((j) => j.status === "ACTIVE" && j.last_7d.frequency > 0);
    if (accFreq.length) {
      const fAvg = accFreq.reduce((a, j) => a + j.last_7d.frequency, 0) / accFreq.length;
      if (fAvg < POLICY.frequency_fatigue) {
        findings.push(
          `Frequency is ${fAvg.toFixed(1)} against a ${POLICY.frequency_burnout} cap - the audiences are NOT saturated. The constraint is allocation, not audience size.`,
        );
      }
    }
    const killed = pStats.filter((x) => x.status !== "ACTIVE" && x.spend < POLICY.learning_spend_pkr);
    if (killed.length >= POLICY.portfolio_min_premature_kills) {
      findings.push(
        `${killed.length} paused campaigns were stopped under ${pkr(POLICY.learning_spend_pkr)} lifetime - below the point they can be judged. Give a test a real budget or do not run it.`,
      );
    }
    const isRm = (name: string) => POLICY.portfolio_remarketing_patterns.some((p) => new RegExp(p, "i").test(name));
    const rmAll = pStats.filter((x) => isRm(x.name));
    if (!rmAll.some((x) => x.status === "ACTIVE")) {
      const tried = rmAll.map((x) => `${pkr(x.spend)} at ROAS ${x.roas.toFixed(2)}`).join(", ");
      findings.push(
        `No remarketing campaign is live (by campaign name).${tried ? ` The ${rmAll.length} tried in this window were paused: ${tried}.` : ""}`,
      );
    }
  }

  return {
    data_date: yesterday,
    generated: new Date().toISOString(),
    totals: {
      yesterday: totals(yesterday, yesterday),
      last_7d: totals(d7from, yesterday),
      prev_7d: totals(p7from, p7to),
    },
    campaigns: judged,
    portfolio_findings: findings,
  };
}
