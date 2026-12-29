// The Cockpit's rules: profit after ads, the mode, the scoreboard's budget calls and the profit trend. Pure sums on the
// daily book (lib/marketing/channel-math.ts); every figure is worked out by lib/marketing/ad-figures.ts. No server imports.
//
// A port of finance-dashboard/tools/perf_cockpit.mjs, build_channel_scoreboard.mjs and build_poas_trend.mjs, with these
// differences, all on purpose:
//   - The profit target is 1 + buffer (profit per rupee), not break-even ROAS + buffer (sales per rupee).
//   - Profit starts from product sales before returns and takes returns off once, through the delivered share. The old one
//     started from sales after Shopify returns and then took courier returns off again.
//   - Spend is real day rows. The old one estimated Google, TikTok and Snapchat days from 7- and 30-day totals.
//   - The budget rule judges a whole channel. The old one left out campaigns still learning and Google brand search; the
//     day rows do not split those.
import { BREAK_EVEN_POAS, breakEvenRoas, deliveredPoas, deliveredRoas, profitAfterAds, targetPoas } from "@/lib/marketing/ad-figures";
import { AD_PLATFORMS, addDays, channelTotal, daysOf, rangeDays, shopTotal, type AdPlatform, type DailyBook, type DayRange } from "@/lib/marketing/channel-math";

export type EcomGoals = {
  month: string;
  salesTarget: number | null;
  spendTarget: number | null;
  merTarget: number | null;
  bufferPct: number | null;
  split: Partial<Record<AdPlatform, number>>;
  weeks: Record<string, number>;
  newCustomers: { target: number | null; status: string };
  rule: { stepPct: number; sampleFloor: number; minTestPerDay: number; fallingHoldPct: number };
};

const pos = (v: unknown): number | null => {
  const x = Number(v);
  return v != null && v !== "" && Number.isFinite(x) && x > 0 ? x : null;
};

/**
 * The e-com targets for `month` from the saved document (app_config "ecom_targets"). Its next_month block takes over from
 * its own month. Null when the document is for another month: last month's target is never used for this one.
 */
export function goalsFor(doc: Record<string, unknown> | null, month: string): EcomGoals | null {
  if (!doc) return null;
  const nm = doc.next_month as Record<string, unknown> | null | undefined;
  const useNext = !!nm && typeof nm.month === "string" && month >= nm.month;
  const d: Record<string, unknown> = useNext ? { ...doc, ...nm, weekly_spend_plan_pkr: nm.weekly_spend_plan_pkr || {}, new_customers: nm.new_customers || null } : doc;
  if (d.month !== month) return null;
  const rule = (d.budget_rule || {}) as Record<string, unknown>;
  const nc = (d.new_customers || {}) as { month_target?: unknown; status?: unknown };
  const nums = (o: unknown) => Object.fromEntries(Object.entries((o || {}) as Record<string, unknown>).map(([k, v]) => [k, Number(v)]).filter(([, v]) => Number.isFinite(v)));
  return {
    month,
    salesTarget: pos(d.sales_target_booked_pkr),
    spendTarget: pos(d.spend_target_pkr),
    merTarget: pos(d.booked_mer_target),
    // a buffer of 0 is a real choice, so it is not treated as missing
    bufferPct: d.buffer_pct_over_breakeven == null || d.buffer_pct_over_breakeven === "" || !Number.isFinite(Number(d.buffer_pct_over_breakeven)) ? null : Number(d.buffer_pct_over_breakeven),
    split: nums(d.channel_split_pct),
    weeks: nums(d.weekly_spend_plan_pkr),
    newCustomers: { target: pos(nc.month_target), status: String(nc.status || "") },
    rule: { stepPct: pos(rule.step_pct) ?? 10, sampleFloor: pos(rule.sample_floor_spend_30d_pkr) ?? 50_000, minTestPerDay: pos(rule.min_test_budget_per_day_pkr) ?? 3_000, fallingHoldPct: pos(rule.falling_roas_hold_pct) ?? 10 },
  };
}

const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const label = (k: AdPlatform) => AD_PLATFORMS.find((p) => p.key === k)!.label;

/** Channels that do not have every day of the range: their spend is not (all) in the totals. */
export const spendGaps = (book: DailyBook, r: DayRange): string[] => AD_PLATFORMS.filter((p) => !channelTotal(book.platforms[p.key], r).full).map((p) => p.label);

const totalSpend = (book: DailyBook, r: DayRange) => {
  const have = AD_PLATFORMS.map((p) => channelTotal(book.platforms[p.key], r)).filter((t) => !t.none);
  return have.length ? have.reduce((a, t) => a + t.spend, 0) : null;
};

