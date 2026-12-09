// The ONE projection: shop-wise retail and e-com, every month to June 2027. A pure port of the old
// finance-dashboard/tools/build_projection.mjs (Ata, 2026-09-21, the method settled by a three-model panel).
//
// Nothing here reads files or the network. The caller passes the inputs (lib/live/projection-inputs.ts gathers them
// from the live feeds and app_config) and gets back the same document the old tool wrote to data/projection.json,
// plus the frozen-recommendation log with any snapshot taken on this run.
//
// HOW THE NUMBER IS MADE (per shop, per month m; all rupees NET of returns, incl. GST = the till basis)
//   1. Daily net sales per shop (s - ret). Eid is taken OUT first: the shopping fortnight before Eid-ul-Fitr, the
//      shut Eid days, the first fortnight of Ramadan (a trough), the ten days before Eid-ul-Adha and its shut days.
//      Each carries a multiplier measured from the till; the "underlying" series replaces those days by the shop's
//      normal-day rate.
//   2. A = same month last year (underlying) x the shop's trend (last 90 days vs the same 90 days a year earlier),
//      trend capped so one hot quarter cannot double a target.
//   3. B = the shop's last-90-day underlying daily rate x days in m x seasonality(m) / seasonality(trailing window).
//   4. Recommended = 0.5 A + 0.5 B (A absent -> B). Eid is then put back into the months it falls in.
//   5. Low / High = Recommended -/+ k, k = half the shop's month-to-month volatility, 10%..20%.
//   6. Stock is a CHECK, not a cap: months of cover at the recommended pace, a flag under 1.5 months.
//
// The 15th: the first run on or after the 15th freezes next month's numbers into the log, so what was recommended can
// never be rewritten by later data. The accuracy table compares frozen numbers (and backtests before the log existed)
// with what the shops sold.

export const CONFIG = {
  horizon_end: "2027-06",
  weights: { A: 0.5, B: 0.5 },
  trend_cap: [0.8, 1.25] as [number, number],
  band_k: [0.1, 0.2] as [number, number],
  stock_flag_months: 1.5,
  closed_locations: ["00100010024"],
  // Eid dates (Pakistan, a day after Saudi Arabia). 2025 and 2026 read off the till; 2027 are estimates (+/- 1 day).
  eid: {
    fitr: { 2025: "2025-03-31", 2026: "2026-03-21", 2027: "2027-03-10" } as Record<string, string>,
    adha: { 2025: "2025-06-07", 2026: "2026-05-27", 2027: "2027-05-17" } as Record<string, string>,
    ramadan_start: { 2025: "2025-03-02", 2026: "2026-02-18", 2027: "2027-02-08" } as Record<string, string>,
    fitr_peak_days: 15,
    fitr_eid_days: 3,
    ramadan_trough_days: 15,
    adha_peak_days: 10,
    adha_eid_days: 3,
  },
  // E-com leans on last year x trend (0.7) over pace x season (0.3): its seasonality is campaign-made.
  ecom: { weights: { A: 0.7, B: 0.3 }, trend_cap: [0.6, 1.5] as [number, number], band_k: [0.1, 0.2] as [number, number], fitr_shift_share: 7 / 15 },
  disagree_pct: 25,
  smly_guard_pct: 30,
  window_days: 90,
};

export const FIRST_DAY = "2025-04-01"; // the feed starts 2025-03-30 (Eid eve); March 2025 is not a month
const EVENT_KEYS = ["fitr_peak", "fitr_eid", "ramadan_trough", "adha_peak", "adha_eid"] as const;
const SHARED = ["fitr_eid", "adha_eid"]; // shut days are the same for every shop: they take the network figure

// ---------------------------------------------------------------------------------------------
// Dates and small helpers (pure)
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};
export const daysIn = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthLabel = (ym: string) => new Date(ym + "-01T00:00:00Z").toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const round = (n: number, p = 0) => {
  const f = 10 ** p;
  return Math.round(n * f) / f;
};
export const fmtM = (n: number) => "Rs " + (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(2) + "M" : Math.round(n / 1e3) + "k");
const expectedDays = (from: string, to: string) => Math.round((new Date(to + "T00:00:00Z").getTime() - new Date(from + "T00:00:00Z").getTime()) / 864e5) + 1;

// ---------------------------------------------------------------------------------------------
// Eid windows
export type EidWindow = [key: string, from: string, to: string];

/** The Eid windows of one year, as [key, from, to]. */
export function windowsFor(y: string): EidWindow[] {
  const E = CONFIG.eid;
  const w: EidWindow[] = [];
  if (E.fitr[y]) {
    w.push(["fitr_peak", addDays(E.fitr[y], -E.fitr_peak_days), addDays(E.fitr[y], -1)]);
    w.push(["fitr_eid", E.fitr[y], addDays(E.fitr[y], E.fitr_eid_days - 1)]);
  }
  if (E.ramadan_start[y]) w.push(["ramadan_trough", E.ramadan_start[y], addDays(E.ramadan_start[y], E.ramadan_trough_days - 1)]);
  if (E.adha[y]) {
    w.push(["adha_peak", addDays(E.adha[y], -E.adha_peak_days), addDays(E.adha[y], -1)]);
    w.push(["adha_eid", E.adha[y], addDays(E.adha[y], E.adha_eid_days - 1)]);
  }
  return w;
}

