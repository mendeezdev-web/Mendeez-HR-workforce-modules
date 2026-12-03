// Calendar helpers shared by the live feeds and pages. Dates are YYYY-MM-DD strings. "Today" is Pakistan time (UTC+5),
// the business day the shops run on.

/** Today's date in Pakistan time, as YYYY-MM-DD. */
export function pktToday(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

/** The date `days` after `iso` (before it, when `days` is negative). */
export function addDays(iso: string, days: number): string {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The first day of the month `shift` months from `iso` (0 = this month, -1 = last month). */
export function monthStart(iso: string, shift: number): string {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + shift, 1);
  return date.toISOString().slice(0, 10);
}

/** True for a YYYY-MM-DD string. */
export function isDay(value?: string): boolean {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
