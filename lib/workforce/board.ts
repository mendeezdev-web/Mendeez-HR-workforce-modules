// The attendance board, pure: everyone's day worked out from what was seen of them. Two things count as a sighting at a
// person's place: their phone's location read there during the shift (app_wf_days), and their own fingerprint check-in
// (staff_attendance), which is only accepted at the place. Nothing here marks a person absent.
import type { AttendanceRow, HrLeaveRequest, HrPolicy, WfDay, WfPerson } from "@/lib/types";
import { type DayVerdict, dayVerdict } from "@/lib/workforce/shifts";

export type BoardLine = {
  person: WfPerson;
  day: string;
  verdict: DayVerdict;
  /** the last location reading of the day, and whether it was at the person's place; null when there was none */
  lastAtMs: number | null;
  lastInside: boolean | null;
  /** how many readings the day has, and how many of them were away from the place */
  pings: number;
  outside: number;
  /** a fingerprint check-in was part of the day */
  checkedIn: boolean;
};

type CheckIn = Pick<AttendanceRow, "employee_id" | "email" | "kind" | "at" | "day">;

/** The employee IDs on approved leave for the whole of `day`. A half day is not leave for the board: the person is still due in. */
export function onLeaveOn(requests: HrLeaveRequest[], day: string): Set<string> {
  return new Set(requests.filter((r) => r.status === "approved" && !r.half && r.from <= day && day <= r.to).map((r) => String(r.employee_id).trim()));
}

export const isHoliday = (policy: Pick<HrPolicy, "holidays">, day: string) => policy.holidays.some((h) => h.date === day);

/** One line a person for one day. `days` and `checkIns` may hold other days too: only the rows of `day` are used. */
export function boardFor(args: { people: WfPerson[]; day: string; nowMs: number; earlyMins: number; days: WfDay[]; checkIns: CheckIn[]; onLeave: Set<string>; holiday: boolean }): BoardLine[] {
  const rowOf = new Map(args.days.filter((d) => d.day === args.day).map((d) => [d.employee_id, d]));
  const insOf = new Map<string, number[]>();
  for (const c of args.checkIns) {
    if (c.kind !== "in" || c.day !== args.day) continue;
    for (const key of [c.employee_id ? `id:${String(c.employee_id).trim()}` : "", c.email ? `em:${c.email.toLowerCase()}` : ""]) {
      if (key) insOf.set(key, [...(insOf.get(key) || []), Date.parse(c.at)]);
    }
  }
  return args.people.map((person) => {
    const row = rowOf.get(person.id) || null;
    const checks = insOf.get(`id:${person.id}`) || (person.email ? insOf.get(`em:${person.email}`) : undefined) || [];
    const seenMs = [row?.first_in_at, row?.last_in_at].filter((v): v is string => !!v).map((v) => Date.parse(v)).concat(checks);
    return {
      person,
      day: args.day,
      verdict: dayVerdict({ shift: person.shift, day: args.day, nowMs: args.nowMs, seenMs, earlyMins: args.earlyMins, onLeave: args.onLeave.has(person.id), holiday: args.holiday }),
      lastAtMs: row?.last_at ? Date.parse(row.last_at) : null,
      lastInside: row ? row.last_inside : null,
      pings: row?.pings || 0,
      outside: row?.outside || 0,
      checkedIn: checks.length > 0,
    };
  });
}

export type PersonMonth = { worked: number; onTime: number; late: number; notSeen: number; leave: number; lateMins: number; /** on time and late, as a share of the days they were due */ seenRate: number | null };

/** One person's lines over a run of days, counted. Days still to come, days off and holidays are left out of the rate. */
export function monthOf(lines: BoardLine[]): PersonMonth {
  const n = (s: DayVerdict["state"]) => lines.filter((l) => l.verdict.state === s).length;
  const onTime = n("on_time");
  const late = n("late");
  const notSeen = n("not_seen");
  const due = onTime + late + notSeen;
  return {
    worked: onTime + late,
    onTime,
    late,
    notSeen,
    leave: n("leave"),
    lateMins: lines.reduce((sum, l) => sum + l.verdict.lateMins, 0),
    seenRate: due > 0 ? Math.round(((onTime + late) / due) * 100) : null,
  };
}
