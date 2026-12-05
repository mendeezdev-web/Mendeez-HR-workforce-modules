// The morning briefing, pure parts: what the model is given, how stored days are pruned, and how the Markdown is shown.
import { addDay, type Pulse } from "./pulse-rules";

export const KEEP_DAYS = 14;

export type BriefingEntry = {
  generated_at: string;
  text: string;
  numbers: { yesterday_revenue: number; yesterday_orders: number; day_vs_7d_pct: number | null };
};
export type BriefingDoc = { days: Record<string, BriefingEntry> };

export type MetaSnapshot = {
  period: string;
  campaigns: { name: string; status: string; spend: number; purchases: number; roas: number }[];
} | null;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-05-27" -> "27 May 2026", the form the prompt asks for. */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** The data the model sees. The briefing is about yesterday, so the label and the numbers are yesterday's. */
export function buildContext(today: string, pulse: Pulse, meta: MetaSnapshot): Record<string, unknown> {
  const yesterday = addDay(today, -1);
  const y = pulse.yesterday;
  const weekAov = pulse.weekAvgOrders ? Math.round(pulse.weekAvgRevenue / pulse.weekAvgOrders) : 0;
  return {
    date_label: dateLabel(yesterday),
    yesterday: { revenue_pkr: Math.round(y.revenue), orders: y.orders, aov_pkr: y.aov },
    seven_day_rolling_avg: { revenue_pkr: pulse.weekAvgRevenue, orders: pulse.weekAvgOrders, aov_pkr: weekAov },
    day_vs_7d_avg_pct: pulse.deltaPct,
    meta_campaigns: meta
      ? {
          period: meta.period,
          active_campaigns: meta.campaigns.map((c) => ({
            name: c.name,
            status: c.status,
            spend_pkr: Math.round(c.spend),
            purchases: Math.round(c.purchases),
            roas: Math.round(c.roas * 100) / 100,
          })),
        }
      : null,
    meta_is_stale: false,
    low_stock_status: "Not available yet: the inventory join is not built.",
  };
}

/** Keeps the newest `keep` days, by date. Older days are dropped. */
export function keepLatest(doc: BriefingDoc, keep = KEEP_DAYS): BriefingDoc {
  const keys = Object.keys(doc.days).sort();
  const days: Record<string, BriefingEntry> = {};
  for (const key of keys.slice(Math.max(0, keys.length - keep))) days[key] = doc.days[key];
  return { days };
}

export type Block = { kind: "h1" | "h2" | "li" | "p"; text: string };

/** Splits the briefing into headings, bullets and paragraphs. Bold stays inline; see splitBold. */
export function briefingBlocks(markdown: string): Block[] {
  const out: Block[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("# ")) out.push({ kind: "h1", text: line.slice(2).trim() });
    else if (line.startsWith("## ")) out.push({ kind: "h2", text: line.slice(3).trim() });
    else if (/^[-*] /.test(line)) out.push({ kind: "li", text: line.slice(2).trim() });
    else if (/^\*[^*].*[^*]\*$/.test(line)) out.push({ kind: "p", text: line.slice(1, -1) });
    else out.push({ kind: "p", text: line });
  }
  return out;
}

/** The **bold** runs of one line, in order. */
export function splitBold(text: string): { text: string; bold: boolean }[] {
  const parts: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), bold: false });
    parts.push({ text: match[1], bold: true });
    last = re.lastIndex;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
}
