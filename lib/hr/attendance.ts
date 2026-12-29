// One person's month, pure: each day as present, late, half day, absent, on leave, or no record, from what HR marked
// by hand, the phone check-ins, and approved leave. A day with nothing is "no record", never "absent": HR decides.
import type { AttendanceRow, HrAttDoc, HrDayLine, HrDayState, HrFile, HrLeaveRequest, HrMonthAttendance, HrPolicy } from "@/lib/types";
import { addDays, isWorkingDay, leaveDates } from "@/lib/hr/leave";

const hm = (s: string) => {
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 10 * 60;
};

/** Minutes past PKT midnight of an ISO instant. */
function pktMinutes(iso: string): number {
  const d = new Date(Date.parse(iso) + 5 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function monthDays(month: string): string[] {
  const out: string[] = [];
  const first = `${month}-01`;
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * `shiftStart` is the person's own start time from their HR file, else the policy's. `rows` are their phone check-ins
 * for the month; `leave` their approved requests; `today` stops later days being judged.
 */
export function monthAttendance(args: {
  month: string;
  employeeId: string;
  policy: HrPolicy;
  marks: HrAttDoc;
  rows: AttendanceRow[];
  leave: HrLeaveRequest[];
  shiftStart?: string;
  today: string;
}): HrMonthAttendance {
  const { month, employeeId, policy, marks, rows, leave, today } = args;
  const cut = policy.pay_cut;
  const start = hm(args.shiftStart || cut.shift_start);
  const leaveBy = new Map<string, { half: boolean; paid: boolean }>();
  for (const r of leave.filter((x) => x.status === "approved" && x.employee_id === employeeId)) {
    const paid = !!policy.leave_types.find((t) => t.id === r.type)?.paid;
    for (const d of leaveDates(r, policy)) leaveBy.set(d.day, { half: d.half, paid });
  }
  const firstIn = new Map<string, string>();
  for (const r of [...rows].sort((a, b) => a.at.localeCompare(b.at))) if (r.kind === "in" && !firstIn.has(r.day)) firstIn.set(r.day, r.at);

  const out: HrDayLine[] = [];
  const t = { working: 0, present: 0, late: 0, late_mins: 0, half: 0, absent: 0, leave_paid: 0, leave_unpaid: 0, none: 0 };
  let recorded = false;
  for (const day of monthDays(month)) {
    const holiday = policy.holidays.find((h) => h.date === day);
    if (holiday) { out.push({ day, state: "holiday", mins_late: 0, source: "calendar", note: holiday.name }); continue; }
    if (!isWorkingDay(day, policy)) { out.push({ day, state: "off", mins_late: 0, source: "calendar", note: "" }); continue; }
    t.working++;
    const mark = marks.marks[`${employeeId}|${day}`];
    const lv = leaveBy.get(day);
    let state: HrDayState = "none";
    let source: HrDayLine["source"] = "";
    let late = 0;
    let note = "";
    if (lv && !lv.half) {
      state = lv.paid ? "leave" : "leave-unpaid";
      source = "leave";
      if (lv.paid) t.leave_paid++; else t.leave_unpaid++;
    } else if (mark) {
      state = mark.status;
      source = "mark";
      late = mark.late_mins || 0;
      note = mark.note;
      recorded = true;
    } else if (firstIn.has(day)) {
      const mins = pktMinutes(firstIn.get(day)!) - start;
      source = "checkin";
      recorded = true;
      // however late, it is "late": a half day costs pay, so only HR's own mark makes one
      if (mins > cut.late_grace_mins) { state = "late"; late = mins; }
      else state = "present";
    } else if (day > today) {
      state = "future";
    } else if (day === today) {
      state = "none";
    }
    if (lv?.half) {
      // half the day is on leave; the rest of the day is whatever else says
      if (lv.paid) t.leave_paid += 0.5; else t.leave_unpaid += 0.5;
      if (state === "none" || state === "future") state = "present";
      source = source || "leave";
      note = note || "half day leave";
    }
    if (state === "present") t.present++;
    else if (state === "late") { t.late++; t.late_mins += late; t.present++; }
    else if (state === "half") { t.half++; t.late_mins += late; }
    else if (state === "absent") t.absent++;
    else if (state === "wfh") t.present++;
    else if (state === "none" && day < today) t.none++;
    out.push({ day, state, mins_late: late, source, note });
  }
  return { days: out, working_days: t.working, present: t.present, late: t.late, late_mins: t.late_mins, half: t.half, absent: t.absent, leave_paid: t.leave_paid, leave_unpaid: t.leave_unpaid, none: t.none, recorded };
}

/** One late check-in, as HR's evidence. `very` = past the policy's "very late" time. */
export type LateCheckIn = { email: string; employee_id: string; day: string; at: string; shift: string; mins: number; very: boolean; place: string; row: AttendanceRow };

/** Each person's first check-in of a working day that came after the shift start and the grace, newest first. It changes nothing. */
export function lateCheckIns(rows: AttendanceRow[], policy: HrPolicy, files: Record<string, HrFile>, leave: HrLeaveRequest[]): LateCheckIn[] {
  const onLeave = new Set(leave.filter((r) => r.status === "approved" && r.half !== "pm").flatMap((r) => leaveDates(r, policy).map((d) => `${r.employee_id}|${d.day}`)));
  const first = new Map<string, AttendanceRow>();
  for (const r of [...rows].sort((a, b) => a.at.localeCompare(b.at))) if (r.kind === "in" && !first.has(`${r.email}|${r.day}`)) first.set(`${r.email}|${r.day}`, r);
  return [...first.values()]
    .flatMap((r) => {
      const id = r.employee_id?.trim() || "";
      const shift = files[id]?.shift_start || policy.pay_cut.shift_start;
      const mins = pktMinutes(r.at) - hm(shift);
      if (mins <= policy.pay_cut.late_grace_mins || !isWorkingDay(r.day, policy) || (id && onLeave.has(`${id}|${r.day}`))) return [];
      return [{ email: r.email, employee_id: id, day: r.day, at: r.at, shift, mins, very: mins > policy.pay_cut.half_day_after_mins, place: r.place_name || r.place, row: r }];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
