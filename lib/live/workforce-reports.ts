// The Workforce reports: one month as rows, for the Reports page and for its downloads. Server-only.
// Each report is a list of columns and a list of rows, so the page and the CSV always hold the same figures.
import { WF_PAY_STATUS_LABEL } from "@/lib/constants";
import { addDays, pktToday } from "@/lib/hr/leave";
import { payslip, standingItems } from "@/lib/hr/pay";
import { getPayDoc, getRecurring } from "@/lib/live/hr-docs";
import { cycleEmployees } from "@/lib/live/hr-people";
import { getPayrun, getReviews, getRoster, rangeBoard } from "@/lib/live/workforce";
import { listTasks } from "@/lib/records/tasks";
import { monthOf } from "@/lib/workforce/board";
import { shiftMonth } from "@/lib/workforce/meetings";
import { latestReviews, reviewScore, taskMonth, taskStats } from "@/lib/workforce/performance";

export const REPORT_KINDS = ["attendance", "performance", "payroll"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export type Report = { title: string; columns: string[]; rows: (string | number)[][]; note: string };

const none = (v: number | null) => (v == null ? "" : v);

/** Everyone's attendance in a month: days seen, on time, late, not seen, on leave. */
export async function attendanceReport(month: string, nowMs = Date.now()): Promise<Report> {
  const range = await rangeBoard(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1), undefined, nowMs);
  const rows = range.people.map((p) => {
    const m = monthOf(range.byPerson.get(p.id) || []);
    return [p.id, p.name, p.department, p.branch, p.shift?.name || "", m.worked, m.onTime, m.late, m.lateMins, m.notSeen, m.leave, none(m.seenRate)];
  });
  return {
    title: "Attendance",
    columns: ["Employee ID", "Name", "Department", "Branch", "Shift", "Days seen", "On time", "Late", "Late minutes", "Not seen", "On leave", "Seen, % of days due"],
    rows,
    note: range.ready ? "From each person's shift, their phone seen at their place, and their fingerprint check-ins. \"Not seen\" is not \"absent\"." : "The shift attendance tables are not in the database yet, so only fingerprint check-ins count.",
  };
}

/** Everyone's work in a month: tasks, finished, overdue, and the manager's score. */
export async function performanceReport(month: string, nowMs = Date.now()): Promise<Report> {
  const today = pktToday(nowMs);
  const [roster, tasks, reviewDoc] = await Promise.all([getRoster(), listTasks(), getReviews(month)]);
  const inMonth = tasks.filter((t) => taskMonth(t) === month);
  const reviews = latestReviews(reviewDoc.reviews);
  const rows = roster.people.map((p) => {
    const s = p.email ? taskStats(inMonth, p.email, today) : null;
    const r = reviews.get(p.id);
    return [p.id, p.name, p.department, s ? s.assigned : "", s ? s.completed : "", s ? s.pending : "", s ? s.overdue : "", s ? none(s.rate) : "", s ? none(s.on_time) : "", r ? none(reviewScore(r.scores, roster.settings.criteria)) : ""];
  });
  return {
    title: "Performance",
    columns: ["Employee ID", "Name", "Department", "Tasks", "Finished", "Open", "Overdue", "Completion %", "On time %", "Manager score (of 5)"],
    rows,
    note: "A task counts in the month it is due. People without a login have no tasks.",
  };
}

/** A payroll month by person, with the payment status. With `amounts` false the money columns are left out. */
export async function payrollReport(period: string, amounts: boolean): Promise<Report> {
  const [employees, payDoc, standing, payrun] = await Promise.all([cycleEmployees(period), getPayDoc(period), getRecurring(), getPayrun(period)]);
  const rows = employees.map((e) => {
    const id = String(e.id).trim();
    const slip = payslip(period, id, { gross: e.gross, net: e.net, penalty: e.penalty, loan: e.loan, advance: e.advance, ot_amount: e.ot_amount }, payDoc.items, standingItems(standing, id, period));
    const st = payrun.rows[id];
    const money = amounts ? [e.gross, e.ot_amount, slip.add_total, e.penalty + e.loan + e.advance + slip.cut_total, slip.net ?? ""] : [];
    return [id, e.name, e.department, ...money, st ? WF_PAY_STATUS_LABEL[st.status] : "No status", st?.paid_on || ""];
  });
  return {
    title: "Payroll",
    columns: ["Employee ID", "Name", "Department", ...(amounts ? ["Gross", "Overtime", "Added pay", "Deductions", "Net"] : []), "Status", "Paid on"],
    rows,
    note: "Amounts are the payroll file's, with the added pay and cuts from HR, Pay items.",
  };
}
