"use server";

// HR people: leave requests and approval, leave and pay-cut policy, pay items, loans, attendance marks, HR files.
// Two kinds of caller. A signed-in person asking for or cancelling their own leave (requireUser own). HR (the people
// hrFullAccess lets see per-person pay: hr, owner, techmaster) for everything else. Each action checks who is asking
// itself, saves with a fresh read (lib/live/hr-docs.ts changeDoc) and sends the browser back with ?e= or ?ok=.
import { HR_ADD_TYPES, HR_ATT_STATUSES, HR_CUT_TYPES, HR_FEEDBACK_KEY, HR_FEEDBACK_KINDS, HR_FILES_KEY, HR_POLICY_KEY, HR_RECURRING_KEY, hrAttKey, hrLeaveKey, hrPayKey } from "@/lib/constants";
import type { HrFeedback, HrAttDoc, HrAttStatus, HrFile, HrLeaveDoc, HrLeaveType, HrPayDoc, HrPolicy, HrRecurringDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { samePerson } from "@/lib/powers";
import { person, requireModule } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { checkLeave, isDay, newId, pktToday } from "@/lib/hr/leave";
import { getPolicy, changeDoc } from "@/lib/live/hr-docs";
import { hrFullAccess } from "@/lib/live/hr";
import { computeMonth, employeeOf } from "@/lib/live/hr-people";
import { emailOfEmployee, linkEmployee, staffLoginOf } from "@/lib/services/staff-logins";

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const BACK = /^\/(hr|profile|users)(\/[\w%.@-]*)*(\?[\w=&%.@+-]*)?$/;

const f = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (fd: FormData, k: string) => {
  const n = Number(String(fd.get(k) ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
};

function backOf(fd: FormData, fallback: string): string {
  const raw = String(fd.get("back") || "");
  return BACK.test(raw) ? raw : fallback;
}

/** Sends the browser back to `back` with one flag. Never returns. */
function go(back: string, key: "e" | "ok", value: string): never {
  const u = new URL(back, "http://x");
  u.searchParams.delete("e");
  u.searchParams.delete("ok");
  u.searchParams.set(key, value);
  redirect(`${u.pathname}${u.search}`);
}

/** Whether a pay item type adds to pay or takes from it; null for a type that is in neither list. */
function kindOf(type: string): "add" | "cut" | null {
  if ((HR_CUT_TYPES as readonly string[]).includes(type)) return "cut";
  if ((HR_ADD_TYPES as readonly string[]).includes(type)) return "add";
  return null;
}

const isRedirect = (e: unknown) => !!e && typeof e === "object" && "digest" in e;

/** HR only. Redirects anyone else away from the screen. */
async function hrOnly(): Promise<{ email: string; by: string }> {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) redirect("/hr");
  return { email, by: person(email)?.name || email };
}

/** Runs a save; turns a refusal message into an ?e= flag and any other failure into "save". */
async function run(back: string, work: () => Promise<void>, ok: string): Promise<never> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    const m = e instanceof Error ? e.message : "";
    if (m === "busy") go(back, "e", "busy");
    if (m.startsWith("x:")) go(back, "e", `msg-${encodeURIComponent(m.slice(2).slice(0, 160))}`);
    console.error("hr-people:", m);
    go(back, "e", "save");
  }
  go(back, "ok", ok);
}

/** A refusal with a message the page shows as it is. */
const refuse = (message: string) => `x:${message}`;

// ---- leave: a person for themselves ----

export async function requestLeaveAction(fd: FormData) {
  const email = await requireUser({ own: true });
  const back = "/profile?tab=leave";
  const login = await staffLoginOf(email);
  const id = login?.employee_id?.trim() || "";
  if (!id) go(back, "e", "no-link");
  const emp = await employeeOf(id);
  if (!emp || emp.left) go(back, "e", "no-link");
  const input = { type: f(fd, "type", 30), from: f(fd, "from", 10), to: f(fd, "to", 10) || f(fd, "from", 10), half: f(fd, "half", 3), reason: f(fd, "reason", 300) };
  const policy = await getPolicy();
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(input.from.slice(0, 4) || "0"), { requests: [], grants: [] }, (doc) => {
      const c = checkLeave(input, { policy, doc, employeeId: id, joined: emp!.e.doj, today: pktToday(), self: true });
      if (!c.ok) return refuse(c.error);
      doc.requests.push({
        id: newId("lv"), employee_id: id, email, name: emp!.e.name, type: c.type.id, from: input.from, to: input.to, days: c.days, half: c.half,
        reason: input.reason, status: "pending", source: "self", by: person(email)?.name || email, at: new Date().toISOString(),
      });
      return doc;
    }, email);
  }, "requested");
}

