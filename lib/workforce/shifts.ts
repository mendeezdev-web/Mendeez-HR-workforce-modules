// Shifts and the automatic attendance that follows from them, pure: no database and no clock of its own, so the tests
// can run every case. Times are Pakistan time (UTC+5, no summer time).
//
// A person is signed in by the system the first time their phone is seen at their own place during their shift (or up to
// `early_mins` before it), and signed out when the shift ends. Nobody presses anything. A shift that passed without the
// phone being seen is "not seen", never "absent": the app only sees a phone while it is open, so HR decides.
import type { WfDayState, WfSettings, WfShift, WfShiftPhase } from "@/lib/types";

const PKT_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

/** Minutes past midnight of "HH:MM", or null when it is not a time. */
export function minutesOf(hhmm: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "9:5" is not a time; "09:05" and "9:05" are, and come back as "09:05". */
export function cleanTime(hhmm: string): string {
  const mins = minutesOf(hhmm);
  return mins === null ? "" : `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

/** The Pakistan date (YYYY-MM-DD) of an instant. */
export function pktDayOf(ms: number): string {
  return new Date(ms + PKT_MS).toISOString().slice(0, 10);
}

/** The instant a Pakistan day begins. */
export function dayStartMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - PKT_MS;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** How long the shift runs, in minutes. An end at or before the start is the next day. 0 for a shift with a bad time. */
export function shiftMinutes(s: Pick<WfShift, "start" | "end">): number {
  const a = minutesOf(s.start);
  const b = minutesOf(s.end);
  if (a === null || b === null) return 0;
  return b > a ? b - a : b + 1440 - a;
}

/** True when the shift begins on this day of the week. */
export function worksOn(s: Pick<WfShift, "days">, day: string): boolean {
  return s.days.includes(weekdayOf(day));
}

/** When the shift that begins on `day` starts and ends. */
export function shiftWindow(s: Pick<WfShift, "start" | "end">, day: string): { startMs: number; endMs: number } {
  const startMs = dayStartMs(day) + (minutesOf(s.start) ?? 0) * MIN_MS;
  return { startMs, endMs: startMs + shiftMinutes(s) * MIN_MS };
}

/** The shift of one employee: their own, else the company's default. null when neither is set, or it was switched off. */
export function shiftOf(settings: Pick<WfSettings, "shifts" | "assign" | "default_shift">, employeeId: string): WfShift | null {
  const id = settings.assign[employeeId] || settings.default_shift;
  const shift = id ? settings.shifts.find((s) => s.id === id) : undefined;
  return shift && shift.active && shiftMinutes(shift) > 0 ? shift : null;
}

export type ShiftMoment = { phase: WfShiftPhase; day: string; startMs: number; endMs: number };

/**
 * Where `nowMs` falls against a person's shift. `day` is the day the shift in question began: at 01:00 on a night shift
 * that is yesterday. "early" is the run-up in which a sign-in already counts; location is asked for in "early" and "on"
 * and at no other time.
 */
export function shiftMoment(shift: WfShift | null, nowMs: number, earlyMins: number): ShiftMoment {
  const today = pktDayOf(nowMs);
  if (!shift) return { phase: "off", day: today, startMs: 0, endMs: 0 };
  for (const day of [addDays(today, -1), today]) {
    if (!worksOn(shift, day)) continue;
    const w = shiftWindow(shift, day);
    if (nowMs >= w.startMs && nowMs < w.endMs) return { phase: "on", day, ...w };
    if (nowMs >= w.startMs - earlyMins * MIN_MS && nowMs < w.startMs) return { phase: "early", day, ...w };
  }
  if (!worksOn(shift, today)) return { phase: "off", day: today, startMs: 0, endMs: 0 };
  const w = shiftWindow(shift, today);
  return { phase: nowMs < w.startMs ? "before" : "after", day: today, ...w };
}

export type DayVerdict = {
  state: WfDayState;
  /** the automatic sign-in, or null */
  inMs: number | null;
  /** the automatic sign-out: the end of the shift, once it has passed and the person had signed in */
  outMs: number | null;
  lateMins: number;
};

/**
 * One person's day. `seenMs` are the moments their phone was seen at their place, and their fingerprint check-ins: the
 * earliest one inside the shift (or its run-up) is the sign-in. Leave and holidays come first, so a person on leave who
 * opens the app is still on leave.
 */
export function dayVerdict(args: {
  shift: WfShift | null;
  day: string;
  nowMs: number;
  seenMs: number[];
  earlyMins: number;
  onLeave?: boolean;
  holiday?: boolean;
}): DayVerdict {
  const none = { inMs: null, outMs: null, lateMins: 0 };
  if (!args.shift) return { state: "no_shift", ...none };
  if (args.holiday) return { state: "holiday", ...none };
  if (!worksOn(args.shift, args.day)) return { state: "off", ...none };
  if (args.onLeave) return { state: "leave", ...none };
  const { startMs, endMs } = shiftWindow(args.shift, args.day);
  const inMs = args.seenMs.filter((t) => t >= startMs - args.earlyMins * MIN_MS && t < endMs).sort((a, b) => a - b)[0] ?? null;
  if (inMs === null) {
    return { state: args.nowMs < startMs ? "upcoming" : args.nowMs < endMs ? "waiting" : "not_seen", ...none };
  }
  const lateMins = Math.max(0, Math.floor((inMs - startMs) / MIN_MS));
  const late = lateMins > args.shift.grace_mins;
  return { state: late ? "late" : "on_time", inMs, outMs: args.nowMs >= endMs ? endMs : null, lateMins: late ? lateMins : 0 };
}

/** The counts the overview and the attendance page show for one day. */
export function dayCounts(verdicts: DayVerdict[]) {
  const n = (s: WfDayState) => verdicts.filter((v) => v.state === s).length;
  return {
    expected: verdicts.filter((v) => !["no_shift", "off", "holiday", "leave"].includes(v.state)).length,
    signedIn: n("on_time") + n("late"),
    late: n("late"),
    waiting: n("waiting"),
    notSeen: n("not_seen"),
    upcoming: n("upcoming"),
    leave: n("leave"),
    off: n("off") + n("holiday"),
    noShift: n("no_shift"),
  };
}

/** "10:00 to 19:00", with "next day" on a night shift. */
export function shiftText(s: Pick<WfShift, "start" | "end">): string {
  const a = minutesOf(s.start);
  const b = minutesOf(s.end);
  return `${s.start} to ${s.end}${a !== null && b !== null && b <= a ? " next day" : ""}`;
}

/** A shift as it may be saved, or the reason it is refused. */
export function cleanShift(input: { id?: string; name: string; start: string; end: string; days: number[]; grace_mins: number; active?: boolean }): WfShift | string {
  const name = input.name.trim().slice(0, 40);
  const start = cleanTime(input.start);
  const end = cleanTime(input.end);
  const days = [...new Set(input.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!name) return "Give the shift a name.";
  if (!start || !end) return "Give the start and the end as HH:MM, for example 10:00.";
  if (start === end) return "The shift cannot start and end at the same time.";
  if (!days.length) return "Pick at least one day of the week.";
  const grace = Number.isFinite(input.grace_mins) ? Math.min(120, Math.max(0, Math.round(input.grace_mins))) : 0;
  const id = (input.id || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "shift";
  return { id, name, start, end, days, grace_mins: grace, active: input.active !== false };
}