const YEARS = Object.keys(CONFIG.eid.fitr);

/** Every date in an Eid window -> its window key. */
export function eidCalendar(): Record<string, string> {
  const cal: Record<string, string> = {};
  for (const y of YEARS)
    for (const [key, from, to] of windowsFor(y)) for (let d = from; d <= to; d = addDays(d, 1)) cal[d] = key;
  return cal;
}
const CAL = eidCalendar();

// ---------------------------------------------------------------------------------------------
// Series helpers (pure)
type Series = Record<string, number>;

function avgDays(series: Series, from: string, to: string, filter?: (d: string) => boolean) {
  let s = 0,
    n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (series[d] == null) continue;
    if (filter && !filter(d)) continue;
    s += series[d];
    n++;
  }
  return n ? { avg: s / n, n, sum: s } : null;
}

/** The normal-day rate around a window: the average of the non-event days in the 30 days either side (a week at least). */
function windowBase(series: Series, from: string, to: string): number | null {
  const normal = (d: string) => !CAL[d];
  const b1 = avgDays(series, addDays(from, -30), addDays(from, -1), normal);
  const b2 = avgDays(series, addDays(to, 1), addDays(to, 30), normal);
  const base = [b1, b2].filter((b): b is { avg: number; n: number; sum: number } => !!b && b.n >= 7);
  return base.length ? base.reduce((a, b) => a + b.avg, 0) / base.length : null;
}

type Multipliers = Record<(typeof EVENT_KEYS)[number], number | null>;

/** Window total over calendar days / the normal rate, clamped 0.1..4, averaged over the years seen. */
function measureMultipliers(series: Series, asOf: string): Multipliers {
  const vals: Record<string, number[]> = {};
  for (const k of EVENT_KEYS) vals[k] = [];
  for (const y of YEARS)
    for (const [key, from, to] of windowsFor(y)) {
      if (to > asOf) continue;
      const w = avgDays(series, from, to);
      const exp = expectedDays(from, to);
      const base = windowBase(series, from, to);
      if (!w || base == null || w.n < Math.min(5, exp) - 1) continue;
      vals[key].push(Math.min(4, Math.max(0.1, w.sum / exp / base)));
    }
  const out = {} as Multipliers;
  for (const k of EVENT_KEYS) out[k] = vals[k].length ? round(vals[k].reduce((a, b) => a + b, 0) / vals[k].length, 2) : null;
  return out;
}

/** Event days replaced by the window's normal-day rate, so months compare like for like. */
function underlying(series: Series, asOf: string): Series {
  const u: Series = { ...series };
  for (const y of YEARS)
    for (const [, from, to] of windowsFor(y)) {
      if (from > asOf) continue;
      const base = windowBase(series, from, to);
      if (base == null) continue;
      for (let d = from; d <= to && d <= asOf; d = addDays(d, 1)) u[d] = base;
    }
  return u;
}

function monthSums(series: Series): Series {
  const m: Series = {};
  for (const [d, v] of Object.entries(series)) m[d.slice(0, 7)] = (m[d.slice(0, 7)] || 0) + v;
  return m;
}

function sumRange(series: Series, from: string, to: string) {
  let s = 0,
    n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (series[d] != null) {
    s += series[d];
    n++;
  }
  return { sum: s, n };
}

/** Eid rupees for a month at a given underlying monthly level. */
function eidEffect(ym: string, underlyingMonth: number, mult: Record<string, number | null>) {
  const perDayBase = underlyingMonth / daysIn(ym);
  let extra = 0;
  const days: Record<string, number> = {};
  for (let d = ym + "-01"; d.slice(0, 7) === ym; d = addDays(d, 1)) {
    const k = CAL[d];
    if (!k) continue;
    days[k] = (days[k] || 0) + 1;
    extra += perDayBase * ((mult[k] ?? 1) - 1);
  }
  return { extra: round(extra), days };
}

// ---------------------------------------------------------------------------------------------
// Inputs and outputs
export type ProjectionLogSnapshot = {
  taken_on: string;
  stores: Record<string, { name: string; rec: number; low: number; high: number; A: number | null; B: number | null }>;
  network: { rec: number; low: number; high: number };
  ecom?: { rec: number; low: number; high: number };
  revised_on?: string;
  revised_by?: string;
  revised_note?: string;
  engine_original?: { network: unknown; ecom?: unknown };
};
export type ProjectionLog = { note: string; snapshots: Record<string, ProjectionLogSnapshot> };

export type Scenario = { id: string; label: string; kind: "close" | "open"; code?: string; from: string; monthly_pkr?: number };