export async function cancelMyLeaveAction(fd: FormData) {
  const email = await requireUser({ own: true });
  const back = "/profile?tab=leave";
  const year = f(fd, "year", 4);
  const id = f(fd, "id", 40);
  if (!/^\d{4}$/.test(year)) go(back, "e", "save");
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(year), { requests: [], grants: [] }, (doc) => {
      const r = doc.requests.find((x) => x.id === id && x.email === email);
      if (!r) return refuse("That request was not found.");
      if (r.status !== "pending" && !(r.status === "approved" && r.from > pktToday())) return refuse("Only a waiting request, or an approved one that has not started, can be cancelled. Ask HR.");
      r.status = "cancelled";
      r.decided_by = person(email)?.name || email;
      r.decided_at = new Date().toISOString();
      r.decision_note = "Cancelled by the person";
      return doc;
    }, email);
  }, "cancelled");
}

// ---- leave: HR ----

export async function decideLeaveAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=requests");
  const year = f(fd, "year", 4);
  const id = f(fd, "id", 40);
  const decision = f(fd, "decision", 10);
  const note = f(fd, "note", 300);
  const asUnpaid = fd.get("as_unpaid") === "on";
  if (!/^\d{4}$/.test(year) || (decision !== "approve" && decision !== "reject")) go(back, "e", "save");
  const policy = await getPolicy();
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(year), { requests: [], grants: [] }, (doc) => {
      const r = doc.requests.find((x) => x.id === id);
      if (!r) return refuse("That request was not found.");
      if (r.status !== "pending") return refuse(`It is already ${r.status}.`);
      if (samePerson(r.email, email)) return refuse("You cannot decide your own leave. Ask Ata or the owner.");
      if (decision === "reject" && !note) return refuse("Write a short reason when you say no.");
      if (decision === "approve" && asUnpaid) {
        const unpaid = policy.leave_types.find((t) => !t.paid);
        if (!unpaid) return refuse("There is no unpaid leave type in the policy.");
        r.type = unpaid.id;
      }
      r.status = decision === "approve" ? "approved" : "rejected";
      r.decided_by = by;
      r.decided_at = new Date().toISOString();
      r.decision_note = note;
      return doc;
    }, email);
  }, decision === "approve" ? "approved" : "rejected");
}

export async function hrAddLeaveAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=requests");
  const id = f(fd, "employee_id", 30);
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const input = { type: f(fd, "type", 30), from: f(fd, "from", 10), to: f(fd, "to", 10) || f(fd, "from", 10), half: f(fd, "half", 3), reason: f(fd, "reason", 300) };
  const policy = await getPolicy();
  const login = await emailOfEmployee(id);
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(input.from.slice(0, 4) || "0"), { requests: [], grants: [] }, (doc) => {
      const c = checkLeave(input, { policy, doc, employeeId: id, joined: emp!.e.doj, today: pktToday(), self: false });
      if (!c.ok) return refuse(c.error);
      const now = new Date().toISOString();
      doc.requests.push({
        id: newId("lv"), employee_id: id, email: login, name: emp!.e.name, type: c.type.id, from: input.from, to: input.to, days: c.days, half: c.half,
        reason: input.reason || "Added by HR", status: "approved", source: "hr", by, at: now, decided_by: by, decided_at: now, decision_note: "Added by HR",
      });
      return doc;
    }, email);
  }, "leave-added");
}

