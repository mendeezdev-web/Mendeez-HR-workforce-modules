// The company total (typed by the finance head, one number a month), its split over the shops and Online, and the rows
// of the CEO's targets page. Pure. Nothing here writes a target: a split is only shown beside the suggestion, and the
// suggestion is never changed by it.
import { BOARD_MIN, BOARD_MONTHS, BOARD_SPLIT, CONFIG, MONTH_KEY, ONLINE_LINE } from "@/lib/constants";
import type { BoardPlan, BoardSplit, MonthTargets, ProjectionLogSnapshot, SplitLine, SuggestionDoc, SuggestionMonth, TargetProgress, TargetReview, TargetReviewRow, TargetsDoc } from "@/lib/types";
import { monthUsable } from "@/lib/cron/promote-month";
import { addMonths, fmtM, monthLabel } from "@/lib/projection/engine";

/** The months a total can be typed for: this month and the ones after it. */
export const boardMonths = (now: string) => Array.from({ length: BOARD_MONTHS }, (_, i) => addMonths(now, i));

/**
 * Puts the typed totals into the plan. A blank takes a total out. A month that is not on the form, and every finished
 * month, stays as it is. Returns the first error instead: "amount:<month>", or "same" when nothing changed.
 */
export function applyBoardTotals(plan: BoardPlan | null, typed: Record<string, string>, by: string, now: { month: string; stamp: string }): BoardPlan | string {
  const months = { ...(plan?.months ?? {}) };
  let changed = false;
  for (const month of boardMonths(now.month)) {
    if (!(month in typed)) continue;
    const text = typed[month].replace(/[,\s]/g, "");
    if (!text) {
      if (months[month]) changed = true;
      delete months[month];
      continue;
    }
    const total = /^\d{1,12}$/.test(text) ? Number(text) : 0;
    if (total < BOARD_MIN) return `amount:${month}`;
    if (months[month]?.total === total) continue;
    months[month] = { total, by, at: now.stamp };
    changed = true;
  }
  return changed ? { months, updated: now.stamp } : "same";
}

/**
 * Splits a company total. Each line's weight is part suggestion, part best months; a shop short of stock is then marked
 * down, after counting what the other shops hold above their own need. A line whose stock is not known gets the average
 * mark, so it neither gains nor loses by it. The shares are whole rupees and add up to the total exactly.
 *
 * A shop with no sales figures gets no share and is named. Without Online's figures there is no split at all: the shops
 * would be handed Online's part.
 */
