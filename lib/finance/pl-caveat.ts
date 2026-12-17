// A warning for a profit and loss that cannot be trusted yet. The ledger posts most of its cost of sales (stock used) when the
// month is closed, so a month still open, or one the audited accounts do not have, shows a profit that is far too high. This
// compares the ledger's cost of sales with what the audited accounts say it normally is, and says so in words. Pure.
import type { AuditedMonth, PlView } from "@/lib/types";

export type Caveat = { level: "" | "warn" | "info"; text: string };

const pct = (n: number) => `${n.toFixed(0)}%`;
const rs = (n: number) => "Rs " + new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(Math.round(n));

/** The audited cost of sales as a share of net sales, over the last `n` months that have both figures. */
export function auditedCostShare(audited: AuditedMonth[], n = 6): { share: number; months: string[] } | null {
  const usable = audited.filter((m) => m.netSales && m.netSales > 0 && m.grossProfit != null).slice(-n);
  if (!usable.length) return null;
  const sales = usable.reduce((s, m) => s + (m.netSales as number), 0);
  const gross = usable.reduce((s, m) => s + (m.grossProfit as number), 0);
  return { share: ((sales - gross) / sales) * 100, months: usable.map((m) => m.month) };
}

export function plCaveat(o: { month: string; isCurrent: boolean; pl: PlView; audited: AuditedMonth[] }): Caveat {
  const own = o.audited.find((m) => m.month === o.month) ?? null;
  const ref = auditedCostShare(o.audited.filter((m) => m.month !== o.month));
  if (own && own.net != null) {
    const diff = o.pl.net - own.net;
    return { level: Math.abs(diff) > Math.max(250000, Math.abs(own.net) * 0.1) ? "warn" : "info", text: `The audited accounts have this month: net ${rs(own.net)}. The ledger as it stands today shows ${rs(o.pl.net)}, a difference of ${rs(diff)}. The audited figure is the one to use.` };
  }
  if (o.pl.revenue <= 0 || !ref) return o.isCurrent ? { level: "warn", text: "This month is not closed: the year-end style entries (stock used, accruals) are not in yet, so profit is overstated." } : { level: "", text: "" };
  const own_share = (o.pl.costOfSales / o.pl.revenue) * 100;
  const where = `${ref.months[0]} to ${ref.months[ref.months.length - 1]}`;
  if (own_share < ref.share * 0.6) {
    return { level: "warn", text: `Cost of sales is only ${pct(own_share)} of sales here. In the audited accounts it was ${pct(ref.share)} on average (${where}). The ledger posts most cost of sales when the month is closed, so ${o.isCurrent ? "this month is not finished and " : ""}this profit is overstated: treat it as an upper limit, not a result.` };
  }
  return o.isCurrent ? { level: "info", text: "This month is not closed yet. Entries made at month end can still change these figures." } : { level: "", text: "" };
}