export async function hrCancelLeaveAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=requests");
  const year = f(fd, "year", 4);
  const id = f(fd, "id", 40);
  if (!/^\d{4}$/.test(year)) go(back, "e", "save");
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(year), { requests: [], grants: [] }, (doc) => {
      const r = doc.requests.find((x) => x.id === id);
      if (!r) return refuse("That request was not found.");
      if (r.status === "cancelled" || r.status === "rejected") return refuse(`It is already ${r.status}.`);
      r.status = "cancelled";
      r.decided_by = by;
      r.decided_at = new Date().toISOString();
      r.decision_note = f(fd, "note", 300) || "Cancelled by HR";
      return doc;
    }, email);
  }, "cancelled");
}

/** Adds or takes away days of one leave type for one person in a year (carry-over, compensation, a correction). */
export async function grantLeaveAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=requests");
  const year = f(fd, "year", 4);
  const id = f(fd, "employee_id", 30);
  const type = f(fd, "type", 30);
  const days = num(fd, "days");
  const note = f(fd, "note", 200);
  if (!/^\d{4}$/.test(year) || !Number.isFinite(days) || days === 0 || Math.abs(days) > 60) go(back, "e", "grant-days");
  if (!note) go(back, "e", "grant-note");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  const policy = await getPolicy();
  if (!policy.leave_types.some((t) => t.id === type && t.paid && t.days > 0)) go(back, "e", "grant-type");
  await run(back, async () => {
    await changeDoc<HrLeaveDoc>(hrLeaveKey(year), { requests: [], grants: [] }, (doc) => {
      doc.grants.push({ id: newId("gr"), employee_id: id, type, days: Math.round(days * 2) / 2, note, by, at: new Date().toISOString() });
      return doc;
    }, email);
  }, "granted");
}

// ---- policy ----

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
}

export async function saveLeavePolicyAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = "/hr?tab=policy";
  const count = Math.min(30, Math.max(0, Math.floor(num(fd, "count")) || 0));
  const types: HrLeaveType[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= count; i++) {
    // the last row is the blank "add a type" row
    if (i < count && fd.get(`lt${i}_remove`) === "on") continue;
    const name = f(fd, `lt${i}_name`, 40);
    if (!name) continue;
    let id = f(fd, `lt${i}_id`, 24) || slug(name);
    if (!id) go(back, "e", "type-name");
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    const days = num(fd, `lt${i}_days`);
    const paid = fd.get(`lt${i}_paid`) === "on";
    if (!Number.isFinite(days) || days < 0 || days > 366) go(back, "e", "type-days");
    types.push({
      id, name, days: paid ? days : 0, paid, half_ok: fd.get(`lt${i}_half`) === "on", prorate: fd.get(`lt${i}_prorate`) === "on",
      notice_days: Math.max(0, Math.min(60, Math.floor(num(fd, `lt${i}_notice`) || 0))), max_run: Math.max(0, Math.min(120, Math.floor(num(fd, `lt${i}_maxrun`) || 0))),
      note: f(fd, `lt${i}_note`, 200),
    });
  }
  if (!types.length) go(back, "e", "type-none");
  if (!types.some((t) => !t.paid)) go(back, "e", "type-unpaid");
  const week_off = [0, 1, 2, 3, 4, 5, 6].filter((d) => fd.get(`off${d}`) === "on");
  if (week_off.length > 3) go(back, "e", "week-off");
  const backdate = Math.floor(num(fd, "backdate"));
  if (!Number.isFinite(backdate) || backdate < 0 || backdate > 60) go(back, "e", "backdate");
  await run(back, async () => {
    await changeDoc<Partial<HrPolicy>>(HR_POLICY_KEY, {}, (p) => ({ ...p, leave_types: types, week_off, backdate_days: backdate, updated_at: new Date().toISOString(), updated_by: by }), email);
  }, "policy");
}

