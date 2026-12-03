// Returns & Optimisation for the e-com report. Port of the legacy view (finance-dashboard/ecom-report/index.html,
// renderReturns / renderRtoChannel, and the courier card). Everything is computed live: rto_metrics comes from GTech
// (read-only SELECTs on tblGoodsDeliveryMst) with the same rules as finance-dashboard/tools/refresh_courier.ps1 and
// tools/rto_adjust.mjs. No snapshot fallback: a failed read is null.
import { gtechBatch } from "@/lib/api/gtech";
import { clearFallback, markFallback } from "./fallback-state";
import { loadReturnsFeeds } from "./rto-builder";

const RTO_METRICS_KEY = "rto-metrics";

export type RtoCut = { label: string; note?: string; rows: { label: string; n: number; ret: number; rto_pct: number | null; share_pct: number | null; avg_order: number | null; low_n?: boolean }[] };

export type RtoReport = {
  generated: string;
  as_of: string;
  available: boolean;
  reason: string | null;
  window: { universe: string; settled_cut: string; joined_n: number; coverage_pct: number; recent_30d: string };
  headline: {
    rto_pct: number;
    universe_rto_pct: number;
    settled_window: string;
    latest_settled: { ym: string; rto_pct: number; n: number } | null;
    prior_settled: { ym: string; rto_pct: number; n: number } | null;
    returns_last_30d_n: number;
    returns_last_30d_cost_pkr: number;
    cost_per_return_pkr: number;
    cost_basis: string;
    prepaid_share_30d_pct: number | null;
    cod_share_30d_pct?: number | null;
    orders_30d_n?: number;
    cancelled_30d_pct?: number | null;
    cancelled_30d_n?: number;
  };
  trend: { ym: string; n: number; ret: number; rto_pct: number; settled: boolean }[];
  cuts: Record<string, RtoCut>;
  combos: { label: string; n: number; ret: number; rto_pct: number | null; avg_order: number | null }[];
  levers: {
    rank: number;
    title: string;
    action: string;
    owner?: string;
    segment: string;
    rto_pct: number | null;
    reference: string;
    reference_pct: number | null;
    orders_per_month: number;
    avoidable_returns_per_month: number | null;
    rs_per_month_upper: number;
    low_n?: boolean;
    method: string;
  }[];
  levers_no_signal: string[];
  levers_note: string;
  observations: { title: string; text: string }[];
  data_age_warning: string;
  scope_note: string;
  cuts_note: string;
  honesty: string[];
  other: {
    free_shipping: { threshold_pkr: number; band_pkr: number; orders_n: number; orders_30d_n: number; share_pct: number; avg_gap_pkr: number; upside_if_half_cross_pkr: number; note: string };
    discounts: {
      orders_with_code_pct: number | null;
      orders_discounted_pct: number | null;
      discount_rate_pct: number | null;
      discount_pkr: number;
      auto_only_n: number;
      top_codes: { code: string; n: number; disc_pkr: number }[];
      note: string;
    };
    prepaid_by_month: { ym: string; n: number; prepaid_pct: number | null }[];
    repeat_by_month: { ym: string; n: number; repeat_pct: number | null }[];
    aov: { cod: number; prepaid: number; first_order: number; repeat: number; all: number };
    cancellations: { by_month: { ym: string; n: number; cancelled: number; pct: number | null }[]; reasons_90d: { reason: string; n: number }[]; note: string };
  };
};

export type RtoByChannel = {
  generated: string;
  as_of?: string;
  available: boolean;
  reason: string | null;
  settled_cut: string;
  universe_window: string;
  universe_n: number;
  known_channel_n?: number;
  open_n?: number;
  coverage_pct: number;
  min_channel_n: number;
  by_channel: { channel: string; n: number; ret: number; rto_pct: number | null; share_pct: number | null; low_n: boolean }[];
  by_channel_courier: { channel: string; courier: string; n: number; ret: number; rto_pct: number | null }[];
  unattributed: {
    share_pct: number;
    no_journey?: { n: number; ret: number; rto_pct: number | null; meaning: string };
    not_in_pull?: { n: number; ret: number; rto_pct: number | null; meaning: string };
  };
  reconciliation?: {
    join_universe: string;
    join_blended_rto_pct: number | null;
    join_n: number;
    headline_rto_pct: number | null;
    headline_window: string | null;
    gap_points: number | null;
    explanation: string;
  };
  channel_rule: string;
  caveat: string;
};