export function splitBoard(total: number, lines: SplitLine[]): BoardSplit | null {
  const usable = lines.filter((l) => (l.past ?? 0) > 0 && (l.best ?? 0) > 0) as (SplitLine & { past: number; best: number })[];
  if (!usable.some((l) => l.code === ONLINE_LINE) || usable.length < 2) return null;

  const stocked = usable.flatMap((l) => (l.units != null && l.need ? [{ code: l.code, units: Math.max(0, l.units), want: l.need * CONFIG.stock_flag_months }] : []));
  const short = stocked.reduce((a, s) => a + Math.max(0, s.want - s.units), 0);
  const spare = stocked.reduce((a, s) => a + Math.max(0, s.units - s.want), 0);
  const filled = short > 0 ? Math.min(1, spare / short) : 1;
  const mark = new Map(stocked.map((s) => [s.code, Math.max(BOARD_SPLIT.stock_floor, Math.min(1, (s.units + filled * Math.max(0, s.want - s.units)) / s.want))]));
  const average = mark.size ? [...mark.values()].reduce((a, v) => a + v, 0) / mark.size : 1;

  const pastSum = usable.reduce((a, l) => a + l.past, 0);
  const bestSum = usable.reduce((a, l) => a + l.best, 0);
  const weights = usable.map((l) => (BOARD_SPLIT.past * (l.past / pastSum) + BOARD_SPLIT.potential * (l.best / bestSum)) * (mark.get(l.code) ?? average));
  const weightSum = weights.reduce((a, w) => a + w, 0);
  const exact = weights.map((w) => (total * w) / weightSum);
  const shares = exact.map(Math.floor);
  // the rupees lost to rounding go to the lines that lost the most
  const order = exact.map((v, i) => [v - shares[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const rest = total - shares.reduce((a, v) => a + v, 0);
  for (let i = 0; i < Math.abs(rest); i++) shares[order[i % order.length][1]] += Math.sign(rest);

  return {
    shares: Object.fromEntries(usable.map((l, i) => [l.code, shares[i]])),
    leftOut: lines.filter((l) => !usable.some((u) => u.code === l.code)).map((l) => l.code),
    noStock: usable.filter((l) => !mark.has(l.code)).map((l) => l.code),
    shortOfStock: [...mark].filter(([, m]) => m < 0.995).map(([code]) => code),
  };
}

/** The average of the best full months of the last twelve: what the line has shown it can sell. Null without one. */
export function bestMonths(history: Record<string, number>, lastComplete: string): number | null {
  const from = addMonths(lastComplete, -11);
  const best = Object.entries(history).filter(([m, v]) => m >= from && m <= lastComplete && v > 0).map(([, v]) => v).sort((a, b) => b - a).slice(0, BOARD_SPLIT.best_months);
  return best.length ? Math.round(best.reduce((a, v) => a + v, 0) / best.length) : null;
}

const targetOf = (row: MonthTargets | undefined, code: string) => Number(code === ONLINE_LINE ? row?.ecom?.target : row?.retail?.stores?.find((s) => s.code === code)?.target) || null;
const signed = (pct: number) => `${pct > 0 ? "+" : ""}${Math.round(pct)}%`;

function whyOf(month: string, p: SuggestionMonth, online: boolean): string {
  const before = monthLabel(addMonths(month, -12));
  const parts = [p.smly ? `Sold ${fmtM(p.smly)} in ${before}.` : `No sales to compare in ${before}.`];
  if (p.trend_raw != null) parts.push(`Last ${online ? "3 months" : "90 days"}: ${signed((p.trend_raw - 1) * 100)} on last year.`);
  if (p.rate90_per_day) parts.push(`Recent pace ${fmtM(p.rate90_per_day * 30)} in 30 days.`);
  if (p.eid?.extra) parts.push(`Eid ${p.eid.extra > 0 ? "adds" : "takes away"} ${fmtM(Math.abs(p.eid.extra))}.`);
  return parts.join(" ");
}

function flagsOf(p: SuggestionMonth, online: boolean, short: number): string[] {
  const flags: string[] = [];
  const weights = online ? CONFIG.ecom.weights : CONFIG.weights;
  const [floor, cap] = online ? CONFIG.ecom.trend_cap : CONFIG.trend_cap;
  if (p.A == null) flags.push("No last year to compare");
  if (p.A != null && p.B != null) {
    const apart = (Math.abs(p.A - p.B) / Math.max(1, weights.A * p.A + weights.B * p.B)) * 100;
    if (apart > CONFIG.disagree_pct) flags.push(`Last year and recent pace are ${Math.round(apart)}% apart`);
  }
  if (p.smly && Math.abs(p.rec / p.smly - 1) * 100 > CONFIG.smly_guard_pct) flags.push(`${signed((p.rec / p.smly - 1) * 100)} on last year`);
  if (p.trend_raw != null && p.trend_raw < floor) flags.push(`Fall limited to ${Math.round((1 - floor) * 100)}%`);
  if (p.trend_raw != null && p.trend_raw > cap) flags.push(`Rise limited to ${Math.round((cap - 1) * 100)}%`);
  if (short > 0) flags.push(`Needs ${short.toLocaleString("en-US")} more fast pieces`);
  return flags;
}

/** One row per shop, then Online. A figure that could not be read is null, never zero. */
export function targetReview(input: {
  month: string;
  /** the shops to list when the projection could not be computed */
  storeMap: Record<string, string>;
  projection: SuggestionDoc | null;
  /** the suggestion frozen on the 15th for this month, which wins over the live one */
  frozen: ProjectionLogSnapshot | null;
  total: number | null;
  targets: TargetsDoc | null;
  progress: Pick<TargetProgress, "days_elapsed" | "stores" | "ecom"> | null;
}): TargetReview {
  const { month, projection, frozen, targets, progress } = input;
  const online = projection?.ecom;
  const shops = projection?.stores ?? Object.entries(input.storeMap).filter(([code]) => !CONFIG.closed_locations.includes(code)).map(([code, name]) => ({ code, name, history: {}, months: {} }));
  const lines = [
    ...shops.map((s) => {
      const live = (s.months as Record<string, SuggestionMonth | undefined>)[month];
      return { code: s.code, name: s.name, history: s.history, live, shown: frozen ? frozen.stores[s.code] : live };
    }),
    {
      code: ONLINE_LINE,
      name: "Online",
      history: online?.history ?? {},
      live: online?.months[month] ? { ...online.months[month], trend_raw: online.trend_raw, rate90_per_day: online.rate_per_day } : undefined,
      shown: frozen?.ecom ?? online?.months[month],
    },
  ].map((l) => {
    const asp = l.live?.stock?.asp || null;
    const units = asp ? l.live!.stock!.units_fast_medium : null;
    return { ...l, units, need: asp && l.shown ? l.shown.rec / asp : null };
  });

  const split = input.total && projection
    ? splitBoard(input.total, lines.map((l) => ({ code: l.code, past: l.shown?.rec ?? null, best: bestMonths(l.history, projection.last_complete_month), units: l.units, need: l.need })))
    : null;

  const months = (targets?.months ?? {}) as Record<string, MonthTargets & { approved?: boolean }>;
  const lastMonth = Object.keys(months).filter((m) => MONTH_KEY.test(m) && m < month && monthUsable(months[m])).sort().pop() ?? "";
  const proposal = targets?.proposed?.[month];
  const started = !!progress && progress.days_elapsed > 0;

  const rows = lines.map((l): TargetReviewRow => {
    const isOnline = l.code === ONLINE_LINE;
    const share = split?.shares[l.code] ?? null;
    const gap = share != null && l.shown?.rec ? (share / l.shown.rec - 1) * 100 : null;
    const cover = l.units != null && l.need ? l.units / l.need : null;
    const short = l.units != null && l.need && cover! < CONFIG.stock_flag_months ? Math.ceil(l.need * CONFIG.stock_flag_months - l.units) : 0;
    const now = started ? (isOnline ? progress.ecom : progress.stores.find((s) => s.code === l.code)) : undefined;
    // the frozen numbers with the live facts around them
    const facts = l.live && l.shown ? { ...l.live, ...l.shown } : null;
    return {
      code: l.code,
      name: l.name,
      share,
      gap,
      rec: l.shown?.rec ?? null,
      low: l.shown?.low ?? null,
      high: l.shown?.high ?? null,
      last: targetOf(months[lastMonth], l.code),
      approved: monthUsable(months[month]) ? targetOf(months[month], l.code) : null,
      proposed: (isOnline ? proposal?.ecom?.target : proposal?.stores[l.code]?.target) ?? null,
      sold: now ? now.mtd : null,
      soldPct: now && now.target > 0 ? (now.mtd / now.target) * 100 : null,
      cover,
      flags: facts ? flagsOf(facts, isOnline, short) : [],
      why: facts ? whyOf(month, facts, isOnline) : l.shown ? "The sales figures behind this could not be read." : "No suggestion: the sales figures are missing.",
    };
  });
  return { rows, split, lastMonth, frozenOn: frozen?.taken_on ?? "" };
}