export async function savePayCutPolicyAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = "/hr?tab=policy";
  const n = (k: string, min: number, max: number) => {
    const v = num(fd, k);
    if (!Number.isFinite(v) || v < min || v > max) go(back, "e", `cut-${k}`);
    return v;
  };
  const start = f(fd, "shift_start", 5);
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(start)) go(back, "e", "cut-shift_start");
  const pay_cut = {
    divisor: n("divisor", 20, 31),
    shift_start: start.padStart(5, "0"),
    late_grace_mins: n("late_grace_mins", 0, 120),
    half_day_after_mins: n("half_day_after_mins", 15, 480),
    lates_per_cut: n("lates_per_cut", 0, 31),
    late_cut_days: n("late_cut_days", 0, 5),
    absent_cut_days: n("absent_cut_days", 0, 5),
    half_day_cut_days: n("half_day_cut_days", 0, 1),
    unpaid_leave_cut_days: n("unpaid_leave_cut_days", 0, 5),
    max_cut_pct: n("max_cut_pct", 0, 100),
  };
  await run(back, async () => {
    await changeDoc<Partial<HrPolicy>>(HR_POLICY_KEY, {}, (p) => ({ ...p, pay_cut, updated_at: new Date().toISOString(), updated_by: by }), email);
  }, "policy");
}

export async function addHolidayAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = "/hr?tab=policy";
  const date = f(fd, "date", 10);
  const name = f(fd, "name", 60);
  if (!isDay(date)) go(back, "e", "holiday-date");
  if (!name) go(back, "e", "holiday-name");
  await run(back, async () => {
    await changeDoc<Partial<HrPolicy>>(HR_POLICY_KEY, {}, (p) => {
      const list = (p.holidays || []).filter((h) => h.date !== date);
      list.push({ date, name });
      list.sort((a, b) => a.date.localeCompare(b.date));
      return { ...p, holidays: list, updated_at: new Date().toISOString(), updated_by: by };
    }, email);
  }, "holiday");
}

export async function removeHolidayAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = "/hr?tab=policy";
  const date = f(fd, "date", 10);
  await run(back, async () => {
    await changeDoc<Partial<HrPolicy>>(HR_POLICY_KEY, {}, (p) => ({ ...p, holidays: (p.holidays || []).filter((h) => h.date !== date), updated_at: new Date().toISOString(), updated_by: by }), email);
  }, "holiday-removed");
}

// ---- pay items ----

export async function addPayItemAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const period = f(fd, "period", 7);
  const id = f(fd, "employee_id", 30);
  const type = f(fd, "type", 40);
  const kind = kindOf(type);
  const amount = num(fd, "amount");
  const note = f(fd, "note", 200);
  if (!PERIOD.test(period)) go(back, "e", "period");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) go(back, "e", "amount");
  if (!kind) go(back, "e", "pay-type");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  await run(back, async () => {
    await changeDoc<HrPayDoc>(hrPayKey(period), { items: [] }, (doc) => {
      doc.items.push({ id: newId("pi"), employee_id: id, kind: kind!, type, amount: Math.round(amount), note, by, at: new Date().toISOString() });
      return doc;
    }, email);
  }, "item-added");
}

export async function deletePayItemAction(fd: FormData) {
  const { email } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const period = f(fd, "period", 7);
  const id = f(fd, "id", 40);
  if (!PERIOD.test(period)) go(back, "e", "period");
  await run(back, async () => {
    await changeDoc<HrPayDoc>(hrPayKey(period), { items: [] }, (doc) => ({ items: doc.items.filter((i) => i.id !== id) }), email);
  }, "item-removed");
}

export async function saveRecurringAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "employee_id", 30);
  const type = f(fd, "type", 40);
  const kind = kindOf(type);
  const amount = num(fd, "amount");
  const from = f(fd, "from", 7);
  const to = f(fd, "to", 7);
  if (!PERIOD.test(from) || (to && (!PERIOD.test(to) || to < from))) go(back, "e", "period");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) go(back, "e", "amount");
  if (!kind) go(back, "e", "pay-type");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  await run(back, async () => {
    await changeDoc<HrRecurringDoc>(HR_RECURRING_KEY, { items: [], loans: [] }, (doc) => {
      doc.items.push({ id: newId("rc"), employee_id: id, kind: kind!, type, amount: Math.round(amount), from, to, note: f(fd, "note", 200), by, at: new Date().toISOString() });
      return doc;
    }, email);
  }, "recurring-added");
}

