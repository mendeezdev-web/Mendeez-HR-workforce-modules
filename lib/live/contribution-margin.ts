// Contribution margin for the e-com report (POAS and the cockpit). Live from GTech, read-only SELECTs.
// Port of finance-dashboard/tools/refresh_margin.ps1, channel totals only: sales from SalesBI (retail) and
// tbl_oe_orders (e-com), joined to MasterData.PrimeCost (product cost). Contribution = net sale - cost.
// Internal locations (TWH inventory, sampling, factory, defect stock) are left out, as in the legacy build.
//
// Caveat carried over from the legacy: e-com contribution leaves out courier cost on returns, COD fees and
// overhead, so it is an upper bound. Only the e-com report may import this file; retail staff must not see margin.
import { gtechRows } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { clearFallback, markFallback } from "./fallback-state";

const KEY = "contribution-margin";
const WINDOW_DAYS = 90;
const TTL_S = 6 * 3600; // the GTech query is heavy: a page load reads the cached copy
const QUERY_TIMEOUT_MS = 180_000; // the legacy script used 180 seconds for this query
const ECOM_LOCATION = "00100010019";
const INTERNAL_BRANCHES = ["TWH INVENTORY", "SAMPLING", "PHOTOSHOOT", "EXHIBITION", "FACTORY", "DEFECT STOCK"];

export type MarginRow = {
  channel: string;
  units: number;
  net_sale: number;
  discount: number;
  returns: number;
  cogs: number;
  contribution: number;
  margin_pct: number | null;
  discount_pct: number | null;
};

export type ContributionMargin = {
  refreshed_at: string;
  window_days: number;
  period_start: string;
  period_end: string;
  match_pct: number;
  by_channel: MarginRow[];
  ecom_margin_pct: number | null;
  caveat: string;
};

// Pakistan date (UTC+5) `offsetDays` from today.
function pktDate(offsetDays: number): string {
  return new Date(Date.now() + 5 * 3600e3 + offsetDays * 864e5).toISOString().slice(0, 10);
}

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const round1 = (x: number) => Math.round(x * 10) / 10;

function sqlFor(start: string, end: string): string {
  const internal = INTERNAL_BRANCHES.map((n) => `'${n}'`).join(",");
  return `
WITH sales AS (
  SELECT 'retail' AS channel, s.Location AS loc, s.Barcode AS barcode, CAST(s.Qty AS float) AS qty,
    CAST(ISNULL(s.NetSale, 0) AS float) AS net, CAST(ISNULL(s.TotalDiscount, 0) AS float) AS discount,
    s.BillDate AS bill_date
  FROM SalesBI s
  UNION ALL
  SELECT 'ecom', '${ECOM_LOCATION}', o.SKU, CAST(o.Qty AS float),
    CAST(ISNULL(o.ItemNetSale, 0) AS float), CAST(ISNULL(o.ItemDiscount, 0) AS float), o.BookingDate
  FROM tbl_oe_orders o
  WHERE o.BookingDate IS NOT NULL
)
SELECT s.channel,
  SUM(s.qty) AS units,
  SUM(s.net) AS net_sale,
  SUM(s.discount) AS discount,
  SUM(CASE WHEN s.net < 0 THEN -s.net ELSE 0 END) AS returns,
  SUM(s.qty * ISNULL(m.PrimeCost, 0)) AS cogs,
  SUM(CASE WHEN m.Barcode IS NULL THEN s.qty ELSE 0 END) AS unmatched_units
FROM sales s
LEFT JOIN MasterData m ON s.barcode = m.Barcode
WHERE s.bill_date >= '${start}' AND s.bill_date < DATEADD(DAY, 1, '${end}')
  AND s.loc NOT IN (
    SELECT LocationCode FROM LocationBI
    WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName, '')))) IN (${internal})
  )
GROUP BY s.channel`;
}

async function build(): Promise<ContributionMargin> {
  const start = pktDate(-WINDOW_DAYS);
  const end = pktDate(-1);
  const rows = await gtechRows(sqlFor(start, end), QUERY_TIMEOUT_MS);

  let units = 0;
  let unmatched = 0;
  const by_channel: MarginRow[] = rows.map((r) => {
    const net = num(r.net_sale);
    const cogs = num(r.cogs);
    const discount = num(r.discount);
    const contribution = net - cogs;
    const gross = net + discount;
    units += num(r.units);
    unmatched += num(r.unmatched_units);
    return {
      channel: String(r.channel),
      units: Math.round(num(r.units)),
      net_sale: Math.round(net),
      discount: Math.round(discount),
      returns: Math.round(num(r.returns)),
      cogs: Math.round(cogs),
      contribution: Math.round(contribution),
      margin_pct: net > 0 ? round1((contribution / net) * 100) : null,
      discount_pct: gross > 0 ? round1((discount / gross) * 100) : null,
    };
  });

  const ecom = by_channel.find((r) => r.channel === "ecom");
  return {
    refreshed_at: new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " "),
    window_days: WINDOW_DAYS,
    period_start: start,
    period_end: end,
    match_pct: units > 0 ? round1(((units - unmatched) / units) * 100) : 100,
    by_channel,
    ecom_margin_pct: ecom?.margin_pct ?? null,
    caveat:
      "E-com contribution leaves out courier cost on returns, COD fees and overhead, so it is an upper bound on profit.",
  };
}

/**
 * The margin for the last 90 full days, or null when GTech did not answer (a warning is logged and the
 * e-com report says why). Cached 6 hours; a failed query is not cached, so the next page load retries it.
 */
export async function getContributionMargin(): Promise<ContributionMargin | null> {
  try {
    const value = await cached(KEY, TTL_S, build, { persist: true });
    clearFallback(KEY);
    return value;
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 160) : "query failed";
    console.warn("[contribution-margin] live build failed:", reason);
    markFallback(KEY, `Contribution margin is not live (${reason}), so POAS and the cockpit margin are not shown.`);
    return null;
  }
}
