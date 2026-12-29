// The two shop cash alerts, kept apart: a Daily Sales Report nobody punched in GTech, and cash nobody deposited. They
// used to be one figure worked out from the reports, so a shop that banked its cash and skipped the report looked as if
// it held the money. The deposits here are the ones recorded in the dashboard. Pure.
import { DEPOSIT_RED_DAYS, DEPOSIT_RED_PKR, DSR_AMBER_DAYS, DSR_RED_DAYS } from "@/lib/constants";
import type { CashAlert } from "@/lib/types";

type Day = { date: string; net: number; filed: boolean };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 864e5);

/** Sales days since the last Daily Sales Report. A day without sales needs no report. */
export function dsrAlert(days: Day[]): CashAlert["dsr"] {
  const last = days.filter((day) => day.filed).map((day) => day.date).sort().pop() || "";
  const n = days.filter((day) => day.net > 0 && !day.filed && day.date > last).length;
  return { days: n, last, level: n >= DSR_RED_DAYS ? "red" : n >= DSR_AMBER_DAYS ? "amber" : "green" };
}

/**
 * Cash still to deposit, from the netted open days (openDeposits). The newest full day is left out: its cash goes to the
 * bank the next working day, so it is not late yet.
 */
export function depositAlert(open: { date: string; still: number }[], latestDay: string, today: string): NonNullable<CashAlert["deposit"]> {
  const late = open.filter((day) => day.date < latestDay);
  const oldest = late.map((day) => day.date).sort()[0] || "";
  const amount = late.reduce((sum, day) => sum + day.still, 0);
  return { amount, days: late.length, oldest, level: !late.length ? "green" : amount >= DEPOSIT_RED_PKR && daysBetween(oldest, today) >= DEPOSIT_RED_DAYS ? "red" : "amber" };
}

/** All shops together, for the finance control cards. Shops with no first count yet are left out of the cash figures. */
export function alertTotals(alerts: CashAlert[]) {
  const counted = alerts.filter((a) => a.deposit);
  const due = counted.reduce((sum, a) => sum + a.month.due, 0);
  const unbanked = counted.reduce((sum, a) => sum + a.month.open, 0);
  const behind = alerts.filter((a) => a.dsr.days > 0).sort((a, b) => b.dsr.days - a.dsr.days);
  return {
    dsr: { shops: behind.length, worst: behind[0]?.dsr.days ?? 0, names: behind.map((a) => `${a.name} ${a.dsr.days}`) },
    cash: {
      cash_collected: due,
      banked: due - unbanked,
      unbanked,
      deposit_pct: due > 0 ? Math.round((1000 * (due - unbanked)) / due) / 10 : 0,
      float_now: counted.reduce((sum, a) => sum + (a.deposit?.amount || 0), 0),
      stores_reporting: counted.filter((a) => (a.deposit?.amount || 0) > 0).length,
    },
  };
}
