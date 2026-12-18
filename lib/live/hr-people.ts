// HR people, read side: who an employee ID is, and a whole month worked out for everyone (attendance from marks,
// check-ins and approved leave; the cut the pay-cut policy makes; the policy cuts already applied). Server-only.
import type { HrCutResult, HrEmployee, HrMonthAttendance, HrPayItem, HrRow } from "@/lib/types";
import { dbSelect, eq } from "@/lib/api/db";
import { monthAttendance } from "@/lib/hr/attendance";
import { chargeableCounts, policyCut } from "@/lib/hr/pay";
import { pktToday } from "@/lib/hr/leave";
import { getHr } from "@/lib/live/hr";
import { getHrLeavers } from "@/lib/live/hr-leavers";
import { getAttDoc, getFiles, getLeaveDoc, getPayDoc, getPolicy } from "@/lib/live/hr-docs";
import { attendanceOfMonth } from "@/lib/services/staff-attendance";

/** Who this ID is: their row on the latest payroll, or the record kept when HR marked them as left. */
export async function employeeOf(id: string): Promise<{ e: HrEmployee; left: boolean } | null> {
  const key = id.trim();
  if (!key) return null;
  const hr = await getHr();
  const now = hr.ok ? hr.data.employees.find((x) => String(x.id).trim() === key) : undefined;
  if (now) return { e: now, left: false };
  const gone = (await getHrLeavers()).rows[key];
  return gone ? { e: gone.record, left: true } : null;
}

/** The staff on a payroll cycle (any stored month). Empty when the month is not stored. */
export async function cycleEmployees(period: string): Promise<HrEmployee[]> {
  const hr = await getHr();
  if (hr.ok && hr.period === period) return hr.data.employees;
  const rows = await dbSelect<HrRow>("app_hr_payroll", `select=period,doc&period=${eq(period)}&limit=1`);
  return rows[0]?.doc?.employees || [];
}

export type MonthRow = {
  e: HrEmployee;
  att: HrMonthAttendance;
  counts: { late: number; half: number; absent: number; leave_unpaid: number; from: "the month sheet" | "the payroll file" };
  cut: HrCutResult;
  /** policy cuts already posted to the month's pay items for this person */
  applied: HrPayItem[];
};

/** Every person on the cycle, their month sheet and the policy cut. `only` limits it to some employee IDs. */
export async function computeMonth(period: string, only?: string[]): Promise<{ rows: MonthRow[]; checkinsReady: boolean; fromLatest: boolean }> {
  const today = pktToday();
  const [employeesRead, policy, marks, leaveDoc, checkins, pay, files] = await Promise.all([
    cycleEmployees(period),
    getPolicy(),
    getAttDoc(period),
    getLeaveDoc(period.slice(0, 4)),
    attendanceOfMonth(period),
    getPayDoc(period),
    getFiles(),
  ]);
  // a month with no stored payroll cycle (the current one) uses the latest cycle's people and pay
  let employees = employeesRead;
  let fromLatest = false;
  if (!employees.length) {
    const hr = await getHr();
    if (hr.ok) {
      employees = hr.data.employees;
      fromLatest = true;
    }
  }
  const byEmployee = new Map<string, typeof checkins.rows>();
  for (const r of checkins.rows) if (r.employee_id) byEmployee.set(r.employee_id, [...(byEmployee.get(r.employee_id) || []), r]);
  const list = only ? employees.filter((e) => only.includes(String(e.id).trim())) : employees;
  const rows = list.map((e): MonthRow => {
    const id = String(e.id).trim();
    const att = monthAttendance({
      month: period,
      employeeId: id,
      policy,
      marks,
      rows: byEmployee.get(id) || [],
      leave: leaveDoc.requests.filter((r) => r.employee_id === id),
      shiftStart: files[id]?.shift_start,
      today,
    });
    // a month with no payroll file of its own must not borrow the latest file's late and absent days
    const counts = chargeableCounts(att, fromLatest ? null : e);
    const cut = policyCut(e.gross || 0, counts, policy.pay_cut);
    return { e, att, counts, cut, applied: pay.items.filter((i) => i.employee_id === id && i.source === "policy") };
  });
  return { rows, checkinsReady: checkins.ready, fromLatest };
}
