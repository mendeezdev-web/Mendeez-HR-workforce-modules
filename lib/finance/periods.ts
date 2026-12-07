// Reporting periods for the finance sales screens, on the Karachi calendar (PKT, UTC+5).
// Same windows as the old finance page (finance-dashboard/tools/refresh_extended.ps1): every period ends yesterday,
// except "last month", which is the whole previous calendar month. Pure functions.

export const PERIOD_KEYS = ["yesterday", "last7", "last30", "last90", "mtd", "lm"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  last90: "Last 90 days",
  mtd: "Month to date",
  lm: "Last month",
};

export type Period = { key: PeriodKey; label: string; start: string; end: string; empty: boolean };

export function isPeriodKey(value: unknown): value is PeriodKey {
  return typeof value === "string" && (PERIOD_KEYS as readonly string[]).includes(value);
}

/** Today's date in Karachi as YYYY-MM-DD. */
export function pktToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The first and last day of a period. `empty` is true when the period has no finished day yet (month to date on the 1st). */
export function periodRange(key: PeriodKey, now: Date = new Date()): Period {
  const today = pktToday(now);
  const yesterday = addDays(today, -1);
  const monthStart = `${today.slice(0, 7)}-01`;
  let start = yesterday;
  let end = yesterday;
  if (key === "last7") start = addDays(today, -7);
  else if (key === "last30") start = addDays(today, -30);
  else if (key === "last90") start = addDays(today, -90);
  else if (key === "mtd") start = monthStart;
  else if (key === "lm") {
    end = addDays(monthStart, -1);
    start = `${end.slice(0, 7)}-01`;
  }
  return { key, label: PERIOD_LABELS[key], start, end, empty: start > end };
}