export async function stopRecurringAction(fd: FormData) {
  const { email } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "id", 40);
  const last = f(fd, "last", 7);
  if (!PERIOD.test(last)) go(back, "e", "period");
  await run(back, async () => {
    await changeDoc<HrRecurringDoc>(HR_RECURRING_KEY, { items: [], loans: [] }, (doc) => {
      const r = doc.items.find((x) => x.id === id);
      if (!r) return refuse("That item was not found.");
      r.to = last < r.from ? r.from : last;
      return doc;
    }, email);
  }, "recurring-stopped");
}

export async function saveLoanAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "employee_id", 30);
  const kind = f(fd, "kind", 7) === "loan" ? "loan" : "advance";
  const total = num(fd, "total");
  const instalment = num(fd, "instalment");
  const start = f(fd, "start", 7);
  if (!PERIOD.test(start)) go(back, "e", "period");
  if (!Number.isFinite(total) || total <= 0 || total > 50_000_000) go(back, "e", "amount");
  if (!Number.isFinite(instalment) || instalment <= 0 || instalment > total) go(back, "e", "instalment");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  await run(back, async () => {
    await changeDoc<HrRecurringDoc>(HR_RECURRING_KEY, { items: [], loans: [] }, (doc) => {
      doc.loans.push({ id: newId("ln"), employee_id: id, kind, total: Math.round(total), instalment: Math.round(instalment), start, note: f(fd, "note", 200), by, at: new Date().toISOString() });
      return doc;
    }, email);
  }, "loan-added");
}

export async function stopLoanAction(fd: FormData) {
  const { email } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "id", 40);
  const last = f(fd, "last", 7);
  if (!PERIOD.test(last)) go(back, "e", "period");
  await run(back, async () => {
    await changeDoc<HrRecurringDoc>(HR_RECURRING_KEY, { items: [], loans: [] }, (doc) => {
      const l = doc.loans.find((x) => x.id === id);
      if (!l) return refuse("That loan was not found.");
      l.stop = last < l.start ? l.start : last;
      return doc;
    }, email);
  }, "loan-stopped");
}

/**
 * Posts the pay-cut policy's cuts for a cycle as pay items. Replaces the policy cuts posted before (everyone's, or one
 * person's when `employee_id` is given), so running it twice never doubles a cut. Cuts HR added by hand are untouched.
 */
export async function applyPolicyCutsAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const period = f(fd, "period", 7);
  const only = f(fd, "employee_id", 30);
  if (!PERIOD.test(period)) go(back, "e", "period");
  await run(back, async () => {
    const { rows } = await computeMonth(period, only ? [only] : undefined);
    const now = new Date().toISOString();
    const items = rows
      .filter((r) => r.cut.amount > 0)
      .map((r) => ({
        id: newId("pc"), employee_id: String(r.e.id).trim(), kind: "cut" as const, type: "Late or absent cut", amount: r.cut.amount,
        note: `${r.cut.lines.map((l) => l.label).join("; ")} (Rs ${r.cut.daily} a day, from ${r.counts.from})${r.cut.capped ? ", capped" : ""}`,
        by, at: now, source: "policy" as const,
      }));
    await changeDoc<HrPayDoc>(hrPayKey(period), { items: [] }, (doc) => {
      const keep = doc.items.filter((i) => !(i.source === "policy" && (!only || i.employee_id === only)));
      return { items: [...keep, ...items] };
    }, email);
  }, "cuts-applied");
}

// ---- attendance marks ----

export async function markAttendanceAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=attendance");
  const id = f(fd, "employee_id", 30);
  const day = f(fd, "day", 10);
  const status = f(fd, "status", 10) as HrAttStatus;
  const late = Math.max(0, Math.min(600, Math.floor(num(fd, "late_mins") || 0)));
  if (!isDay(day) || day > pktToday()) go(back, "e", "att-day");
  if (!HR_ATT_STATUSES.some((s) => s.key === status)) go(back, "e", "att-status");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  const month = day.slice(0, 7);
  await run(back, async () => {
    await changeDoc<HrAttDoc>(hrAttKey(month), { marks: {} }, (doc) => {
      doc.marks[`${id}|${day}`] = { status, ...(late ? { late_mins: late } : {}), note: f(fd, "note", 200), by, at: new Date().toISOString() };
      return doc;
    }, email);
  }, "marked");
}

