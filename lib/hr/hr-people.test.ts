import { describe, expect, it } from "vitest";
import { DEFAULT_HR_POLICY } from "@/lib/constants";
import type { HrLeaveDoc, HrLoan } from "@/lib/types";
import { balances, checkLeave, countLeaveDays, entitlement } from "@/lib/hr/leave";
import { monthAttendance } from "@/lib/hr/attendance";
import { loanState, payslip, policyCut } from "@/lib/hr/pay";

const policy = { ...DEFAULT_HR_POLICY, holidays: [{ date: "2026-12-25", name: "Quaid day" }] };
const empty: HrLeaveDoc = { requests: [], grants: [] };

describe("leave days", () => {
  it("skips Sundays and holidays", () => {
    // Mon 21 Dec to Sat 26 Dec 2026, with the 25th a holiday: 21,22,23,24,26 = 5
    expect(countLeaveDays("2026-12-21", "2026-12-26", "", policy)).toBe(5);
    expect(countLeaveDays("2026-12-27", "2026-12-27", "", policy)).toBe(0); // a Sunday
  });
  it("counts a half day as 0.5 only on one day", () => {
    expect(countLeaveDays("2026-12-21", "2026-12-21", "am", policy)).toBe(0.5);
  });
});

describe("entitlement", () => {
  const annual = policy.leave_types[0];
  it("is the full number for an older joiner", () => expect(entitlement(annual, 2026, "2020-03-01")).toBe(14));
  it("is in proportion for someone who joined this year", () => expect(entitlement(annual, 2026, "2026-07-10")).toBe(7));
  it("is nothing for unpaid", () => expect(entitlement(policy.leave_types[3], 2026, null)).toBe(0));
});

describe("checkLeave", () => {
  const ctx = { policy, doc: empty, employeeId: "E1", joined: "2020-01-01", today: "2026-12-18", self: true };
  it("accepts a normal request", () => {
    const r = checkLeave({ type: "annual", from: "2026-12-22", to: "2026-12-23", half: "", reason: "family" }, ctx);
    expect(r).toMatchObject({ ok: true, days: 2 });
  });
  it("needs notice for annual leave", () => {
    const r = checkLeave({ type: "annual", from: "2026-12-19", to: "2026-12-19", half: "", reason: "family" }, ctx);
    expect(r.ok).toBe(false);
  });
  it("refuses more than the balance", () => {
    const doc: HrLeaveDoc = { requests: [], grants: [{ id: "g", employee_id: "E1", type: "sick", days: -7, note: "", by: "", at: "" }] };
    const r = checkLeave({ type: "sick", from: "2026-12-21", to: "2026-12-22", half: "", reason: "fever" }, { ...ctx, doc });
    expect(r.ok).toBe(false);
  });
  it("refuses an overlap with a waiting request", () => {
    const doc: HrLeaveDoc = {
      requests: [{ id: "r", employee_id: "E1", email: "", name: "", type: "casual", from: "2026-12-22", to: "2026-12-22", days: 1, half: "", reason: "", status: "pending", source: "self", by: "", at: "" }],
      grants: [],
    };
    expect(checkLeave({ type: "casual", from: "2026-12-22", to: "2026-12-22", half: "", reason: "again" }, { ...ctx, doc }).ok).toBe(false);
  });
  it("lets HR skip the balance and notice rules", () => {
    const r = checkLeave({ type: "annual", from: "2026-12-19", to: "2026-12-19", half: "", reason: "" }, { ...ctx, self: false });
    expect(r.ok).toBe(true);
  });
});

describe("balances", () => {
  it("subtracts approved days and keeps pending apart", () => {
    const doc: HrLeaveDoc = {
      requests: [
        { id: "a", employee_id: "E1", email: "", name: "", type: "annual", from: "2026-03-02", to: "2026-03-04", days: 3, half: "", reason: "", status: "approved", source: "self", by: "", at: "" },
        { id: "b", employee_id: "E1", email: "", name: "", type: "annual", from: "2026-05-04", to: "2026-05-04", days: 1, half: "", reason: "", status: "pending", source: "self", by: "", at: "" },
      ],
      grants: [{ id: "g", employee_id: "E1", type: "annual", days: 2, note: "", by: "", at: "" }],
    };
    const b = balances(doc, "E1", 2026, "2020-01-01", policy).find((x) => x.type.id === "annual")!;
    expect(b).toMatchObject({ entitled: 14, granted: 2, used: 3, pending: 1, left: 13 });
  });
});

