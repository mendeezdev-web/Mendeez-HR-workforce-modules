// Monthly performance report: the pure rules. No I/O.
// Monthly totals come from the Shopify daily rows (placed orders, by Pakistan date). A month is only summed when every
// day of it is present, so a partial month is never reported as a whole one.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const KEEP_REPORTS = 12;

export type MonthBounds = { month: string; first: string; last: string; days: number; label: string };
export type DayRow = { d: string; orders: number; revenue: number };
export type MonthSummary = { month: string; days: number; orders: number; revenue: number; aov: number | null };
export type MonthlyReport = { generated_at: string; month: string; label: string; text: string; numbers: { orders: number; revenue: number; aov: number | null } };
export type MonthlyDoc = { reports: Record<string, MonthlyReport> };

/** First and last day of a YYYY-MM month, its length and a label such as "November 2026". Null for a bad month. */
export function monthBounds(month: string): MonthBounds | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  if (m < 1 || m > 12) return null;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month, first: `${month}-01`, last: `${month}-${String(days).padStart(2, "0")}`, days, label: `${MONTHS[m - 1]} ${y}` };
}

/** The month before a YYYY-MM month. */
export function previousMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The month a PKT date falls in, as YYYY-MM. */
export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** Sums one month from the daily rows. Null unless every day of the month is in the rows. */
export function summarizeMonth(rows: DayRow[], month: string): MonthSummary | null {
  const b = monthBounds(month);
  if (!b) return null;
  const inMonth = rows.filter((r) => r.d >= b.first && r.d <= b.last);
  const days = new Set(inMonth.map((r) => r.d));
  if (days.size !== b.days) return null;
  const orders = inMonth.reduce((n, r) => n + (Number(r.orders) || 0), 0);
  const revenue = inMonth.reduce((n, r) => n + (Number(r.revenue) || 0), 0);
  return { month, days: b.days, orders, revenue: Math.round(revenue), aov: orders > 0 ? Math.round(revenue / orders) : null };
}

/** Percent change from `before` to `now`. Null when there is no base to compare with. */
export function pctChange(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

/**
 * The context block the prompt reads. Anything not available is null, and the prompt is told so.
 * Units and UPT are not in the daily feed, and Meta returns only the current month, so both stay blank for a past month.
 */
export function buildMonthlyContext(input: { target: MonthBounds; current: MonthSummary; prior: MonthSummary | null; priorBounds: MonthBounds }) {
  const { target, current, prior, priorBounds } = input;
  const cur = { online_orders: current.orders, online_revenue_pkr: current.revenue, aov_pkr: current.aov, upt: null, units: null, meta_spend_pkr: null, meta_blended_roas: null };
  const pri = prior
    ? { online_orders: prior.orders, online_revenue_pkr: prior.revenue, aov_pkr: prior.aov, upt: null, units: null, meta_spend_pkr: null, meta_blended_roas: null }
    : null;
  return {
    month_label: target.label,
    month_iso: target.month,
    prior_month_label: priorBounds.label,
    prior_month_iso: priorBounds.month,
    prior_available: prior !== null,
    numbers: {
      current: cur,
      prior: pri,
      delta_mom_pct: {
        online_orders: pri ? pctChange(cur.online_orders, pri.online_orders) : null,
        online_revenue: pri ? pctChange(cur.online_revenue_pkr, pri.online_revenue_pkr) : null,
        aov: pri ? pctChange(cur.aov_pkr, pri.aov_pkr) : null,
        upt: null,
        meta_spend: null,
        meta_roas: null,
      },
      delta_yoy_pct: null,
      top_campaign: null,
    },
    data_freshness: {
      shopify: "placed orders by Pakistan date, summed from the daily feed; every day of the month is present",
      meta: "not available for a past month: Meta is read for the current month only. Spend and ROAS are blank, not estimated.",
    },
    notes: "YoY is not available: the Shopify daily history in the app covers 120 days. UPT and units are not in the daily feed yet. The channel split is limited to Shopify; Email, Organic, Direct and Retail are qualitative only.",
  };
}

/** Keeps the newest reports, by month. */
export function keepLatestReports(doc: MonthlyDoc, keep = KEEP_REPORTS): MonthlyDoc {
  const months = Object.keys(doc.reports).sort().reverse().slice(0, keep);
  const reports: Record<string, MonthlyReport> = {};
  for (const m of months) reports[m] = doc.reports[m];
  return { reports };
}

export type ReportBlock =
  | { kind: "h1" | "h2" | "h3" | "li" | "p"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] };

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

/** Splits the report's markdown into blocks: headings, lists, paragraphs and tables. Anything else is a paragraph. */
export function reportBlocks(markdown: string): ReportBlock[] {
  const out: ReportBlock[] = [];
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("|")) {
      const header = cells(line);
      const rows: string[][] = [];
      i++;
      if (i < lines.length && /^\|?\s*:?-{2,}/.test(lines[i].trim())) i++; // the separator row
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(cells(lines[i]));
        i++;
      }
      i--;
      out.push({ kind: "table", header, rows });
    } else if (line.startsWith("### ")) out.push({ kind: "h3", text: line.slice(4).trim() });
    else if (line.startsWith("## ")) out.push({ kind: "h2", text: line.slice(3).trim() });
    else if (line.startsWith("# ")) out.push({ kind: "h1", text: line.slice(2).trim() });
    else if (/^[-*] /.test(line)) out.push({ kind: "li", text: line.slice(2).trim() });
    else out.push({ kind: "p", text: line });
  }
  return out;
}
