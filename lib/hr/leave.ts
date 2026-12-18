// Leave rules, pure: which days a request uses, what balance a person has, and whether a request may be made.
// No storage here (see lib/live/hr-docs.ts and lib/actions/hr-people.ts).
import type { HrLeaveBalance, HrLeaveDoc, HrLeaveRequest, HrLeaveType, HrPolicy } from "@/lib/types";

const DAY_MS = 86_400_000;

export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

/** Pakistan date, YYYY-MM-DD. */
export function pktToday(now = Date.now()): string {
  return new Date(now + 5 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
}

export function weekday(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

/** A day that is neither a weekly off day nor a listed holiday. */
export function isWorkingDay(day: string, policy: Pick<HrPolicy, "week_off" | "holidays">): boolean {
  return !policy.week_off.includes(weekday(day)) && !policy.holidays.some((h) => h.date === day);
}

/** The working days between two dates, both included. */
export function workingDates(from: string, to: string, policy: Pick<HrPolicy, "week_off" | "holidays">): string[] {
  const out: string[] = [];
  if (!isDay(from) || !isDay(to) || to < from || daysBetween(from, to) > 400) return out;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d, policy)) out.push(d);
  return out;
}

/** Days a request uses: working days only, 0.5 for a half day on a single working day. */
export function countLeaveDays(from: string, to: string, half: "" | "am" | "pm", policy: Pick<HrPolicy, "week_off" | "holidays">): number {
  const n = workingDates(from, to, policy).length;
  if (half && from === to) return n ? 0.5 : 0;
  return n;
}

/** Days of `type` a person gets in `year`: the yearly number, in proportion to the months left for someone who joined that year. */
export function entitlement(type: HrLeaveType, year: number, joined: string | null | undefined): number {
  if (!type.days) return 0;
  const m = joined?.match(/^(\d{4})-(\d{2})/);
  if (type.prorate && m && Number(m[1]) === year) {
    const monthsLeft = 12 - (Number(m[2]) - 1);
    return Math.round(((type.days * monthsLeft) / 12) * 2) / 2;
  }
  return type.days;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** One person's balance for each leave type that has days, from the year's document. */
export function balances(doc: HrLeaveDoc, employeeId: string, year: number, joined: string | null | undefined, policy: HrPolicy): HrLeaveBalance[] {
  const mine = doc.requests.filter((r) => r.employee_id === employeeId);
  return policy.leave_types
    .filter((t) => t.paid && t.days > 0)
    .map((type) => {
      const entitled = entitlement(type, year, joined);
      const granted = doc.grants.filter((g) => g.employee_id === employeeId && g.type === type.id).reduce((s, g) => s + g.days, 0);
      const used = mine.filter((r) => r.type === type.id && r.status === "approved").reduce((s, r) => s + r.days, 0);
      const pending = mine.filter((r) => r.type === type.id && r.status === "pending").reduce((s, r) => s + r.days, 0);
      return { type, entitled, granted, used: round1(used), pending: round1(pending), left: round1(entitled + granted - used) };
    });
}

export type LeaveInput = { type: string; from: string; to: string; half: string; reason: string };

export type LeaveCheck = { ok: true; days: number; type: HrLeaveType; half: "" | "am" | "pm" } | { ok: false; error: string };

/**
 * Whether a request may be made. `self` is a person asking for themselves: they also face the notice, back-date,
 * balance and reason rules. HR adding a request for someone skips those (still no overlap, no empty range).
 */
export function checkLeave(
  input: LeaveInput,
  ctx: { policy: HrPolicy; doc: HrLeaveDoc; employeeId: string; joined?: string | null; today: string; self: boolean; ignoreId?: string },
): LeaveCheck {
  const { policy, doc, employeeId, today, self } = ctx;
  const type = policy.leave_types.find((t) => t.id === input.type);
  if (!type) return { ok: false, error: "Pick a leave type." };
  if (!isDay(input.from) || !isDay(input.to)) return { ok: false, error: "Give the first and the last day." };
  if (input.to < input.from) return { ok: false, error: "The last day is before the first day." };
  if (input.from.slice(0, 4) !== input.to.slice(0, 4)) return { ok: false, error: "A request cannot run over New Year. Ask for each year separately." };
  if (daysBetween(input.from, input.to) > 120) return { ok: false, error: "That is too long for one request." };
  const half: "" | "am" | "pm" = input.half === "am" || input.half === "pm" ? input.half : "";
  if (half && (!type.half_ok || input.from !== input.to)) return { ok: false, error: type.half_ok ? "A half day is for a single day." : `${type.name} cannot be taken in half days.` };
  const days = countLeaveDays(input.from, input.to, half, policy);
  if (days <= 0) return { ok: false, error: "Those days are all off days or holidays, so no leave is needed." };

  const clash = doc.requests.find(
    (r) => r.id !== ctx.ignoreId && r.employee_id === employeeId && (r.status === "pending" || r.status === "approved") && r.from <= input.to && r.to >= input.from,
  );
  if (clash) {
    // two half days on the same day (am and pm) are fine
    const bothHalf = clash.half && half && clash.from === clash.to && input.from === input.to && clash.half !== half;
    if (!bothHalf) return { ok: false, error: `That overlaps ${clash.from === clash.to ? clash.from : `${clash.from} to ${clash.to}`}, which is already ${clash.status === "approved" ? "approved" : "waiting for HR"}.` };
  }

  if (self) {
    if (input.reason.trim().length < 3) return { ok: false, error: "Write the reason in a few words." };
    if (input.from < addDays(today, -policy.backdate_days)) return { ok: false, error: `Leave can be asked for at most ${policy.backdate_days} days back. Ask HR to add it.` };
    if (type.notice_days && daysBetween(today, input.from) < type.notice_days) return { ok: false, error: `${type.name} needs ${type.notice_days} day${type.notice_days === 1 ? "" : "s"} notice.` };
    if (type.max_run && days > type.max_run) return { ok: false, error: `${type.name} is at most ${type.max_run} day${type.max_run === 1 ? "" : "s"} at a time.` };
    if (type.paid && type.days > 0) {
      const b = balances(doc, employeeId, Number(input.from.slice(0, 4)), ctx.joined, policy).find((x) => x.type.id === type.id);
      const free = b ? round1(b.left - b.pending) : 0;
      if (days > free) {
        return { ok: false, error: `You have ${Math.max(0, free)} day${free === 1 ? "" : "s"} of ${type.name.toLowerCase()} left${b && b.pending ? ` after the ${b.pending} already waiting` : ""}. Ask for fewer days, another type, or unpaid leave.` };
      }
    }
  }
  return { ok: true, days, type, half };
}

/** The working dates an approved request covers, with the half day flag, for the attendance sheet. */
export function leaveDates(r: HrLeaveRequest, policy: Pick<HrPolicy, "week_off" | "holidays">): { day: string; half: boolean }[] {
  return workingDates(r.from, r.to, policy).map((day) => ({ day, half: !!r.half && r.from === r.to }));
}

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
