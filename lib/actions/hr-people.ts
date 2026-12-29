"use server";

// HR people: leave requests and approval, leave and pay-cut policy, pay items, loans, attendance marks, HR files.
// Two kinds of caller. A signed-in person asking for or cancelling their own leave (requireUser own). HR (the people
// hrFullAccess lets see per-person pay: hr, owner, techmaster) for everything else. Each action checks who is asking
// itself, saves with a fresh read (lib/live/hr-docs.ts changeDoc) and sends the browser back with ?e= or ?ok=.
//
// Every pay change goes through submitChanges (lib/live/hr-changes.ts): it is made at once, or it waits for Ata or the
// finance head on HR > Pay approvals and touches no pay figure until one of them approves it. The same goes for leave on
// HR's own record. The screen says only that it waits, never why, because the reason would give the private limit away.
import { HR_ADD_TYPES, HR_ATT_STATUSES, HR_CUT_TYPES, HR_FEEDBACK_KEY, HR_FEEDBACK_KINDS, HR_FILES_KEY, HR_POLICY_KEY, hrAttKey, hrLeaveKey } from "@/lib/constants";
import type { HrFeedback, HrAttDoc, HrAttStatus, HrFile, HrLeaveDoc, HrLeaveType, HrPayItem, HrPolicy } from "@/lib/types";
import { redirect } from "next/navigation";
import { isCeoApprover, samePerson } from "@/lib/powers";
import { person, requireModule } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { checkLeave, isDay, newId, pktToday } from "@/lib/hr/leave";
import { isPayApprover } from "@/lib/hr/pay-control";
import { type Draft, decideChanges, hrRecords, submitChanges, tellAta, withdrawChange, writesHrPay } from "@/lib/live/hr-changes";
import { changeDoc, getFiles, getLeaveDoc, getPayDoc, getPolicy, getRecurring } from "@/lib/live/hr-docs";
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

/** Runs a save; turns a refusal message into an ?e= flag and any other failure into "save". `work` may answer its own flag. */
async function run(back: string, work: () => Promise<void | string>, ok: string): Promise<never> {
  let done = ok;
  try {
    done = (await work()) || ok;
  } catch (e) {
    if (isRedirect(e)) throw e;
    const m = e instanceof Error ? e.message : "";
    if (m === "busy") go(back, "e", "busy");
    if (m.startsWith("x:")) go(back, "e", `msg-${encodeURIComponent(m.slice(2).slice(0, 160))}`);
    console.error("hr-people:", m);
    go(back, "e", "save");
  }
  go(back, "ok", done);
}

/** Hands changes on and says whether they wait: the flag for run(). */
async function submit(who: { email: string; by: string }, drafts: Draft[]): Promise<string | void> {
  const r = await submitChanges(drafts, who);
  if (r.waiting) return r.made ? "some-wait" : "waits";
}

/** Whether this is the caller's own employee record. */
const isOwn = async (email: string, employeeId: string) => ((await staffLoginOf(email))?.employee_id?.trim() || "") === employeeId;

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
    // nobody in HR decides HR's own leave, so the people who do are told
    if (writesHrPay(email)) await tellAta(1);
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

/**
 * HR decides leave. Leave on the record of somebody who can write HR pay, and leave HR added there, is decided by Ata or
 * the finance head, who decide no other leave here.
 */