export type CourierSummary = {
  generated: string;
  from: string;
  to: string;
  recent_months: string[];
  couriers: {
    courier: string;
    first: string;
    last: string;
    dispatched: number;
    delivered: number;
    returned: number;
    return_rate: number | null;
    recent_return_rate: number | null;
    // null = not read (the GTech reconciliation or the PostEx payment status is not live); shown as "not read", never as 0
    returns_not_posted: number | null;
    missing: number | null;
    missing_value: number | null;
    cod_collected: number;
    paid: number | null;
    paid_known: boolean;
    still_owed: number | null;
    still_owed_parcels: number | null;
    owed_basis: string;
  }[];
};

export type RtoMetrics = {
  as_of: string;
  source: string;
  delivered_factor: number;
  rto_pct: number;
  delivered_pct: number;
  note: string;
  resolve_lag_days?: number;
  return_lag_days?: { p50: number | null; p90: number | null; p95: number | null };
  settled_window?: string;
  sample_n?: number;
  cancelled_n?: number;
  by_month?: { ym: string; n: number; ret: number; delivered: number; rto_pct: number | null; settled: boolean }[];
  maturing_months?: string[];
  by_courier?: { courier: string; n: number; ret: number; delivered: number; rto_pct: number | null }[];
};

const DAY_MS = 864e5;
const RESOLVE_LAG_DAYS = 105; // a cohort is settled once ~all its returns have posted (p95 return lag is ~101 days)
const MIN_COURIER_N = 200;
const RTO_WINDOW_FROM = "2026-01-01"; // same start as refresh_courier.ps1
const LIVE_TTL_MS = 15 * 60_000;
const FAIL_TTL_MS = 2 * 60_000;

// Read-only. Shipments: e-com delivery challans (SalesReturn = 0, DCNo ONV...). Returns: the ONVR rows (SalesReturn = 1).
const SHIPMENTS_SQL = `
SELECT d.DCNo AS dc, CONVERT(varchar(10), d.Dated, 23) AS dt, ISNULL(d.OrderNo,'') AS order_no,
  ISNULL(d.CourierName,'') AS courier, ISNULL(d.CNNumber,'') AS cn, ISNULL(d.Cancel,0) AS cancel
FROM tblGoodsDeliveryMst d
WHERE d.Dated >= '${RTO_WINDOW_FROM}' AND ISNULL(d.SalesReturn,0) = 0 AND d.DCNo LIKE 'ONV%'
ORDER BY d.Dated DESC, d.DCNo DESC;
SELECT r.DCNo AS ret_dc, CONVERT(varchar(10), r.Dated, 23) AS ret_date, ISNULL(r.OrderNo,'') AS order_no,
  ISNULL(r.RefInvNo,'') AS ref_dc, ISNULL(r.CNNumber,'') AS cn
FROM tblGoodsDeliveryMst r
WHERE r.Dated >= '${RTO_WINDOW_FROM}' AND ISNULL(r.SalesReturn,0) = 1 AND r.DCNo LIKE 'ONV%'
ORDER BY r.Dated, r.DCNo;`;

type Ship = { date: string; cancelled: boolean; courier: string; retDate: string };

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const iso = (d: Date) => d.toISOString().slice(0, 10);

// Same normaliser as refresh_courier.ps1: upper-case, letters and digits only, placeholder consignments count as blank.
function normCn(v: unknown) {
  const c = str(v).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^(DOESNOTEXIST|NA|NONE|NULL|NIL|0+)$/.test(c) ? "" : c;
}