export type ProfitInputs = { marginPct: number | null; deliveredShare: number | null };

// ---- the cockpit -----------------------------------------------------------------------------------------------------

export type CockpitMode = "PROFIT" | "GROWTH" | "STEADY" | "UNKNOWN";
export type Cockpit = {
  month: string;
  /** the 30 full days before today: profit, spend rate */
  window: DayRange;
  mode: CockpitMode;
  modeWhy: string;
  /** channels whose spend is not all in the figures, so profit reads high */
  gaps: string[];
  pace: { target: number | null; booked: number | null; pacePct: number | null; projected: number | null; neededPerDay: number | null; perDay: number | null; daysElapsed: number; daysLeft: number };
  spend: { target: number | null; last30: number | null; mer: number | null; merTarget: number | null };
  profit: {
    productSales: number | null;
    marginPct: number | null;
    deliveredShare: number | null;
    breakEvenRoas: number | null;
    deliveredRoas: number | null;
    deliveredPoas: number | null;
    targetPoas: number | null;
    afterAds: number | null;
  };
};

export function buildCockpit(book: DailyBook, today: string, goals: EcomGoals | null, input: ProfitInputs): Cockpit {
  const month = today.slice(0, 7);
  const yesterday = addDays(today, -1);
  const window = { from: addDays(today, -30), to: yesterday };
  const shop = shopTotal(book, window);
  const products = shop.full ? shop.products : null;
  const spend = totalSpend(book, window);
  const gaps = spendGaps(book, window);

  // month to yesterday: on the 1st there is no full day yet
  const daysElapsed = Number(today.slice(8)) - 1;
  const dim = daysInMonth(month);
  const mtd = daysElapsed ? shopTotal(book, { from: `${month}-01`, to: yesterday }) : null;
  const booked = mtd?.full ? mtd.revenue : null;
  const target = goals?.salesTarget ?? null;
  const pacePct = booked != null && target ? (100 * booked) / ((target * daysElapsed) / dim) : null;
  const perDay = booked != null ? booked / daysElapsed : null;
  const daysLeft = dim - daysElapsed;

  const poas = deliveredPoas(products, spend, input.deliveredShare, input.marginPct);
  const goal = targetPoas(goals?.bufferPct);
  const two = (n: number) => n.toFixed(2);
  let mode: CockpitMode = "UNKNOWN";
  let modeWhy: string;
  if (poas == null || goal == null) modeWhy = "The profit per rupee of ads, or its target, cannot be worked out yet.";
  else if (poas < goal) {
    // true whatever is missing: more spend can only push it lower
    mode = "PROFIT";
    modeWhy = `Each rupee of ads brought back Rs ${two(poas)} of profit, under the Rs ${two(goal)} target (break-even is Rs 1.00). Protect margin before chasing the sales number.`;
  } else if (gaps.length) modeWhy = `Each rupee of ads shows Rs ${two(poas)} of profit, over the Rs ${two(goal)} target, but spend is missing for ${gaps.join(", ")}. The true figure is lower, so no call is made.`;
  else if (pacePct == null) modeWhy = `Profit is over target (Rs ${two(poas)} against Rs ${two(goal)}), but there is no sales pace to judge by yet.`;
  else if (pacePct < 95) {
    mode = "GROWTH";
    modeWhy = `Profit has room (Rs ${two(poas)} against a Rs ${two(goal)} target) and sales are at ${Math.round(pacePct)}% of pace. Scale, but stay over the target.`;
  } else {
    mode = "STEADY";
    modeWhy = `Profit is over target and sales are at ${Math.round(pacePct)}% of pace. Hold budgets and refresh creative.`;
  }

  return {
    month,
    window,
    mode,
    modeWhy,
    gaps,
    pace: { target, booked, pacePct, projected: perDay != null ? perDay * dim : null, neededPerDay: booked != null && target && daysLeft ? Math.max(0, target - booked) / daysLeft : null, perDay, daysElapsed, daysLeft },
    spend: { target: goals?.spendTarget ?? null, last30: spend, mer: shop.full && spend ? shop.revenue / spend : null, merTarget: goals?.merTarget ?? null },
    profit: {
      productSales: products,
      marginPct: input.marginPct,
      deliveredShare: input.deliveredShare,
      breakEvenRoas: breakEvenRoas(input.marginPct),
      deliveredRoas: deliveredRoas(products, spend, input.deliveredShare),
      deliveredPoas: poas,
      targetPoas: goal,
      afterAds: profitAfterAds(products, spend, input.deliveredShare, input.marginPct),
    },
  };
}