export async function decideLeaveAction(fd: FormData) {
  const email = await requireModule("hr");
  const full = hrFullAccess(email);
  const approver = isPayApprover(email);
  if (!full && !approver) redirect("/hr");
  const by = person(email)?.name || email;
  const back = backOf(fd, "/hr?tab=requests");
  const year = f(fd, "year", 4);
  const id = f(fd, "id", 40);
  const decision = f(fd, "decision", 10);
  const note = f(fd, "note", 300);
  const asUnpaid = fd.get("as_unpaid") === "on";
  if (!/^\d{4}$/.test(year) || (decision !== "approve" && decision !== "reject")) go(back, "e", "save");
  const policy = await getPolicy();
  await run(back, async () => {
    const [hr, mine] = await Promise.all([hrRecords(email), staffLoginOf(email)]);
    const myId = mine?.employee_id?.trim() || "";
    await changeDoc<HrLeaveDoc>(hrLeaveKey(year), { requests: [], grants: [] }, (doc) => {
      const r = doc.requests.find((x) => x.id === id);
      if (!r) return refuse("That request was not found.");
      if (r.status !== "pending") return refuse(`It is already ${r.status}.`);
      if (samePerson(r.email, email) || (myId && myId === r.employee_id)) return refuse("You cannot decide your own leave. Someone else decides it.");
      if (samePerson(r.by_email, email)) return refuse("You added this yourself, so someone else decides it.");
      const held = !!r.held || hr.ids.has(r.employee_id) || writesHrPay(r.email);
      if (held && !approver) return refuse("This is leave on HR's own record. Ata or the finance head decides it.");
      if (held && !myId && !isCeoApprover(email)) return refuse("Your login is not linked to your employee record yet. Ask HR to link it first.");
      if (!held && !full) return refuse("HR decides this leave.");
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
    const hr = await hrRecords(email);
    const held = hr.ids.has(id) || hr.unlinked.length > 0;
    await changeDoc<HrLeaveDoc>(hrLeaveKey(input.from.slice(0, 4) || "0"), { requests: [], grants: [] }, (doc) => {
      const c = checkLeave(input, { policy, doc, employeeId: id, joined: emp!.e.doj, today: pktToday(), self: false });
      if (!c.ok) return refuse(c.error);
      const now = new Date().toISOString();
      doc.requests.push({
        id: newId("lv"), employee_id: id, email: login, name: emp!.e.name, type: c.type.id, from: input.from, to: input.to, days: c.days, half: c.half,
        reason: input.reason || "Added by HR", source: "hr", by, by_email: email, at: now,
        ...(held ? { status: "pending" as const, held: true } : { status: "approved" as const, decided_by: by, decided_at: now, decision_note: "Added by HR" }),
      });
      return doc;
    }, email);
    if (held) await tellAta(1);
    return held ? "waits" : undefined;
  }, "leave-added");
}

export async function hrCancelLeaveAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=requests");
  const year = f(fd, "year", 4);
  const id = f(fd, "id", 40);
  if (!/^\d{4}$/.test(year)) go(back, "e", "save");
  await run(back, async () => {
    const r = (await getLeaveDoc(year, { fresh: true })).requests.find((x) => x.id === id);
    if (!r) throw new Error(refuse("That request was not found."));
    if (r.status === "cancelled" || r.status === "rejected") throw new Error(refuse(`It is already ${r.status}.`));
    return submit({ email, by }, [{
      change: { op: "leave-cancel", year, id, by, at: new Date().toISOString(), note: f(fd, "note", 300) || "Cancelled by HR" },
      employee_id: r.employee_id, name: r.name, text: `Cancel the leave from ${r.from} to ${r.to}`, amount: 0, pay: false,
    }]);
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
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const policy = await getPolicy();
  const kind = policy.leave_types.find((t) => t.id === type && t.paid && t.days > 0);
  if (!kind) go(back, "e", "grant-type");
  const rounded = Math.round(days * 2) / 2;
  await run(back, () => submit({ email, by }, [{
    change: { op: "grant", year, grant: { id: newId("gr"), employee_id: id, type, days: rounded, note, by, at: new Date().toISOString() } },
    employee_id: id, name: emp!.e.name, text: `${rounded > 0 ? "Add" : "Take away"} ${Math.abs(rounded)} days of ${kind!.name.toLowerCase()} for ${year}: ${note}`, amount: 0, pay: false,
  }]), "granted");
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
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const item: HrPayItem = { id: newId("pi"), employee_id: id, kind: kind!, type, amount: Math.round(amount), note, by, at: new Date().toISOString() };
  await run(back, () => submit({ email, by }, [{
    change: { op: "item-add", period, item }, employee_id: id, name: emp!.e.name, amount: item.amount, period,
    text: `${kind === "cut" ? "Take from" : "Add to"} pay for ${period}: ${type}${note ? ` (${note})` : ""}`,
  }]), "item-added");
}

export async function deletePayItemAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const period = f(fd, "period", 7);
  const id = f(fd, "id", 40);
  if (!PERIOD.test(period)) go(back, "e", "period");
  await run(back, async () => {
    const i = (await getPayDoc(period, { fresh: true })).items.find((x) => x.id === id);
    if (!i) throw new Error(refuse("That item was not found."));
    const emp = await employeeOf(i.employee_id);
    return submit({ email, by }, [{
      change: { op: "item-del", period, id }, employee_id: i.employee_id, name: emp?.e.name || i.employee_id, amount: i.amount, approvedBefore: !!i.approved_by,
      text: `Remove from ${period}: ${i.type}, ${i.kind === "cut" ? "taken from" : "added to"} pay${i.note ? ` (${i.note})` : ""}`,
    }]);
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
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const note = f(fd, "note", 200);
  await run(back, () => submit({ email, by }, [{
    change: { op: "rec-add", item: { id: newId("rc"), employee_id: id, kind: kind!, type, amount: Math.round(amount), from, to, note, by, at: new Date().toISOString() } },
    employee_id: id, name: emp!.e.name, amount: Math.round(amount), period: from,
    text: `${kind === "cut" ? "Take from" : "Add to"} pay every month from ${from}${to ? ` to ${to}` : ""}: ${type}${note ? ` (${note})` : ""}`,
  }]), "recurring-added");
}

export async function stopRecurringAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "id", 40);
  const last = f(fd, "last", 7);
  if (!PERIOD.test(last)) go(back, "e", "period");
  await run(back, async () => {
    const r = (await getRecurring({ fresh: true })).items.find((x) => x.id === id);
    if (!r) throw new Error(refuse("That item was not found."));
    const emp = await employeeOf(r.employee_id);
    return submit({ email, by }, [{
      change: { op: "rec-stop", id, last }, employee_id: r.employee_id, name: emp?.e.name || r.employee_id, amount: r.amount, approvedBefore: !!r.approved_by,
      text: `Stop after ${last < r.from ? r.from : last}: ${r.type}, ${r.kind === "cut" ? "taken from" : "added to"} pay every month`,
    }]);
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
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const note = f(fd, "note", 200);
  await run(back, () => submit({ email, by }, [{
    change: { op: "loan-add", loan: { id: newId("ln"), employee_id: id, kind, total: Math.round(total), instalment: Math.round(instalment), start, note, by, at: new Date().toISOString() } },
    employee_id: id, name: emp!.e.name, amount: Math.round(total), period: start,
    text: `${kind === "loan" ? "Loan" : "Salary advance"}, Rs ${Math.round(instalment)} taken back a month from ${start}${note ? ` (${note})` : ""}`,
  }]), "loan-added");
}

export async function stopLoanAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const id = f(fd, "id", 40);
  const last = f(fd, "last", 7);
  if (!PERIOD.test(last)) go(back, "e", "period");
  await run(back, async () => {
    const l = (await getRecurring({ fresh: true })).loans.find((x) => x.id === id);
    if (!l) throw new Error(refuse("That loan was not found."));
    const emp = await employeeOf(l.employee_id);
    return submit({ email, by }, [{
      change: { op: "loan-stop", id, last }, employee_id: l.employee_id, name: emp?.e.name || l.employee_id, amount: l.total, approvedBefore: !!l.approved_by,
      text: `Stop taking back the ${l.kind} after ${last < l.start ? l.start : last}`,
    }]);
  }, "loan-stopped");
}

/**
 * Posts the pay-cut policy's cuts for a cycle as pay items: absent days, half days HR marked and unpaid leave, never late
 * days. Replaces the policy cuts posted before (everyone's, or one person's when `employee_id` is given), so running it
 * twice never doubles a cut. Cuts HR added by hand are untouched. A cut that needs approval waits, and the one posted
 * before it stays until then.
 */
export async function applyPolicyCutsAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const back = backOf(fd, "/hr?tab=payitems");
  const period = f(fd, "period", 7);
  const only = f(fd, "employee_id", 30);
  if (!PERIOD.test(period)) go(back, "e", "period");
  await run(back, async () => {
    const [{ rows }, posted] = await Promise.all([computeMonth(period, only ? [only] : undefined), getPayDoc(period, { fresh: true })]);
    const now = new Date().toISOString();
    const names = new Map(rows.map((r) => [String(r.e.id).trim(), r.e.name]));
    const next = new Map<string, HrPayItem>(rows.filter((r) => r.cut.amount > 0).map((r) => [String(r.e.id).trim(), {
      id: newId("pc"), employee_id: String(r.e.id).trim(), kind: "cut" as const, type: "Absence cut", amount: r.cut.amount,
      note: `${r.cut.lines.map((l) => l.label).join("; ")} (Rs ${r.cut.daily} a day, from ${r.counts.from})${r.cut.capped ? ", capped" : ""}`,
      by, at: now, source: "policy" as const,
    }]));
    const before = posted.items.filter((i) => i.source === "policy" && (!only || i.employee_id === only));
    const drafts = [...new Set([...next.keys(), ...before.map((i) => i.employee_id)])].flatMap((id): Draft[] => {
      const item = next.get(id) || null;
      const old = before.filter((i) => i.employee_id === id);
      // the same cut again: nothing to change, and nobody to ask twice
      if (item && old.length === 1 && old[0].amount === item.amount && old[0].note === item.note) return [];
      const was = old.reduce((s, i) => s + i.amount, 0);
      return [{
        change: { op: "cut", period, employee_id: id, item }, employee_id: id, name: names.get(id) || id,
        amount: Math.max(item?.amount || 0, was), approvedBefore: old.some((i) => !!i.approved_by),
        text: item ? `Absence cut for ${period}: ${item.note}${was ? `, in place of Rs ${was}` : ""}` : `Take away the absence cut for ${period}`,
      }];
    });
    return submit({ email, by }, drafts);
  }, "cuts-applied");
}

// ---- approvals ----

/** Ata or the finance head decides the ticked changes. */
export async function decideChangesAction(fd: FormData) {
  const email = await requireModule("hr");
  const back = "/hr?tab=changes";
  if (!isPayApprover(email)) redirect("/hr");
  const ids = fd.getAll("id").map(String).slice(0, 500);
  const approve = f(fd, "decision", 10) === "approve";
  const note = f(fd, "note", 200);
  if (!ids.length) go(back, "e", "pick");
  if (!approve && !note) go(back, "e", "why-no");
  await run(back, async () => {
    await decideChanges(ids, approve, note, { email, by: person(email)?.name || email });
  }, approve ? "changes-approved" : "changes-declined");
}

export async function withdrawChangeAction(fd: FormData) {
  const who = await hrOnly();
  await run("/hr?tab=changes", () => withdrawChange(f(fd, "id", 40), who), "withdrawn");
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
  if (await isOwn(email, id)) go(back, "e", "own-mark");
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
  if (await isOwn(email, id)) go(back, "e", "own-mark");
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
  // the start time decides who is late, so nobody sets their own
  if (patch.shift_start !== ((await getFiles())[id]?.shift_start || "") && (await isOwn(email, id))) go(back, "e", "own-mark");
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
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const inc = { date, from: Math.round(from), to: Math.round(to), note: f(fd, "note", 200), by };
  await run(back, () => submit({ email, by }, [{
    change: { op: "increment", employee_id: id, inc }, employee_id: id, name: emp!.e.name, amount: Math.abs(inc.to - inc.from),
    text: `Record a pay change on ${date}: Rs ${inc.from} to Rs ${inc.to}${inc.note ? ` (${inc.note})` : ""}`,
  }]), "increment");
}

/**
 * Links a login to a payroll employee ID (the Users screen does the same with a mobile number). The link of a login that
 * writes or approves pay says which record is their own, so Ata or finance approves it.
 */
export async function linkEmployeeAction(fd: FormData) {
  const { email, by } = await hrOnly();
  const id = f(fd, "employee_id", 30);
  const login = f(fd, "email", 120).toLowerCase();
  const back = backOf(fd, `/hr/person/${encodeURIComponent(id)}?tab=file`);
  if (!person(login)) go(back, "e", "no-login");
  const emp = await employeeOf(id);
  if (!emp) go(back, "e", "no-employee");
  const taken = await emailOfEmployee(id);
  if (taken && taken !== login) go(back, "e", "id-taken");
  await run(back, async () => {
    if (!writesHrPay(login) && !isPayApprover(login)) return linkEmployee(login, id, email);
    return submit({ email, by }, [{ change: { op: "link", employee_id: id, email: login }, employee_id: id, name: emp!.e.name, text: `Link the login ${login} to this employee record`, amount: 0, pay: false, always: true }]);
  }, "linked");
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