function rate(rows: Ship[]) {
  const n = rows.length;
  const ret = rows.filter((s) => s.retDate !== "").length;
  return { n, ret, delivered: n - ret, rto_pct: n ? +((100 * ret) / n).toFixed(1) : null };
}

// Port of tools/rto_adjust.mjs, fed by the live shipments and returns instead of courier_shipments.json.
function buildRto(shipRows: Record<string, unknown>[], retRows: Record<string, unknown>[], now: Date): RtoMetrics {
  // A return is matched to a shipment by DC ref, then CN, then order number (first return wins), as refresh_courier.ps1 does.
  const retByDc = new Map<string, string>();
  const retByCn = new Map<string, string>();
  const retByOrder = new Map<string, string>();
  for (const r of retRows) {
    const date = str(r.ret_date);
    const kDc = str(r.ref_dc);
    if (kDc && !retByDc.has(kDc)) retByDc.set(kDc, date);
    const kCn = normCn(r.cn);
    if (kCn && !retByCn.has(kCn)) retByCn.set(kCn, date);
    const kOrder = str(r.order_no);
    if (kOrder && !retByOrder.has(kOrder)) retByOrder.set(kOrder, date);
  }
  const sh: Ship[] = shipRows.map((s) => {
    const dc = str(s.dc);
    const cnKey = normCn(s.cn);
    const order = str(s.order_no);
    let retDate = "";
    if (retByDc.has(dc)) retDate = retByDc.get(dc) ?? "";
    else if (cnKey && retByCn.has(cnKey)) retDate = retByCn.get(cnKey) ?? "";
    else if (order && retByOrder.has(order)) retDate = retByOrder.get(order) ?? "";
    return { date: str(s.dt), cancelled: Number(s.cancel) !== 0, courier: str(s.courier), retDate };
  });

  const cut = iso(new Date(now.getTime() - RESOLVE_LAG_DAYS * DAY_MS));

  // Return lag (dispatch to return), percentiles for transparency on why the window is long.
  const lags: number[] = [];
  for (const s of sh) {
    if (s.retDate && s.date) {
      const g = Math.round((Date.parse(s.retDate) - Date.parse(s.date)) / DAY_MS);
      if (g >= 0 && g < 400) lags.push(g);
    }
  }
  lags.sort((a, b) => a - b);
  const lagAt = (p: number) => (lags.length ? lags[Math.floor(p * (lags.length - 1))] : null);

  // Settled cohort: dispatched at least RESOLVE_LAG_DAYS ago, not cancelled.
  const settled = sh.filter((s) => s.date && s.date <= cut && !s.cancelled);
  const cancelledN = sh.filter((s) => s.date && s.date <= cut && s.cancelled).length;
  if (!settled.length) throw new Error("no settled shipments before " + cut);
  const overall = rate(settled);
  const firstDate = settled.reduce((a, s) => (s.date < a ? s.date : a), settled[0].date);

  // Monthly series, each month flagged settled or still maturing.
  const lastDayOf = (ym: string) => {
    const [y, m] = ym.split("-").map(Number);
    return iso(new Date(Date.UTC(y, m, 0)));
  };
  const monthRows = new Map<string, Ship[]>();
  for (const s of sh) {
    if (!s.date || s.cancelled) continue;
    const k = s.date.slice(0, 7);
    const list = monthRows.get(k) ?? [];
    list.push(s);
    monthRows.set(k, list);
  }
  const byMonth = [...monthRows.keys()].sort().map((ym) => ({ ym, ...rate(monthRows.get(ym) ?? []), settled: lastDayOf(ym) <= cut }));
  const maturing = byMonth.filter((m) => !m.settled).map((m) => m.ym);

  // By courier, settled cohort only; courier names normalised so "blueEX" and "Blue ex" merge.
  const norm = (c: string) => String(c || "?").toLowerCase().replace(/\s+/g, "").replace("courier", "");
  const label = new Map<string, string>();
  const groups = new Map<string, Ship[]>();
  for (const s of settled) {
    const k = norm(s.courier);
    const list = groups.get(k) ?? [];
    list.push(s);
    groups.set(k, list);
    if (!label.get(k)) label.set(k, s.courier);
  }
  const byCourier = [...groups.entries()]
    .map(([k, rows]) => ({ courier: label.get(k) ?? "", ...rate(rows) }))
    .filter((c) => c.n >= MIN_COURIER_N)
    .sort((a, b) => b.n - a.n);

  const p50 = lagAt(0.5);
  const p90 = lagAt(0.9);
  return {
    as_of: iso(now),
    source: "GTech courier reconciliation (live read of tblGoodsDeliveryMst; same rules as tools/rto_adjust.mjs)",
    delivered_factor: +(overall.delivered / overall.n).toFixed(4),
    rto_pct: overall.rto_pct ?? 0,
    delivered_pct: +((100 * overall.delivered) / overall.n).toFixed(1),
    resolve_lag_days: RESOLVE_LAG_DAYS,
    return_lag_days: { p50, p90, p95: lagAt(0.95) },
    settled_window: firstDate + ".." + cut,
    sample_n: overall.n,
    cancelled_n: cancelledN,
    by_month: byMonth,
    maturing_months: maturing,
    by_courier: byCourier,
    note:
      "Structural RTO: share of shipped (non-cancelled) orders the courier returned to origin, measured only on FULLY-SETTLED cohorts (dispatched ≥" +
      RESOLVE_LAG_DAYS +
      "d ago). Returns post slowly — median " + p50 + "d, p90 " + p90 +
      "d — so recent months (" + (maturing.join(", ") || "none") + ") read artificially low until they mature and are EXCLUDED from the headline. Applied as a flat rate to net revenue to estimate DELIVERED revenue; platform ROAS / Blended MER count PLACED revenue. Measured across all shipments (payment type not in this feed). If some RTOs are already refunded in Shopify reversals this slightly double-discounts — delivered-net is a conservative lower bound. Per-campaign / per-city RTO needs order-level attribution we do not have yet.",
  };
}