// ---- the scoreboard --------------------------------------------------------------------------------------------------

export type RoasBars = { floor: number; gate: number; scale: number };
export type ScoreRow = {
  key: AdPlatform;
  label: string;
  call: "Scale" | "Hold" | "Trim" | "Cut" | "Test" | "Deploy" | "No figures";
  reason: string;
  /** platform ROAS over 30 full days × the share of its orders that couriers deliver */
  roas30: number | null;
  planPerDay: number | null;
  spendPerDay7: number | null;
  spentPct: number | null;
  spendMtd: number | null;
  nextPerDay: number | null;
  changePct: number | null;
};
export type Scoreboard = { planPerDay: number | null; spendPerDay7: number | null; gaps: string[]; bars: RoasBars; monthPlan: number | null; spendMtd: number | null; rows: ScoreRow[] };

/** The plan for one day: the weekly plan's rate when a week covers it, else the month's target spread evenly. */
export function planForDay(goals: EcomGoals, day: string): number | null {
  const starts = Object.keys(goals.weeks).filter((s) => s.slice(0, 7) === goals.month).sort();
  const i = starts.findLastIndex((s) => s <= day);
  if (i >= 0) {
    const end = i + 1 < starts.length ? addDays(starts[i + 1], -1) : `${goals.month}-${daysInMonth(goals.month)}`;
    if (day <= end) return goals.weeks[starts[i]] / rangeDays({ from: starts[i], to: end });
  }
  return goals.spendTarget ? goals.spendTarget / daysInMonth(goals.month) : null;
}

export function buildScoreboard(book: DailyBook, today: string, goals: EcomGoals | null, mode: CockpitMode, returns: { blendedPct: number | null; byChannel: Partial<Record<AdPlatform, number>> }, bars: RoasBars): Scoreboard {
  const y = addDays(today, -1);
  const last30 = { from: addDays(today, -30), to: y };
  const last7 = { from: addDays(today, -7), to: y };
  const week2 = { from: addDays(today, -14), to: addDays(today, -8) };
  const month = { from: `${today.slice(0, 7)}-01`, to: y };
  const firstDay = today.slice(8) === "01";
  // both sides are delivered ROAS: the channel's own delivered share, against the platform bars × the usual delivered share
  const usual = returns.blendedPct == null ? null : 1 - returns.blendedPct / 100;
  const k = usual ?? 1;
  const cut: RoasBars = { floor: bars.floor * k, gate: bars.gate * k, scale: bars.scale * k };
  const planDay = goals ? planForDay(goals, today) : null;
  const rule = goals?.rule ?? { stepPct: 10, sampleFloor: 50_000, minTestPerDay: 3_000, fallingHoldPct: 10 };
  const x = (n: number) => `${n.toFixed(2)}×`;

  const rows = AD_PLATFORMS.map((p): ScoreRow => {
    const days = book.platforms[p.key];
    const m = channelTotal(days, last30);
    const w = channelTotal(days, last7);
    const before = channelTotal(days, week2);
    const mtd = firstDay ? null : channelTotal(days, month);
    const share = goals?.split[p.key];
    const plan = planDay != null && share != null ? (planDay * share) / 100 : null;
    const perDay7 = w.full ? w.spend / 7 : null;
    const ownReturns = returns.byChannel[p.key];
    const roas = m.full && m.roas != null ? m.roas * (usual == null ? 1 : ownReturns != null ? 1 - ownReturns / 100 : usual) : null;
    const base = { key: p.key, label: p.label, roas30: roas, planPerDay: plan, spendPerDay7: perDay7, spentPct: perDay7 != null && plan ? (100 * perDay7) / plan : null, spendMtd: mtd?.full ? mtd.spend : null };
    const out = (call: ScoreRow["call"], reason: string, changePct: number | null = null, nextPerDay: number | null = null): ScoreRow => ({ ...base, call, reason, changePct, nextPerDay });
    const step = (pct: number) => (plan == null ? null : plan * (1 + pct / 100));

    if (m.none) return out("No figures", "Not connected, or its days could not be read. It is not counted as zero.");
    if (!m.full) return out("No figures", `Only ${m.known} of the last 30 days are known, too few to judge.`);
    if (m.spend < rule.sampleFloor) return out("Test", `Rs ${Math.round(m.spend).toLocaleString("en-PK")} in 30 days is under the Rs ${rule.sampleFloor.toLocaleString("en-PK")} needed to judge it. Hold a small daily test budget, then convert or cut.`, null, rule.minTestPerDay);
    if (roas == null) return out("Hold", "No ROAS could be worked out.", 0, plan);
    if (roas < cut.floor) return out("Cut", `${x(roas)} is under the ${x(cut.floor)} floor: cut to the test budget.`, plan ? (100 * (rule.minTestPerDay - plan)) / plan : null, rule.minTestPerDay);
    if (roas < cut.gate) return out("Trim", `${x(roas)} is under the ${x(cut.gate)} gate.`, -rule.stepPct, step(-rule.stepPct));
    if (mode !== "PROFIT" && base.spentPct != null && base.spentPct < 85) return out("Deploy", `Spending ${Math.round(base.spentPct)}% of its plan at ${x(roas)}: reach the plan before any step up.`, 0, plan);
    if (roas < cut.scale) return out("Hold", `${x(roas)} is between the ${x(cut.gate)} gate and the ${x(cut.scale)} scale bar.`, 0, plan);
    if (mode === "PROFIT") return out("Hold", `${x(roas)} clears the scale bar, but total profit per rupee is under target: no steps up.`, 0, plan);
    if (mode === "UNKNOWN") return out("Hold", `${x(roas)} clears the scale bar, but total profit cannot be judged yet: no steps up.`, 0, plan);
    const change = w.full && before.full && w.roas != null && before.roas ? (100 * (w.roas - before.roas)) / before.roas : null;
    if (change != null && change <= -rule.fallingHoldPct) return out("Hold", `${x(roas)} clears the scale bar, but the last 7 days are ${Math.abs(Math.round(change))}% below the 7 before. Wait until it stops falling.`, 0, plan);
    return out("Scale", `${x(roas)} is over the ${x(cut.scale)} scale bar.`, rule.stepPct, step(rule.stepPct));
  });
  const known7 = rows.filter((r) => r.spendPerDay7 != null);
  const knownMtd = rows.filter((r) => r.spendMtd != null);
  return {
    planPerDay: planDay,
    spendPerDay7: known7.length ? known7.reduce((a, r) => a + r.spendPerDay7!, 0) : null,
    gaps: rows.filter((r) => r.spendPerDay7 == null).map((r) => r.label),
    bars: cut,
    monthPlan: goals?.spendTarget ?? null,
    spendMtd: knownMtd.length ? knownMtd.reduce((a, r) => a + r.spendMtd!, 0) : null,
    rows,
  };
}