describe("policyCut", () => {
  const p = policy.pay_cut;
  it("charges half days, absents and unpaid leave from the daily rate, and nothing for late days", () => {
    const r = policyCut(30_000, { late: 7, half: 1, absent: 2, leave_unpaid: 1 }, p);
    // daily 1000; 7 late days = 0; half = 0.5; absent 2; unpaid 1 => 3.5 days
    expect(r.daily).toBe(1000);
    expect(r.days).toBe(3.5);
    expect(r.amount).toBe(3500);
  });
  it("caps the total", () => {
    const r = policyCut(30_000, { late: 0, half: 0, absent: 20, leave_unpaid: 0 }, p);
    expect(r.amount).toBe(15_000);
    expect(r.capped).toBe(true);
  });
  it("is nothing for a clean month", () => expect(policyCut(30_000, { late: 2, half: 0, absent: 0, leave_unpaid: 0 }, p).amount).toBe(0));
});

describe("loans", () => {
  const loan: HrLoan = { id: "l", employee_id: "E1", kind: "loan", total: 10_000, instalment: 4_000, start: "2026-10", note: "", by: "", at: "" };
  it("takes the instalment each month and the rest at the end", () => {
    expect(loanState(loan, "2026-09").due).toBe(0);
    expect(loanState(loan, "2026-10").due).toBe(4000);
    expect(loanState(loan, "2026-11").due).toBe(4000);
    expect(loanState(loan, "2026-12")).toMatchObject({ due: 2000, left: 0, done: true });
    expect(loanState(loan, "2027-01").due).toBe(0);
  });
  it("stops early", () => {
    expect(loanState({ ...loan, stop: "2026-10" }, "2026-11").due).toBe(0);
  });
});

describe("payslip", () => {
  it("adds and cuts on top of the file net", () => {
    const item = (kind: "add" | "cut", amount: number) => ({ id: String(amount), employee_id: "E1", kind, type: "x", amount, note: "", by: "", at: "" });
    const s = payslip("2026-12", "E1", { gross: 30_000, net: 28_000, penalty: 0, loan: 0, advance: 0, ot_amount: 0 }, [item("add", 2000), item("cut", 500)], []);
    expect(s.net).toBe(29_500);
  });
  it("has no net when the person is not on the file", () => expect(payslip("2026-12", "E1", null, [], []).net).toBeNull());
});

describe("monthAttendance", () => {
  const base = { month: "2026-12", employeeId: "E1", policy, marks: { marks: {} }, leave: [], today: "2026-12-18" };
  const row = (day: string, hhmm: string) => ({ id: 1, at: `${day}T${hhmm}:00+05:00`, day, email: "e", employee_id: "E1", kind: "in" as const, place: "s", place_name: "S", dist_m: 1 });
  it("marks late from the first check-in, and never a half day by itself however late", () => {
    const a = monthAttendance({ ...base, rows: [row("2026-12-01", "10:05"), row("2026-12-02", "10:40"), row("2026-12-03", "12:30")] });
    const state = (d: string) => a.days.find((x) => x.day === d)!.state;
    expect(state("2026-12-01")).toBe("present");
    expect(state("2026-12-02")).toBe("late");
    expect(state("2026-12-03")).toBe("late");
    expect(a.late).toBe(2);
    expect(a.half).toBe(0);
  });
  it("does not call an empty day absent", () => {
    const a = monthAttendance({ ...base, rows: [] });
    expect(a.absent).toBe(0);
    expect(a.none).toBeGreaterThan(0);
    expect(a.recorded).toBe(false);
  });
  it("lets a mark win over the check-in, and leave win over both", () => {
    const marks = { marks: { "E1|2026-12-02": { status: "absent" as const, note: "", by: "", at: "" } } };
    const leave = [{ id: "r", employee_id: "E1", email: "", name: "", type: "annual", from: "2026-12-03", to: "2026-12-03", days: 1, half: "" as const, reason: "", status: "approved" as const, source: "self" as const, by: "", at: "" }];
    const a = monthAttendance({ ...base, marks, leave, rows: [row("2026-12-02", "10:00"), row("2026-12-03", "10:00")] });
    expect(a.days.find((d) => d.day === "2026-12-02")!.state).toBe("absent");
    expect(a.days.find((d) => d.day === "2026-12-03")!.state).toBe("leave");
    expect(a.leave_paid).toBe(1);
  });
});
