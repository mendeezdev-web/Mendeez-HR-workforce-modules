/**
 * Pure sums for the outlet reports page, ported from the old app's Reports block
 * (finance-dashboard api/retail/reports.js part=hourly and lib/retailreports.js).
 */

export const SLOTS = [14, 16, 18, 20, 24] as const;

type HourSales = { h: number; s: number };

/** sales rung before the given hour (24 = the whole day) */
export function salesBefore(rows: HourSales[] | undefined, slot: number) {
  return (rows || []).reduce((sum, row) => (row.h < slot ? sum + row.s : sum), 0);
}

/**
 * The shop's normal share of the day by each slot: the average over its past same weekdays
 * that had sales, rounded to 3 decimals as the old app did. Days with no sales are skipped.
 */
export function slotCurve(pastDays: (HourSales[] | undefined)[]) {
  const shares = SLOTS.map(() => 0);
  let curveDays = 0;
  for (const rows of pastDays) {
    const total = salesBefore(rows, 24);
    if (total <= 0) continue;
    curveDays += 1;
    SLOTS.forEach((slot, index) => {
      shares[index] += salesBefore(rows, slot) / total;
    });
  }
  const curve = SLOTS.map((_, index) => (curveDays ? +(shares[index] / curveDays).toFixed(3) : null));
  return { curve, curveDays };
}

/**
 * The hour of the day the figures reach, as the old app read it: when the data stamp ("YYYY-MM-DD HH:MM",
 * the last bill in the data) falls on that day, its hour; otherwise a past day is complete and a
 * future day has not started. So a slot (Close included) stays pending until the data has passed it.
 */
export function reachedHour(date: string, today: string, asOf: string) {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(asOf) && asOf.slice(0, 10) === date) return +asOf.slice(11, 13) + +asOf.slice(14, 16) / 60;
  return date < today ? 99 : 0;
}

export type HourlySlot = { slot: number; reached: boolean; target: number | null; actual: number; gain: number; diff: number | null };

/**
 * Each slot: target = day target x the shop's share of the day by that hour (close = the whole
 * day target); actual = sales rung before that hour; gain = sales inside the slot; diff = actual - target.
 * A slot whose hour has not come yet is not reached: no actual, no diff.
 * Achievement and remaining use the last reached slot's actual.
 */
export function hourlySlots(dayTarget: number | null, curve: (number | null)[], rows: HourSales[] | undefined, asOfHour: number) {
  let closing = 0;
  const slots: HourlySlot[] = SLOTS.map((slot, index) => {
    const reached = asOfHour >= (slot === 24 ? 23.99 : slot);
    const actual = salesBefore(rows, slot);
    const share = slot === 24 ? 1 : curve[index];
    const target = dayTarget != null && share != null ? dayTarget * share : null;
    const gain = actual - (index ? salesBefore(rows, SLOTS[index - 1]) : 0);
    if (reached) closing = actual;
    return { slot, reached, target, actual, gain, diff: reached && target != null ? actual - target : null };
  });
  return {
    slots,
    ach: dayTarget ? (closing / dayTarget) * 100 : null,
    remaining: dayTarget == null ? null : Math.max(0, dayTarget - closing),
  };
}

/** the month target spread over the month by the shop's weekday weights, rounded to the rupee */
export function dayTargetFor(monthTarget: number, weights: number[], date: string) {
  if (!monthTarget) return null;
  const year = +date.slice(0, 4);
  const month = +date.slice(5, 7);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let total = 0;
  for (let day = 1; day <= last; day++) total += weights[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  if (total <= 0) return null;
  return Math.round((monthTarget * weights[new Date(date + "T00:00:00Z").getUTCDay()]) / total);
}

/** percent change; blank when either side is missing or the comparison is zero */
export function growthPct(now: number | null, then: number | null) {
  if (now == null || then == null || !then) return null;
  return ((now - then) / Math.abs(then)) * 100;
}

export type DayTotals = { s: number; b: number; pu: number; fu: number };

/** day-wise metrics: ATV = sales / bills, UPT = paid units / bills, and UPT with the free pieces added */
export function dayMetrics(row: DayTotals) {
  return {
    sales: row.s,
    bills: row.b,
    paid: row.pu,
    free: row.fu,
    atv: row.b ? row.s / row.b : null,
    upt: row.b ? row.pu / row.b : null,
    uptFree: row.b && row.pu ? (row.pu + row.fu) / row.b : null,
  };
}

/** sales per staff member per day, on the days that had sales */
export function perStaffPerDay(sales: number, staff: number | null, days: number) {
  return staff && days ? sales / staff / days : null;
}