export async function clearMarkAction(fd: FormData) {
  const { email } = await hrOnly();
  const back = backOf(fd, "/hr?tab=attendance");
  const id = f(fd, "employee_id", 30);
  const day = f(fd, "day", 10);
  if (!isDay(day)) go(back, "e", "att-day");
  await run(back, async () => {
    await changeDoc<HrAttDoc>(hrAttKey(day.slice(0, 7)), { marks: {} }, (doc) => {
      delete doc.marks[`${id}|${day}`];
      return doc;
    }, email);
  }, "mark-cleared");
}

// ---- HR file ----

const FILE_TEXT = ["emergency_name", "emergency_phone", "address", "notes"] as const;

export async function saveHrFileAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const id = f(fd, "employee_id", 30);
  const back = backOf(fd, `/hr/person/${encodeURIComponent(id)}?tab=file`);
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  const patch: HrFile = {};
  for (const k of ["probation_end", "confirmed_on", "contract_end"] as const) {
    const v = f(fd, k, 10);
    if (v && !isDay(v)) go(back, "e", "file-date");
    patch[k] = v;
  }
  const shift = f(fd, "shift_start", 5);
  if (shift && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(shift)) go(back, "e", "cut-shift_start");
  patch.shift_start = shift ? shift.padStart(5, "0") : "";
  for (const k of FILE_TEXT) patch[k] = f(fd, k, k === "notes" || k === "address" ? 600 : 80);
  await run(back, async () => {
    await changeDoc<Record<string, HrFile>>(HR_FILES_KEY, {}, (doc) => ({ ...doc, [id]: { ...(doc[id] || {}), ...patch, updated_at: new Date().toISOString(), updated_by: by } }), email);
  }, "file");
}

export async function addIncrementAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const id = f(fd, "employee_id", 30);
  const back = backOf(fd, `/hr/person/${encodeURIComponent(id)}?tab=file`);
  const date = f(fd, "date", 10);
  const from = num(fd, "from");
  const to = num(fd, "to");
  if (!isDay(date)) go(back, "e", "file-date");
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= 0) go(back, "e", "amount");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  await run(back, async () => {
    await changeDoc<Record<string, HrFile>>(HR_FILES_KEY, {}, (doc) => {
      const old = doc[id] || {};
      const list = [...(old.increments || []), { date, from: Math.round(from), to: Math.round(to), note: f(fd, "note", 200), by }].sort((a, b) => b.date.localeCompare(a.date));
      return { ...doc, [id]: { ...old, increments: list, updated_at: new Date().toISOString(), updated_by: by } };
    }, email);
  }, "increment");
}

/** Links a login to a payroll employee ID (the Users screen does the same with a mobile number). */
export async function linkEmployeeAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const id = f(fd, "employee_id", 30);
  const login = f(fd, "email", 120).toLowerCase();
  const back = backOf(fd, `/hr/person/${encodeURIComponent(id)}?tab=file`);
  if (!person(login)) go(back, "e", "no-login");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  const taken = await emailOfEmployee(id);
  if (taken && taken !== login) go(back, "e", "id-taken");
  await run(back, async () => {
    await linkEmployee(login, id, by);
  }, "linked");
  void email;
}


// ---- feedback for the CEO ----

/** HR writes feedback about a person. It goes to the CEO only: nobody else can read it back, HR included. */
export async function addFeedbackAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const id = f(fd, "employee_id", 30);
  const back = backOf(fd, `/hr/person/${encodeURIComponent(id)}?tab=feedback`);
  const kind = f(fd, "kind", 10);
  const text = String(fd.get("text") ?? "").replace(/\r/g, "").trim().slice(0, 1500);
  if (!HR_FEEDBACK_KINDS.some((k) => k.key === kind)) go(back, "e", "fb-kind");
  if (text.length < 5) go(back, "e", "fb-text");
  if (!(await employeeOf(id))) go(back, "e", "no-employee");
  await run(back, async () => {
    await changeDoc<Record<string, HrFeedback[]>>(HR_FEEDBACK_KEY, {}, (doc) => ({
      ...doc,
      [id]: [...(doc[id] || []), { id: newId("fb"), kind: kind as HrFeedback["kind"], text, by, at: new Date().toISOString() }],
    }), email);
  }, "feedback");
}
