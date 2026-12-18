// Pay rules, pure: the pay cuts the policy makes from a month of attendance, loan instalments, and the payslip that
// puts the payroll file and HR's pay items together.
import type { HrCutResult, HrLoan, HrMonthAttendance, HrPayCutPolicy, HrPayItem, HrPayslip, HrRecurring, HrRecurringDoc } from "@/lib/types";

const money = (n: number) => Math.round(n);

/** Month index, so instalments can be counted between two YYYY-MM values. */
const monthNo = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;

/**
 * The cut the policy makes for one person-month. `counts` are the days to charge (from the month sheet, or from the
 * payroll file when nothing was recorded). The daily rate is gross over the divisor; the total never passes the cap.
 */
export function policyCut(
  gross: number,
  counts: { late: number; half: number; absent: number; leave_unpaid: number },
  p: HrPayCutPolicy,
): HrCutResult {
  const daily = p.divisor > 0 ? gross / p.divisor : 0;
  const lateGroups = p.lates_per_cut > 0 ? Math.floor(counts.late / p.lates_per_cut) : 0;
  const raw: { label: string; days: number }[] = [
    { label: `${counts.late} late ${counts.late === 1 ? "day" : "days"}${p.lates_per_cut > 0 ? `, every ${p.lates_per_cut} costs ${p.late_cut_days} day` : ""}`, days: lateGroups * p.late_cut_days },
    { label: `${counts.half} half ${counts.half === 1 ? "day" : "days"}`, days: counts.half * p.half_day_cut_days },
    { label: `${counts.absent} absent ${counts.absent === 1 ? "day" : "days"}`, days: counts.absent * p.absent_cut_days },
    { label: `${counts.leave_unpaid} unpaid leave ${counts.leave_unpaid === 1 ? "day" : "days"}`, days: counts.leave_unpaid * p.unpaid_leave_cut_days },
  ].filter((l) => l.days > 0);
  const days = raw.reduce((s, l) => s + l.days, 0);
  let amount = daily * days;
  const cap = (gross * p.max_cut_pct) / 100;
  const capped = p.max_cut_pct > 0 && amount > cap;
  if (capped) amount = cap;
  return {
    daily: money(daily),
    lines: raw.map((l) => ({ label: l.label, days: l.days, amount: money(daily * l.days) })),
    days,
    amount: money(amount),
    capped,
  };
}

/** The counts to charge: the month sheet when anything was recorded, else the payroll file's own late and absent days. */
export function chargeableCounts(att: HrMonthAttendance | null, file: { att_days_late: number; absent_days: number } | null) {
  if (att?.recorded || (att && (att.leave_unpaid || att.absent))) {
    return { late: att.late, half: att.half, absent: att.absent, leave_unpaid: att.leave_unpaid, from: "the month sheet" as const };
  }
  if (file) return { late: file.att_days_late || 0, half: 0, absent: file.absent_days || 0, leave_unpaid: att?.leave_unpaid || 0, from: "the payroll file" as const };
  return { late: 0, half: 0, absent: 0, leave_unpaid: att?.leave_unpaid || 0, from: "the month sheet" as const };
}

/** What a loan or advance takes in `period` (YYYY-MM), what was taken before, and what is still owed after it. */
export function loanState(l: HrLoan, period: string): { due: number; paid_before: number; left: number; done: boolean } {
  const n = monthNo(period) - monthNo(l.start);
  const lastIdx = l.stop ? monthNo(l.stop) - monthNo(l.start) : Infinity;
  const months = Math.max(0, Math.min(n, lastIdx + 1));
  const paidBefore = Math.min(l.total, months * l.instalment);
  const due = n >= 0 && n <= lastIdx ? Math.max(0, Math.min(l.instalment, l.total - paidBefore)) : 0;
  const left = Math.max(0, l.total - paidBefore - due);
  return { due, paid_before: paidBefore, left, done: n > lastIdx || left <= 0 };
}

/** The pay items that come from the repeating list and the loans for one person and cycle. */
export function standingItems(doc: HrRecurringDoc, employeeId: string, period: string): HrPayItem[] {
  const out: HrPayItem[] = [];
  for (const r of doc.items as HrRecurring[]) {
    if (r.employee_id !== employeeId || period < r.from || (r.to && period > r.to)) continue;
    out.push({ id: `rec-${r.id}`, employee_id: employeeId, kind: r.kind, type: r.type, amount: r.amount, note: r.note || "Repeats monthly", by: r.by, at: r.at });
  }
  for (const l of doc.loans) {
    if (l.employee_id !== employeeId) continue;
    const s = loanState(l, period);
    if (s.due > 0) out.push({ id: `loan-${l.id}`, employee_id: employeeId, kind: "cut", type: l.kind === "loan" ? "Loan instalment" : "Advance recovery", amount: s.due, note: l.note || `${l.kind === "loan" ? "Loan" : "Advance"} of Rs ${l.total}`, by: l.by, at: l.at });
  }
  return out;
}

export function payslip(
  period: string,
  employeeId: string,
  file: HrPayslip["file"],
  monthItems: HrPayItem[],
  standing: HrPayItem[],
): HrPayslip {
  const mine = [...monthItems.filter((i) => i.employee_id === employeeId), ...standing];
  const adds = mine.filter((i) => i.kind === "add");
  const cuts = mine.filter((i) => i.kind === "cut");
  const add_total = adds.reduce((s, i) => s + i.amount, 0);
  const cut_total = cuts.reduce((s, i) => s + i.amount, 0);
  return { period, employee_id: employeeId, file, adds, cuts, add_total, cut_total, net: file ? file.net + add_total - cut_total : null };
}