// ---- the trend -------------------------------------------------------------------------------------------------------

export type TrendPoint = { date: string; spend: number; products: number | null; delivered_poas: number | null; delivered_poas_7d: number | null };
export type Trend = { series: TrendPoint[]; target: number | null; breakEven: number; latest7: number | null; prior7: number | null; decaying: boolean; belowTarget: boolean; channels: string[]; left_out: string[] };

/**
 * Profit per rupee of ads, the last 14 full days. A channel with every day of the 20 known counts; one with holes is left
 * out of every day and named, so the line cannot jump because a channel came or went.
 */
export function buildTrend(book: DailyBook, today: string, bufferPct: number | null | undefined, input: ProfitInputs): Trend {
  const all = { from: addDays(today, -20), to: addDays(today, -1) };
  const used = AD_PLATFORMS.filter((p) => channelTotal(book.platforms[p.key], all).full).map((p) => p.key);
  const day = (d: string) => ({ spend: used.length ? used.reduce((a, k) => a + book.platforms[k][d].spend, 0) : null, products: book.shop[d]?.products ?? null });
  const poas = (days: string[]) => {
    const v = days.map(day);
    if (v.some((r) => r.spend == null || r.products == null)) return null;
    return deliveredPoas(v.reduce((a, r) => a + r.products!, 0), v.reduce((a, r) => a + r.spend!, 0), input.deliveredShare, input.marginPct);
  };
  const days = daysOf(all);
  const series = days.slice(6).map((d, i): TrendPoint => ({ date: d, spend: day(d).spend ?? 0, products: day(d).products, delivered_poas: poas([d]), delivered_poas_7d: poas(days.slice(i, i + 7)) }));
  const latest7 = series[13].delivered_poas_7d;
  const prior7 = series[6].delivered_poas_7d;
  const target = targetPoas(bufferPct);
  return {
    series: used.length ? series : [],
    target,
    breakEven: BREAK_EVEN_POAS,
    latest7,
    prior7,
    decaying: latest7 != null && prior7 != null && latest7 < 0.85 * prior7,
    belowTarget: latest7 != null && target != null && latest7 < target,
    channels: used.map(label),
    left_out: AD_PLATFORMS.filter((p) => !used.includes(p.key)).map((p) => p.label),
  };
}