export type ProjectionInput = {
  /** PKT date the run is for (the last day of the retail feed, which is partial today). */
  asOf: string;
  /** PKT stamp of the run, copied into the output. */
  generated: string;
  /** targets.store_map: GTech location code -> shop name. */
  storeMap: Record<string, string>;
  /** targets.months: the approved monthly targets (for the already-approved line on the proposal). */
  targetMonths: Record<string, { approved?: boolean; approved_by?: string; retail?: { total?: number }; ecom?: { target?: number } } | undefined>;
  /** Per-day retail rows: s gross sales, ret returns, u units, rtu returned units. */
  shopDay: { d: string; loc: string; s: number; ret: number; u: number; rtu: number }[];
  /** Outlet stock by shop, from the live stock feed (stage, on hand, price). Null when unavailable. */
  stock: { generated: string | null; items: Record<string, { oh: number; price: number | null; stage: string }[]> } | null;
  /** E-com booked revenue per day (GTech). */
  ecomDaily: { d: string; revenue: number }[];
  /** E-com booked revenue per month from the history before the GTech daily feed, if any. */
  ecomMonthly: { month: string; booked: number; partial?: boolean }[] | null;
  /** Month-to-date progress for the current month. Null when unavailable. */
  progress: { month: string; days_elapsed: number; ecom: { mtd: number } } | null;
  scenarios: Scenario[];
  log: ProjectionLog;
};

export type ProjectionOutput = Record<string, unknown> & {
  proposal: Record<string, unknown> | null;
  log_months: string[];
  frozen_now: boolean;
};

export type ComputeResult = { out: ProjectionOutput; log: ProjectionLog };