let rtoCache: { at: number; ttl: number; data: RtoMetrics | null } | null = null;
let rtoInflight: Promise<RtoMetrics | null> | null = null;

async function refreshRto(): Promise<RtoMetrics | null> {
  try {
    const [shipRows, retRows] = await gtechBatch(SHIPMENTS_SQL, 60_000);
    const live = buildRto(shipRows || [], retRows || [], new Date());
    rtoCache = { at: Date.now(), ttl: LIVE_TTL_MS, data: live };
    return live;
  } catch (e) {
    console.warn("[ecom-returns] live RTO read failed:", e instanceof Error ? e.name : "error");
    rtoCache = { at: Date.now(), ttl: FAIL_TTL_MS, data: null };
    return null;
  }
}

async function cachedRtoMetrics(): Promise<RtoMetrics | null> {
  if (rtoCache && Date.now() - rtoCache.at < rtoCache.ttl) return rtoCache.data;
  if (!rtoInflight) rtoInflight = refreshRto().finally(() => {
    rtoInflight = null;
  });
  return rtoInflight;
}

// Live RTO metrics, cached in memory. Concurrent callers share one GTech read. Null carries a banner reason.
export async function loadRtoMetrics(): Promise<RtoMetrics | null> {
  const live = await cachedRtoMetrics();
  if (live) clearFallback(RTO_METRICS_KEY);
  else markFallback(RTO_METRICS_KEY, "The GTech courier read did not answer, so the RTO headline (delivered factor and return rates) is not shown.");
  return live;
}

// The three feeds (rto_report, rto_by_channel, courier_summary) are built live in lib/live/rto-builder.ts.
export async function loadReturns() {
  const metricsP = loadRtoMetrics();
  const [feeds, metrics] = await Promise.all([loadReturnsFeeds(metricsP), metricsP]);

  return {
    report: feeds.report,
    byChannel: feeds.byChannel,
    couriers: feeds.couriers,
    metrics,
  };
}