// ---------------------------------------------------------------------------------------------
// The run
export function compute(input: ProjectionInput, asOf: string, opts: { freeze: boolean; accuracy: boolean }): ComputeResult {
  const AS_OF = asOf;
  const STORES = Object.keys(input.storeMap).filter((c) => !CONFIG.closed_locations.includes(c));
  const NAME: Record<string, string> = { ...input.storeMap, "00100010002": "Badar (Warehouse shop)" };

  // Daily net per shop (s - ret) and units, up to AS_OF.
  const daily: Record<string, Series> = {};
  const units: Record<string, Series> = {};
  for (const r of input.shopDay) {
    if (!STORES.includes(r.loc) || r.d > AS_OF) continue;
    const dd = (daily[r.loc] ||= {});
    dd[r.d] = (dd[r.d] || 0) + (Number(r.s) || 0) - (Number(r.ret) || 0);
    const uu = (units[r.loc] ||= {});
    uu[r.d] = (uu[r.d] || 0) + (Number(r.u) || 0) - (Number(r.rtu) || 0);
  }
  const LAST_COMPLETE_MONTH = (() => {
    const m = AS_OF.slice(0, 7);
    return AS_OF >= addDays(m + "-01", daysIn(m) - 1) ? m : addMonths(m, -1);
  })();

  // Eid multipliers per shop; the shut days use the network figure.
  const networkDaily: Series = {};
  for (const c of STORES) for (const [d, v] of Object.entries(daily[c] || {})) networkDaily[d] = (networkDaily[d] || 0) + v;
  const NET_MULT = measureMultipliers(networkDaily, AS_OF);
  const MULT: Record<string, Record<string, number>> = {};
  for (const c of STORES) {
    const m = measureMultipliers(daily[c] || {}, AS_OF);
    MULT[c] = {};
    for (const k of EVENT_KEYS) MULT[c][k] = (SHARED.includes(k) ? NET_MULT[k] : m[k]) ?? NET_MULT[k] ?? 1;
  }

  const U: Record<string, Series> = {};
  for (const c of STORES) U[c] = underlying(daily[c] || {}, AS_OF);
  const UNET = underlying(networkDaily, AS_OF);
  const ACT: Record<string, Series> = {};
  for (const c of STORES) ACT[c] = monthSums(daily[c] || {});
  const ACT_NET = monthSums(networkDaily);
  const UM: Record<string, Series> = {};
  for (const c of STORES) UM[c] = monthSums(U[c]);
  const UM_NET = monthSums(UNET);

  // Seasonality: network underlying, last 12 complete months, indexed to their mean.
  const baseMonths: string[] = [];
  for (let i = 11; i >= 0; i--) baseMonths.push(addMonths(LAST_COMPLETE_MONTH, -i));
  const perDay = baseMonths.map((m) => (UM_NET[m] || 0) / daysIn(m));
  const meanPerDay = perDay.reduce((a, b) => a + b, 0) / perDay.length;
  const INDEX: Record<number, number> = {};
  baseMonths.forEach((m, i) => {
    INDEX[Number(m.slice(5))] = round(perDay[i] / meanPerDay, 3);
  });
  const idx = (ym: string) => INDEX[Number(ym.slice(5))] || 1;

  const T_END = addDays(AS_OF, -1);
  const T_START = addDays(T_END, -(CONFIG.window_days - 1));
  const LY_END = addDays(T_END, -364);
  const LY_START = addDays(T_START, -364);
  const windowIndex = (from: string, to: string) => {
    let s = 0,
      n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      s += idx(d.slice(0, 7));
      n++;
    }
    return s / n;
  };
  const TW_IDX = windowIndex(T_START, T_END);
  const MIN_ROWS = Math.round(CONFIG.window_days * 0.66);

  const bandK = (um: Series, lo: number, hi: number) => {
    const xs = baseMonths.map((m) => (um[m] || 0) / daysIn(m) / idx(m)).filter((v) => v > 0);
    const ch: number[] = [];
    for (let i = 1; i < xs.length; i++) ch.push(xs[i] / xs[i - 1] - 1);
    if (ch.length < 4) return hi;
    const mean = ch.reduce((a, b) => a + b, 0) / ch.length;
    const sd = Math.sqrt(ch.reduce((a, b) => a + (b - mean) ** 2, 0) / (ch.length - 1));
    return round(Math.min(hi, Math.max(lo, sd / 2)), 3);
  };

  const stockFor = (code: string, recRupees: number) => {
    const items = input.stock?.items?.[code];
    if (!input.stock || !items) return null;
    let fm = 0,
      all = 0,
      fmVal = 0,
      allVal = 0;
    for (const it of items) {
      const oh = Number(it.oh) || 0;
      const pr = Number(it.price) || 0;
      all += oh;
      allVal += oh * pr;
      if (["fast", "medium", "new", "restock"].includes(it.stage)) {
        fm += oh;
        fmVal += oh * pr;
      }
    }
    const s90 = sumRange(daily[code] || {}, addDays(T_END, -89), T_END).sum;
    const u90 = sumRange(units[code] || {}, addDays(T_END, -89), T_END).sum;
    const asp = u90 > 0 ? s90 / u90 : null;
    if (!asp) return { units_fast_medium: fm, units_all: all, asp: null };
    const needUnits = recRupees / asp;
    const coverFm = needUnits > 0 ? fm / needUnits : null;
    const flag = coverFm != null && coverFm < CONFIG.stock_flag_months;
    return {
      asp: round(asp),
      units_needed: Math.round(needUnits),
      units_fast_medium: fm,
      units_all: all,
      cover_fast_medium_months: coverFm == null ? null : round(coverFm, 1),
      cover_all_months: needUnits > 0 ? round(all / needUnits, 1) : null,
      sellable_from_shop_pkr: Math.round(fmVal * 0.8),
      needs_stock: flag,
      needs_units: flag ? Math.max(0, Math.round(needUnits * CONFIG.stock_flag_months - fm)) : 0,
      as_of: input.stock?.generated ?? null,
    };
  };

  // The projection for one shop and one month.
  const projectStore = (code: string, ym: string) => {
    const um = UM[code] || {};
    const mult = MULT[code];
    const ly = addMonths(ym, -12);
    const smlyU = um[ly] > 0 && ly >= FIRST_DAY.slice(0, 7) && ly <= LAST_COMPLETE_MONTH ? um[ly] : null;
    const smlyActual = ACT[code] && ACT[code][ly] > 0 ? ACT[code][ly] : null;
    const tw = sumRange(U[code] || {}, T_START, T_END);
    const lw = sumRange(U[code] || {}, LY_START, LY_END);
    const trendRaw = tw.n >= MIN_ROWS && lw.n >= MIN_ROWS && lw.sum > 0 ? tw.sum / lw.sum : null;
    const trend = trendRaw == null ? null : Math.min(CONFIG.trend_cap[1], Math.max(CONFIG.trend_cap[0], trendRaw));
    const A = smlyU != null && trend != null ? smlyU * trend : null;
    const rate = tw.n >= MIN_ROWS ? tw.sum / tw.n : null;
    const B = rate != null ? (rate * daysIn(ym) * idx(ym)) / TW_IDX : null;
    const recU = A != null && B != null ? CONFIG.weights.A * A + CONFIG.weights.B * B : (A ?? B);
    if (recU == null) return null;
    const eid = eidEffect(ym, recU, mult);
    let rec = recU + eid.extra;
    const k = bandK(um, CONFIG.band_k[0], CONFIG.band_k[1]);
    let low = rec * (1 - k);
    let high = rec * (1 + k);
    const flags: string[] = [];
    // The current month is what has already been sold plus the model's rate for the days left.
    let current: Record<string, number> | null = null;
    if (ym === AS_OF.slice(0, 7)) {
      const mtd = sumRange(daily[code] || {}, ym + "-01", T_END);
      const elapsed = Math.max(0, Math.round((new Date(T_END + "T00:00:00Z").getTime() - new Date(ym + "-01T00:00:00Z").getTime()) / 864e5) + 1);
      const remaining = Math.max(0, daysIn(ym) - elapsed);
      const perDayRate = rec / daysIn(ym);
      current = { mtd: Math.round(mtd.sum), days_elapsed: elapsed, days_remaining: remaining, model_full_month: Math.round(rec) };
      rec = mtd.sum + perDayRate * remaining;
      low = mtd.sum + perDayRate * remaining * (1 - k);
      high = mtd.sum + perDayRate * remaining * (1 + k);
      flags.push(`current month: ${fmtM(mtd.sum)} sold to ${T_END} + ${remaining} days at the model's rate`);
    }
    const stock = stockFor(code, rec);
    if (A == null) flags.push("no same-month-last-year figure: recommendation rests on the recent run-rate only");
    if (A != null && B != null && (Math.abs(A - B) / Math.max(1, recU)) * 100 > CONFIG.disagree_pct)
      flags.push(`the two methods disagree by ${round((Math.abs(A - B) / recU) * 100)}% (last year x trend vs recent pace x season) - judgement needed`);
    if (smlyActual != null && !current && (Math.abs(rec / smlyActual - 1) * 100) > CONFIG.smly_guard_pct)
      flags.push(`${rec > smlyActual ? "+" : ""}${round((rec / smlyActual - 1) * 100)}% on the same month last year - check before approving`);
    if (trendRaw != null && (trendRaw > CONFIG.trend_cap[1] || trendRaw < CONFIG.trend_cap[0]))
      flags.push(`trend ${round(trendRaw, 2)}x capped to ${trend}x`);
    if (stock && stock.needs_stock)
      flags.push(`needs stock: ${stock.needs_units?.toLocaleString("en-US")} more fast/medium units to hold ${CONFIG.stock_flag_months} months of cover`);
    const eidNote = Object.entries(eid.days)
      .map(([kk, n]) => `${n} ${kk.replace("_", " ")} days`)
      .join(", ");
    const why = [
      smlyActual != null
        ? `Same month last year sold ${fmtM(smlyActual)}${smlyU != null && Math.abs(smlyU - smlyActual) > 1 ? ` (${fmtM(smlyU)} without Eid)` : ""}`
        : "No same month last year",
      trend != null ? `the shop is running ${trend >= 1 ? "+" : ""}${round((trend - 1) * 100)}% on last year over the last 90 days` : null,
      A != null ? `-> A ${fmtM(A)}` : null,
      B != null && rate != null
        ? `Recent pace ${fmtM(rate * 30)}/30 days, ${monthLabel(ym)} is seasonally ${idx(ym) >= TW_IDX ? "stronger" : "weaker"} (${round(idx(ym) / TW_IDX, 2)}x) -> B ${fmtM(B)}`
        : null,
      eid.extra ? `Eid adds ${fmtM(eid.extra)} (${eidNote})` : null,
      stock && stock.cover_fast_medium_months != null ? `Stock: ${stock.cover_fast_medium_months} months of fast/medium cover at this pace` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      rec: Math.round(rec),
      low: Math.round(low),
      high: Math.round(high),
      k,
      A: A == null ? null : Math.round(A),
      B: B == null ? null : Math.round(B),
      underlying: Math.round(recU),
      smly: smlyActual == null ? null : Math.round(smlyActual),
      smly_underlying: smlyU == null ? null : Math.round(smlyU),
      trend,
      trend_raw: trendRaw == null ? null : round(trendRaw, 3),
      rate90_per_day: rate == null ? null : Math.round(rate),
      eid: eid.extra ? { extra: eid.extra, days: eid.days } : null,
      stock,
      flags,
      why,
      current,
    };
  };

  // E-commerce (network): booked per month from the history, then GTech daily for later months.
  const ecomSeries = (): Series => {
    const s: Series = {};
    if (input.ecomMonthly) for (const m of input.ecomMonthly) if (!m.partial) s[m.month] = m.booked;
    const byM: Record<string, { sum: number; n: number }> = {};
    for (const r of input.ecomDaily) {
      if (r.d > AS_OF) continue;
      const m = r.d.slice(0, 7);
      byM[m] = byM[m] || { sum: 0, n: 0 };
      byM[m].sum += Number(r.revenue) || 0;
      byM[m].n++;
    }
    for (const [m, v] of Object.entries(byM)) if (s[m] == null && m <= LAST_COMPLETE_MONTH && v.n >= daysIn(m) - 1) s[m] = Math.round(v.sum);
    return s;
  };

  const projectEcom = () => {
    const S = ecomSeries();
    const months = Object.keys(S).sort();
    if (months.length < 6) return null;
    const last = months.filter((m) => m <= LAST_COMPLETE_MONTH).slice(-3);
    const base12: string[] = [];
    for (let i = 11; i >= 0; i--) base12.push(addMonths(LAST_COMPLETE_MONTH, -i));
    const per = base12.map((m) => (S[m] != null ? S[m] / daysIn(m) : null));
    const have = per.filter((v): v is number => v != null);
    const mean = have.reduce((a, b) => a + b, 0) / have.length;
    const EIDX: Record<number, number> = {};
    base12.forEach((m, i) => {
      const p = per[i];
      if (p != null) EIDX[Number(m.slice(5))] = round(p / mean, 3);
    });
    const eidx = (ym: string) => {
      const mo = Number(ym.slice(5));
      let v = EIDX[mo] || 1;
      if (ym.slice(0, 4) === "2027" && (mo === 2 || mo === 3)) {
        const prem = Math.max(0, (EIDX[3] || 1) - ((EIDX[2] || 1) + (EIDX[4] || 1)) / 2) * CONFIG.ecom.fitr_shift_share;
        v = mo === 2 ? v + prem : v - prem;
      }
      return v;
    };
    const lastSum = last.reduce((a, m) => a + S[m], 0);
    const lastDays = last.reduce((a, m) => a + daysIn(m), 0);
    const lastIdx = last.reduce((a, m) => a + (EIDX[Number(m.slice(5))] || 1) * daysIn(m), 0) / lastDays;
    const rate = lastSum / lastDays;
    const lyLast = last.map((m) => addMonths(m, -12));
    const lySum = lyLast.every((m) => S[m] != null) ? lyLast.reduce((a, m) => a + S[m], 0) : null;
    const trendRaw = lySum ? lastSum / lySum : null;
    const trend = trendRaw == null ? null : Math.min(CONFIG.ecom.trend_cap[1], Math.max(CONFIG.ecom.trend_cap[0], trendRaw));
    const xs = base12.map((m, i) => (per[i] != null ? per[i]! / (EIDX[Number(m.slice(5))] || 1) : null)).filter((v): v is number => !!v);
    const ch: number[] = [];
    for (let i = 1; i < xs.length; i++) ch.push(xs[i] / xs[i - 1] - 1);
    const meanCh = ch.reduce((a, b) => a + b, 0) / ch.length;
    const sd = Math.sqrt(ch.reduce((a, b) => a + (b - meanCh) ** 2, 0) / Math.max(1, ch.length - 1));
    const k = round(Math.min(CONFIG.ecom.band_k[1], Math.max(CONFIG.ecom.band_k[0], sd / 2)), 3);
    const out: Record<string, unknown> = {
      history: S,
      index: EIDX,
      trend,
      trend_raw: trendRaw == null ? null : round(trendRaw, 3),
      rate_per_day: Math.round(rate),
      k,
      months: {} as Record<string, unknown>,
    };
    const eMonths = out.months as Record<string, unknown>;
    for (let ym = addMonths(LAST_COMPLETE_MONTH, 1); ym <= CONFIG.horizon_end; ym = addMonths(ym, 1)) {
      const smly = S[addMonths(ym, -12)] ?? null;
      const A = smly != null && trend != null ? smly * trend : null;
      const B = (rate * daysIn(ym) * eidx(ym)) / lastIdx;
      let rec = A != null ? CONFIG.ecom.weights.A * A + CONFIG.ecom.weights.B * B : B;
      let low = rec * (1 - k);
      let high = rec * (1 + k);
      const flags: string[] = [];
      if (trendRaw != null && (trendRaw < CONFIG.ecom.trend_cap[0] || trendRaw > CONFIG.ecom.trend_cap[1]))
        flags.push(`trend ${round(trendRaw, 2)}x capped to ${trend}x`);
      if (A == null) flags.push("no same month last year");
      if (A != null && (Math.abs(A - B) / rec) * 100 > CONFIG.disagree_pct)
        flags.push(`the two methods disagree by ${round((Math.abs(A - B) / rec) * 100)}% (last year x trend vs recent pace x season) - judgement needed`);
      let current: Record<string, number> | null = null;
      const pr = input.progress;
      if (ym === AS_OF.slice(0, 7) && pr && pr.month === ym && pr.ecom.mtd >= 0) {
        const elapsed = Number(pr.days_elapsed) || 0;
        const remaining = Math.max(0, daysIn(ym) - elapsed);
        const perDayRate = rec / daysIn(ym);
        current = { mtd: Math.round(pr.ecom.mtd), days_elapsed: elapsed, days_remaining: remaining, model_full_month: Math.round(rec) };
        rec = pr.ecom.mtd + perDayRate * remaining;
        low = pr.ecom.mtd + perDayRate * remaining * (1 - k);
        high = pr.ecom.mtd + perDayRate * remaining * (1 + k);
        flags.push(`current month: ${fmtM(pr.ecom.mtd)} booked in ${elapsed} days + ${remaining} days at the model's rate`);
      }
      eMonths[ym] = {
        rec: Math.round(rec),
        low: Math.round(low),
        high: Math.round(high),
        A: A == null ? null : Math.round(A),
        B: Math.round(B),
        smly,
        flags,
        current,
        why: [
          smly != null ? `Same month last year ${fmtM(smly)}` : null,
          trend != null ? `online is running ${round((trend - 1) * 100)}% on last year (last 3 months)` : null,
          `recent pace ${fmtM(rate * 30)}/30 days x seasonality ${round(eidx(ym) / lastIdx, 2)}`,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }
    return out as { history: Series; months: Record<string, { rec: number; low: number; high: number; A: number | null; B: number; smly: number | null; flags: string[]; current: Record<string, number> | null; why: string }> } & Record<string, unknown>;
  };

  // Run: every month from next month to the horizon, for every shop, the network and e-com.
  const firstProj = addMonths(LAST_COMPLETE_MONTH, 1);
  const MONTHS: string[] = [];
  for (let ym = firstProj; ym <= CONFIG.horizon_end; ym = addMonths(ym, 1)) MONTHS.push(ym);

  type StoreMonth = NonNullable<ReturnType<typeof projectStore>>;
  const stores = STORES.map((code) => {
    const months: Record<string, StoreMonth> = {};
    for (const ym of MONTHS) {
      const p = projectStore(code, ym);
      if (p) months[ym] = p;
    }
    const history: Record<string, number> = {};
    for (const [m, v] of Object.entries(ACT[code] || {})) if (m >= FIRST_DAY.slice(0, 7)) history[m] = Math.round(v);
    return { code, name: NAME[code] || code, eid_multipliers: MULT[code], k: bandK(UM[code] || {}, CONFIG.band_k[0], CONFIG.band_k[1]), history, months };
  }).sort((a, b) => ((b.months[firstProj]?.rec || 0) - (a.months[firstProj]?.rec || 0)));

  const network: { history: Record<string, number>; months: Record<string, Record<string, number | null>> } = { history: {}, months: {} };
  for (const [m, v] of Object.entries(ACT_NET)) if (m >= FIRST_DAY.slice(0, 7)) network.history[m] = Math.round(v);
  for (const ym of MONTHS) {
    const rows = stores.map((s) => s.months[ym]).filter((r): r is StoreMonth => !!r);
    network.months[ym] = {
      rec: rows.reduce((a, r) => a + r.rec, 0),
      low: rows.reduce((a, r) => a + r.low, 0),
      high: rows.reduce((a, r) => a + r.high, 0),
      A: rows.reduce((a, r) => a + (r.A || 0), 0),
      B: rows.reduce((a, r) => a + (r.B || 0), 0),
      smly: rows.reduce((a, r) => a + (r.smly || 0), 0) || null,
      eid_extra: rows.reduce((a, r) => a + (r.eid ? r.eid.extra : 0), 0),
      stores_flagged: rows.filter((r) => r.flags.length).length,
    };
  }
  const ecom = projectEcom();

  const scen = input.scenarios.map((s) => {
    const impact: Record<string, number> = {};
    for (const ym of MONTHS) {
      if (ym < s.from) continue;
      if (s.kind === "close") {
        const st = stores.find((x) => x.code === s.code);
        impact[ym] = -((st && st.months[ym] && st.months[ym].rec) || 0);
      } else if (s.kind === "open") {
        const i = MONTHS.indexOf(ym) - MONTHS.indexOf(s.from);
        impact[ym] = Math.round((Number(s.monthly_pkr) || 0) * Math.min(1, 0.5 + 0.25 * i));
      }
    }
    return { ...s, impact };
  });

  // The 15th: freeze next month's recommendation once (also on a later day, if the 15th run was missed).
  const nextMonth = addMonths(AS_OF.slice(0, 7), 1);
  const day = Number(AS_OF.slice(8, 10));
  const log: ProjectionLog = { note: input.log.note, snapshots: { ...input.log.snapshots } };
  let frozenNow = false;
  if (opts.freeze && day >= 15 && !log.snapshots[nextMonth] && network.months[nextMonth]) {
    const nm = network.months[nextMonth];
    const snap: ProjectionLogSnapshot = {
      taken_on: AS_OF,
      stores: {},
      network: { rec: nm.rec as number, low: nm.low as number, high: nm.high as number },
    };
    for (const s of stores) {
      const p = s.months[nextMonth];
      if (p) snap.stores[s.code] = { name: s.name, rec: p.rec, low: p.low, high: p.high, A: p.A, B: p.B };
    }
    if (ecom && ecom.months[nextMonth]) {
      const e = ecom.months[nextMonth] as { rec: number; low: number; high: number };
      snap.ecom = { rec: e.rec, low: e.low, high: e.high };
    }
    log.snapshots[nextMonth] = snap;
    frozenNow = true;
  }

  // Accuracy: the frozen recommendation (or, before the log existed, a backtest as of the 14th of the previous month)
  // against the month's actual.
  const accuracy: Record<string, unknown>[] = [];
  if (opts.accuracy) {
    const backtest = (ym: string) => {
      const run = compute(input, addMonths(ym, -1) + "-14", { freeze: false, accuracy: false }).out;
      const nmRun = (run.network as { months: Record<string, { rec: number; low: number; high: number }> }).months[ym];
      if (!nmRun) return null;
      const storeRows: Record<string, { rec: number; low: number; high: number }> = {};
      for (const s of run.stores as { code: string; months: Record<string, { rec: number; low: number; high: number }> }[]) {
        const r = s.months[ym];
        if (r) storeRows[s.code] = { rec: r.rec, low: r.low, high: r.high };
      }
      const ecomRun = (run.ecom as { months?: Record<string, { rec: number }> } | null)?.months?.[ym];
      return { kind: "backtest" as const, taken_on: run.as_of as string, network: nmRun, stores: storeRows, ecom: ecomRun ? { rec: ecomRun.rec } : undefined };
    };
    const ecomActual = ecomSeries();
    for (let ym = addMonths(firstProj, -4); ym <= LAST_COMPLETE_MONTH; ym = addMonths(ym, 1)) {
      if (ym < "2026-06") continue;
      const frozen = log.snapshots[ym] || null;
      const src = frozen
        ? { kind: "frozen" as const, taken_on: frozen.taken_on, network: frozen.network, stores: frozen.stores as Record<string, { rec: number; low: number; high: number }>, ecom: frozen.ecom }
        : backtest(ym);
      if (!src || !src.network) continue;
      const row: Record<string, unknown> = {
        month: ym,
        label: monthLabel(ym),
        kind: src.kind,
        taken_on: src.taken_on,
        network: { rec: src.network.rec, low: src.network.low, high: src.network.high, actual: Math.round(ACT_NET[ym] || 0) },
        stores: {} as Record<string, unknown>,
      };
      const nw = row.network as { rec: number; low: number; high: number; actual: number; err_pct?: number | null; within_band?: boolean | null };
      nw.err_pct = nw.actual ? round((nw.rec / nw.actual - 1) * 100, 1) : null;
      nw.within_band = nw.actual ? nw.actual >= nw.low && nw.actual <= nw.high : null;
      const storeOut = row.stores as Record<string, unknown>;
      for (const s of stores) {
        const r = src.stores && src.stores[s.code];
        const act = Math.round((ACT[s.code] || {})[ym] || 0);
        if (!r) continue;
        storeOut[s.code] = { rec: r.rec, low: r.low, high: r.high, actual: act, err_pct: act ? round((r.rec / act - 1) * 100, 1) : null, within_band: act ? act >= r.low && act <= r.high : null };
      }
      if (src.ecom && ecomActual[ym] != null) row.ecom = { rec: src.ecom.rec, actual: ecomActual[ym], err_pct: round((src.ecom.rec / ecomActual[ym] - 1) * 100, 1) };
      accuracy.push(row);
    }
  }

  // The proposal for next month (what the CEO decides on): frozen if it exists, else live.
  const proposal = (() => {
    const ym = nextMonth;
    const frozen = log.snapshots[ym];
    const live = network.months[ym];
    if (!live) return null;
    const tiers: Record<string, { network: unknown; stores: Record<string, unknown>; ecom?: unknown }> = {};
    for (const t of ["low", "rec", "high"]) {
      tiers[t] = { network: frozen ? frozen.network[t as "low" | "rec" | "high"] : live[t], stores: {} };
      for (const s of stores) {
        const src = frozen ? frozen.stores[s.code] : s.months[ym];
        if (src) tiers[t].stores[s.code] = src[t as "low" | "rec" | "high"];
      }
      if (ecom && ecom.months[ym]) {
        const em = ecom.months[ym] as unknown as Record<string, number>;
        tiers[t].ecom = frozen && frozen.ecom ? frozen.ecom[t as "low" | "rec" | "high"] : em[t];
      }
    }
    const existing = input.targetMonths?.[ym];
    const revised = frozen && frozen.revised_on
      ? { on: frozen.revised_on, by: frozen.revised_by || "", note: frozen.revised_note || "", engine: frozen.engine_original ? { network: frozen.engine_original.network, ecom: frozen.engine_original.ecom || null } : null }
      : null;
    return {
      month: ym,
      label: monthLabel(ym),
      frozen: !!frozen,
      taken_on: frozen ? frozen.taken_on : AS_OF,
      tiers,
      revised,
      already_approved: existing && existing.approved ? { retail_total: existing.retail?.total, ecom: existing.ecom?.target, by: existing.approved_by } : null,
    };
  })();

  const out: ProjectionOutput = {
    generated: input.generated,
    as_of: AS_OF,
    last_complete_month: LAST_COMPLETE_MONTH,
    horizon_end: CONFIG.horizon_end,
    basis: "Retail: NET sales after returns, including GST (the till basis the targets and commission use). E-com: booked net of discount (returns not deducted; ~90% COD), the target basis.",
    method: {
      summary: "Recommended = 0.5 x (same month last year x the shop's 90-day trend, capped 0.8-1.25x) + 0.5 x (last 90 days x seasonality). Eid days are measured per shop and moved to the months they fall in. Low/High = the shop's own volatility, 10-20%. Stock is checked, not a cap.",
      weights: CONFIG.weights,
      trend_cap: CONFIG.trend_cap,
      band_k: CONFIG.band_k,
      stock_flag_months: CONFIG.stock_flag_months,
      trailing_window: { from: T_START, to: T_END, last_year: { from: LY_START, to: LY_END } },
      seasonality_base: { from: baseMonths[0], to: baseMonths[11] },
      index: INDEX,
      eid: CONFIG.eid,
      eid_multipliers_network: NET_MULT,
    },
    months: MONTHS.map((ym) => {
      const eidDays: Record<string, number> = {};
      for (let x = ym + "-01"; x.slice(0, 7) === ym; x = addDays(x, 1)) if (CAL[x]) eidDays[CAL[x]] = (eidDays[CAL[x]] || 0) + 1;
      return { m: ym, label: monthLabel(ym), days: daysIn(ym), index: idx(ym), eid_days: eidDays };
    }),
    proposal,
    stores,
    network,
    ecom,
    scenarios: scen,
    accuracy,
    frozen_now: frozenNow,
    log_months: Object.keys(log.snapshots),
  };
  return { out, log };
}

/** The projection for the given inputs. Freezes the next month into the log on or after the 15th. */
export function buildProjection(input: ProjectionInput): ComputeResult {
  return compute(input, input.asOf, { freeze: true, accuracy: true });
}
