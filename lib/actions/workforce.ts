"use server";

// HR & Workforce saves. Three kinds of people come through here (lib/workforce/access.ts):
//   the people who run it (HR, owner, tech master): shifts, who is on which, the location switch, profiles, pay status
//   the people who manage (they and the senior manager): evaluations and announcements
//   every signed-in person, for themselves only: agreeing to location, the readings of their own phone, reading their alerts
import { redirect } from "next/navigation";
import { ATTENDANCE_MAX_ACC_M, TASK_BRIEF_MAX, TASK_PRIORITIES, TEAMS, WF_EMPLOYMENT_STATUSES, WF_EMPLOYMENT_TYPES, WF_PAY_STATUSES, wfPayrunKey, wfPlanKey, wfReviewsKey } from "@/lib/constants";
import type { Task, WfPayrunDoc, WfPayStatus, WfPlanItem, WfReviewDoc, WfTaskPlan } from "@/lib/types";
import { directory, person, requireWrite } from "@/lib/access";
import { pktToday, newId } from "@/lib/hr/leave";
import { changeDoc } from "@/lib/live/hr-docs";
import { cycleEmployees } from "@/lib/live/hr-people";
import { against, agentPeople, agreed, changeWfProfile, changeWfSettings, dropPingsOf, getRoster, getTaskPlan, getWfConsents, ownPlace, recordPing, rosterPersonOf, saveConsent } from "@/lib/live/workforce";
import { addTask } from "@/lib/records/tasks";
import { requireUser } from "@/lib/session";
import { markRead, sendAlert } from "@/lib/services/alerts";
import { runTaskAgents } from "@/lib/services/task-agents";
import { runsWorkforce, writesWorkforce } from "@/lib/workforce/access";
import { isClear } from "@/lib/workforce/meeting-agents";
import { cleanCriteria, cleanScores } from "@/lib/workforce/performance";
import { cleanShift, shiftMoment } from "@/lib/workforce/shifts";

const field = (formData: FormData, name: string) => String(formData.get(name) || "").trim();
const why = (e: unknown) => (e instanceof Error ? e.message : "save");
/** The ?e= word for a failed save: the refusal the rules gave, or "save" for anything the screen has no words for. */
const KNOWN = new Set(["not-ready", "busy", "missing", "shift-name", "shift-time", "shift-days", "shift-used", "shift-unknown", "employee", "number", "criteria", "pay-period", "pay-date", "review-scores"]);
const code = (e: unknown) => (KNOWN.has(why(e)) ? why(e) : "save");
/** Back to a page of this section, with its answer. Anything else goes to the overview. */
function back(formData: FormData, fallback: string, answer: string): never {
  const to = field(formData, "back");
  const page = /^\/(workforce|my|notifications|meetings)(\/|\?|$)/.test(to) ? to : fallback;
  redirect(`${page}${page.includes("?") ? "&" : "?"}${answer}`);
}

/** HR, the owner and the tech master. */
async function runner(formData: FormData, fallback: string) {
  const email = await requireWrite("workforce");
  if (!runsWorkforce(email)) back(formData, fallback, "e=who");
  return email;
}

/** Everyone who may save on the management pages. */
async function manager(formData: FormData, fallback: string) {
  const email = await requireWrite("workforce");
  if (!writesWorkforce(email)) back(formData, fallback, "e=manager");
  return email;
}

// ---- shifts and settings ----

const SETTINGS = "/workforce/settings";

export async function saveShiftAction(formData: FormData) {
  const by = await runner(formData, SETTINGS);
  const shift = cleanShift({
    id: field(formData, "id"),
    name: field(formData, "name"),
    start: field(formData, "start"),
    end: field(formData, "end"),
    days: formData.getAll("days").map((d) => Number(d)),
    grace_mins: Number(field(formData, "grace_mins") || 0),
    active: formData.get("active") !== "off",
  });
  if (typeof shift === "string") back(formData, SETTINGS, `e=${shift.includes("name") ? "shift-name" : shift.includes("day") ? "shift-days" : "shift-time"}`);
  try {
    await changeWfSettings((s) => {
      const editing = field(formData, "id");
      let id = shift.id;
      if (!editing) while (s.shifts.some((x) => x.id === id)) id = `${id}-2`;
      const saved = { ...shift, id };
      return { ...s, shifts: s.shifts.some((x) => x.id === id) ? s.shifts.map((x) => (x.id === id ? saved : x)) : [...s.shifts, saved] };
    }, by);
  } catch (e) {
    back(formData, SETTINGS, `e=${code(e)}`);
  }
  back(formData, SETTINGS, "ok=shift-saved");
}

export async function removeShiftAction(formData: FormData) {
  const by = await runner(formData, SETTINGS);
  const id = field(formData, "id");
  try {
    await changeWfSettings((s) => {
      if (s.default_shift === id || Object.values(s.assign).includes(id)) return "shift-used";
      return { ...s, shifts: s.shifts.filter((x) => x.id !== id) };
    }, by);
  } catch (e) {
    back(formData, SETTINGS, `e=${code(e)}`);
  }
  back(formData, SETTINGS, "ok=shift-removed");
}

/** The location switch and its numbers, and the shift of everyone without one of their own. */
export async function saveWfSettingsAction(formData: FormData) {
  const by = await runner(formData, SETTINGS);
  const every = Number(field(formData, "ping_every_mins"));
  const early = Number(field(formData, "early_mins"));
  const keep = Number(field(formData, "keep_days"));
  const whole = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!whole(every, 1, 30) || !whole(early, 0, 180) || !whole(keep, 7, 365)) back(formData, SETTINGS, "e=number");
  const fallbackShift = field(formData, "default_shift");
  try {
    await changeWfSettings((s) => {
      if (fallbackShift && !s.shifts.some((x) => x.id === fallbackShift)) return "shift-unknown";
      return { ...s, tracking_on: formData.get("tracking_on") === "on", ping_every_mins: every, early_mins: early, keep_days: keep, default_shift: fallbackShift };
    }, by);
  } catch (e) {
    back(formData, SETTINGS, `e=${code(e)}`);
  }
  back(formData, SETTINGS, "ok=settings");
}

/** Puts everyone of a department or a branch (or everyone) on one shift. "" takes their own shift away: the default then counts. */
export async function assignShiftBulkAction(formData: FormData) {
  const by = await runner(formData, SETTINGS);
  const shift = field(formData, "shift");
  const scope = field(formData, "scope");
  const roster = await getRoster();
  const people = roster.people.filter((p) => scope === "all" || (scope.startsWith("dept:") && p.department === scope.slice(5)) || (scope.startsWith("branch:") && p.branch === scope.slice(7)));
  if (!people.length) back(formData, SETTINGS, "e=employee");
  try {
    await changeWfSettings((s) => {
      if (shift && !s.shifts.some((x) => x.id === shift)) return "shift-unknown";
      const assign = { ...s.assign };
      for (const p of people) {
        if (shift) assign[p.id] = shift;
        else delete assign[p.id];
      }
      return { ...s, assign };
    }, by);
  } catch (e) {
    back(formData, SETTINGS, `e=${code(e)}`);
  }
  back(formData, SETTINGS, "ok=assigned");
}

export async function saveCriteriaAction(formData: FormData) {
  const by = await runner(formData, SETTINGS);
  const ids = formData.getAll("criterion_id").map(String);
  const names = formData.getAll("criterion_name").map(String);
  const weights = formData.getAll("criterion_weight").map(Number);
  const criteria = cleanCriteria(names.map((name, i) => ({ id: ids[i] || "", name, weight: weights[i] })));
  if (!criteria.length) back(formData, SETTINGS, "e=criteria");
  try {
    await changeWfSettings((s) => ({ ...s, criteria }), by);
  } catch (e) {
    back(formData, SETTINGS, `e=${code(e)}`);
  }
  back(formData, SETTINGS, "ok=criteria");
}

// ---- a person's record ----

/** What the payroll file does not hold: contact, who they report to, the type and status of employment, and their shift. */
export async function saveWfProfileAction(formData: FormData) {
  const id = field(formData, "employee_id");
  const page = `/workforce/employees/${encodeURIComponent(id)}`;
  const by = await runner(formData, page);
  const roster = await getRoster();
  if (!roster.people.some((p) => p.id === id)) back(formData, "/workforce/employees", "e=employee");
  const managerId = field(formData, "manager_id");
  const type = field(formData, "type");
  const status = field(formData, "status");
  const shift = field(formData, "shift");
  try {
    await changeWfProfile(
      id,
      (p) => ({
        ...p,
        email: field(formData, "email").toLowerCase().slice(0, 120),
        phone: field(formData, "phone").slice(0, 30),
        manager_id: managerId !== id && roster.people.some((x) => x.id === managerId) ? managerId : "",
        type: (WF_EMPLOYMENT_TYPES as readonly string[]).includes(type) ? type : "",
        status: (WF_EMPLOYMENT_STATUSES as readonly string[]).includes(status) ? status : "",
      }),
      by,
    );
    await changeWfSettings((s) => {
      if (shift && !s.shifts.some((x) => x.id === shift)) return "shift-unknown";
      const assign = { ...s.assign };
      if (shift) assign[id] = shift;
      else delete assign[id];
      return { ...s, assign };
    }, by);
  } catch (e) {
    back(formData, page, `e=${code(e)}`);
  }
  back(formData, page, "ok=profile");
}

// ---- location: a person's own agreement and their own phone ----

/** The person agrees to their location being read during their shift. Nothing is read before this. */
export async function agreeLocationAction(formData: FormData) {
  const email = await requireUser({ own: true });
  if (formData.get("agree") !== "on") redirect("/my?e=consent");
  try {
    await saveConsent(email, true);
  } catch (e) {
    redirect(`/my?e=${code(e)}`);
  }
  redirect("/my?ok=agreed");
}

/** The person takes it back. With "erase" the location history kept for them is deleted too. */
export async function withdrawLocationAction(formData: FormData) {
  const email = await requireUser({ own: true });
  const erase = formData.get("erase") === "on";
  try {
    await saveConsent(email, false);
    if (erase) await dropPingsOf(email);
  } catch (e) {
    redirect(`/my?e=${code(e)}`);
  }
  redirect(`/my?ok=${erase ? "erased" : "withdrawn"}`);
}

export type PingAnswer = {
  /** whether this phone should be reading its location now; false stops the reader until the next look */
  track: boolean;
  /** how long until the next reading, or the next look when track is false; 0 = do not look again until the app is opened afresh */
  waitMs: number;
  /** whether the reading was at the person's own place; null when none was kept */
  inside: boolean | null;
};

const LOOK_AGAIN_MS = 30 * 60_000;

/**
 * One reading from the person's own phone, or with no reading a question: should I be reading now? A reading is kept
 * only when the company's switch is on, the person agreed, they have a shift, and the shift (or its run-up) is running
 * at this moment. Outside that the answer is "stop", and nothing is stored.
 */
export async function pingAction(reading?: { lat?: unknown; lng?: unknown; acc?: unknown } | null): Promise<PingAnswer> {
  const email = await requireUser({ own: true });
  const stop: PingAnswer = { track: false, waitMs: 0, inside: null };
  try {
    const { me, settings } = await rosterPersonOf(email);
    if (!settings.tracking_on || !me?.shift) return stop;
    if (!agreed((await getWfConsents())[email.toLowerCase()])) return stop;
    const moment = shiftMoment(me.shift, Date.now(), settings.early_mins);
    if (moment.phase !== "on" && moment.phase !== "early") {
      // before today's shift: look again when its run-up begins. After it, or on a day off, there is nothing more to read today
      if (moment.phase !== "before") return stop;
      return { ...stop, waitMs: Math.max(60_000, Math.min(LOOK_AGAIN_MS, moment.startMs - settings.early_mins * 60_000 - Date.now())) };
    }
    const everyMs = settings.ping_every_mins * 60_000;
    const go: PingAnswer = { track: true, waitMs: everyMs, inside: null };
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const lat = num(reading?.lat);
    const lng = num(reading?.lng);
    const acc = num(reading?.acc);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return go;
    // too rough to say where the phone is: try again in a minute instead of keeping a wrong place
    if (acc !== null && acc > ATTENDANCE_MAX_ACC_M) return { ...go, waitMs: 60_000 };
    const place = await ownPlace(email);
    if (!place) return stop;
    const where = against(place, lat, lng, acc);
    await recordPing({ email, employee_id: me.id, day: moment.day, shift: me.shift, lat, lng, acc, place: place.id, dist: where.dist, inside: where.inside }, everyMs * 0.6);
    return { ...go, inside: where.inside };
  } catch {
    return stop;
  }
}

// ---- pay status ----

const PAYROLL = "/workforce/payroll";

/** Starts the month's status sheet: everyone on the payroll file of that month, as Pending. People already on it keep their status. */
export async function startPayrunAction(formData: FormData) {
  const by = await runner(formData, PAYROLL);
  const period = field(formData, "period");
  const page = `${PAYROLL}?period=${encodeURIComponent(period)}`;
  const employees = /^\d{4}-(0[1-9]|1[0-2])$/.test(period) ? await cycleEmployees(period) : [];
  if (!employees.length) redirect(`${PAYROLL}?e=pay-period`);
  const now = new Date().toISOString();
  try {
    await changeDoc<WfPayrunDoc>(
      wfPayrunKey(period),
      { rows: {} },
      (doc) => {
        const rows = { ...(doc.rows || {}) };
        for (const e of employees) rows[String(e.id).trim()] ??= { status: "pending", paid_on: "", by, at: now };
        return { rows, started_by: doc.started_by || by, started_at: doc.started_at || now };
      },
      by,
    );
  } catch (e) {
    redirect(`${page}&e=${code(e)}`);
  }
  redirect(`${page}&ok=pay-started`);
}

/** Sets the ticked people to Pending, Processing or Paid. A person newly marked Paid gets an alert that holds no amount. */
export async function setPayStatusAction(formData: FormData) {
  const by = await runner(formData, PAYROLL);
  const period = field(formData, "period");
  const page = `${PAYROLL}?period=${encodeURIComponent(period)}`;
  const status = field(formData, "status") as WfPayStatus;
  const ids = [...new Set(formData.getAll("ids").map((v) => String(v).trim()).filter(Boolean))];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || !(WF_PAY_STATUSES as readonly string[]).includes(status)) redirect(`${PAYROLL}?e=pay-period`);
  if (!ids.length) redirect(`${page}&e=pay-none`);
  const today = pktToday();
  const paidOn = status === "paid" ? field(formData, "paid_on") || today : "";
  if (status === "paid" && (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > today)) redirect(`${page}&e=pay-date`);
  const onFile = new Set((await cycleEmployees(period)).map((e) => String(e.id).trim()));
  if (!onFile.size) redirect(`${PAYROLL}?e=pay-period`);
  const now = new Date().toISOString();
  const newlyPaid: string[] = [];
  try {
    await changeDoc<WfPayrunDoc>(
      wfPayrunKey(period),
      { rows: {} },
      (doc) => {
        const rows = { ...(doc.rows || {}) };
        newlyPaid.length = 0;
        for (const id of ids.filter((x) => onFile.has(x))) {
          if (status === "paid" && rows[id]?.status !== "paid") newlyPaid.push(id);
          rows[id] = { status, paid_on: paidOn, by, at: now };
        }
        return { ...doc, rows };
      },
      by,
    );
  } catch (e) {
    redirect(`${page}&e=${code(e)}`);
  }
  if (newlyPaid.length) {
    const roster = await getRoster();
    const to = roster.people.filter((p) => newlyPaid.includes(p.id) && p.email).map((p) => p.email);
    const month = new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    if (to.length) await sendAlert(`Salary paid: ${month}`, "Your salary for this month was marked as paid. The details are on My profile, My pay.", { url: "/profile?tab=pay", kind: "payroll" }, to);
  }
  redirect(`${page}&ok=pay-saved`);
}

// ---- evaluations ----

/** A manager's scores for one person and month. A later one for the same person and month takes the place of the one before. */
export async function saveReviewAction(formData: FormData) {
  const by = await manager(formData, "/workforce/performance");
  const month = field(formData, "month");
  const id = field(formData, "employee_id");
  const page = field(formData, "back") || `/workforce/performance?month=${encodeURIComponent(month)}`;
  const roster = await getRoster();
  const who = roster.people.find((p) => p.id === id);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !who) back(formData, page, "e=employee");
  if (who.email && who.email === by.toLowerCase()) back(formData, page, "e=review-own");
  const scores = cleanScores(Object.fromEntries(roster.settings.criteria.map((c) => [c.id, formData.get(`score_${c.id}`)])), roster.settings.criteria);
  if (!Object.keys(scores).length) back(formData, page, "e=review-scores");
  const shared = formData.get("shared") === "on";
  try {
    await changeDoc<WfReviewDoc>(
      wfReviewsKey(month),
      { reviews: [] },
      (doc) => ({
        reviews: [
          ...(doc.reviews || []).filter((r) => !(r.employee_id === id && r.by === by.toLowerCase())),
          { id: newId("rv"), employee_id: id, scores, comment: field(formData, "comment").slice(0, 1500), shared, by: by.toLowerCase(), at: new Date().toISOString() },
        ],
      }),
      by,
    );
  } catch (e) {
    back(formData, page, `e=${code(e)}`);
  }
  if (shared && who.email) {
    await sendAlert("New performance feedback", `${person(by)?.name || "Your manager"} wrote your evaluation for ${month}. It is on My workspace.`, { url: "/my#performance", kind: "activity" }, [who.email]);
  }
  back(formData, page, "ok=review");
}

// ---- announcements and the person's own alerts ----

/** An announcement to everyone, a department, or the people picked. It goes to the logins linked to those employees. */
export async function announceAction(formData: FormData) {
  const by = await manager(formData, "/notifications");
  const title = field(formData, "title").slice(0, 160);
  const body = field(formData, "body").slice(0, 3000);
  if (!title) redirect("/notifications?e=announce-text");
  const scope = field(formData, "scope");
  const picked = new Set(formData.getAll("people").map((v) => String(v).toLowerCase()));
  const roster = await getRoster();
  const to = [
    ...new Set(
      roster.people
        .filter((p) => p.email && (scope === "all" || (scope.startsWith("dept:") && p.department === scope.slice(5)) || (scope === "people" && picked.has(p.email))))
        .map((p) => p.email),
    ),
  ];
  if (!to.length) redirect("/notifications?e=announce-none");
  await sendAlert(title, `${body}${body ? "\n\n" : ""}From ${person(by)?.name || by}`, { url: "/notifications", kind: "announcement", priority: formData.get("urgent") === "on" ? "high" : "default" }, to);
  redirect("/notifications?ok=announced");
}

/** Marks the person's own alerts as read, up to the newest one the page showed. */
export async function readAllAlertsAction(formData: FormData) {
  const email = await requireUser({ own: true });
  const last = Number(field(formData, "last"));
  if (Number.isSafeInteger(last) && last > 0) await markRead(email, last);
  redirect("/notifications?ok=read");
}

// ---- the task agents: a manager writes what needs doing, the agents split it into tasks and pick the people ----

const TASKS = "/workforce/tasks";
const EMPTY_PLAN: WfTaskPlan = { brief: "", team: "general", at: "", by: "", items: [], steps: [] };

/** Makes the task of one planned item for its owner, and tells the owner. */
async function givePlanned(item: WfPlanItem, team: string, by: string): Promise<string> {
  const taskId = await addTask({ title: item.text, team, owner: item.owner, due: item.due, priority: item.priority, description: item.quote ? `From what ${person(by)?.name || by} wrote: "${item.quote}"` : "" }, by);
  if (item.owner !== by.toLowerCase()) {
    await sendAlert(`New task: ${item.text.slice(0, 80)}`, `Given by ${person(by)?.name || by}.${item.due ? ` Due ${item.due}.` : ""}`, { url: `/tasks/${taskId}`, kind: "task" }, [item.owner]);
  }
  return taskId;
}

/**
 * Runs the task agents on what the manager wrote and keeps their plan for the manager to check. With "assign" ticked the
 * clear tasks (a named person the agents were sure of, found in the manager's words) are given out now.
 */
export async function planTasksAction(formData: FormData) {
  const email = await manager(formData, TASKS);
  const brief = field(formData, "brief").slice(0, TASK_BRIEF_MAX);
  if (brief.length < 20) redirect(`${TASKS}?e=plan-short#plan`);
  const team = (TEAMS as readonly string[]).includes(field(formData, "team")) ? field(formData, "team") : "general";
  let run: Awaited<ReturnType<typeof runTaskAgents>>;
  try {
    run = await runTaskAgents({ brief, today: pktToday(), people: await agentPeople() });
  } catch (e) {
    redirect(`${TASKS}?e=${why(e) === "missing-key" ? "plan-key" : "plan-failed"}#plan`);
  }
  if (!run.actions.length) redirect(`${TASKS}?e=plan-none#plan`);
  const items: WfPlanItem[] = run.actions.map((a) => ({ id: newId("p"), ...a }));
  const given = new Set<string>();
  if (formData.get("assign") === "on") {
    for (const item of items.filter(isClear)) {
      try {
        await givePlanned(item, team, email);
        given.add(item.id);
      } catch {
        // left in the plan: the manager can give it from the page
      }
    }
  }
  const left = items.filter((i) => !given.has(i.id));
  try {
    await changeDoc<WfTaskPlan>(wfPlanKey(email), EMPTY_PLAN, () => ({ brief, team, at: new Date().toISOString(), by: email.toLowerCase(), items: left, steps: run.steps }), email);
  } catch (e) {
    redirect(`${TASKS}?e=${code(e)}#plan`);
  }
  redirect(`${TASKS}?ok=${!left.length ? "plan-given" : given.size ? "plan-some" : "plan"}#plan`);
}

/** Gives out the ticked tasks of the manager's plan, as the manager left them on the screen: the words, the person, the date and the priority. */
export async function givePlanAction(formData: FormData) {
  const email = await manager(formData, TASKS);
  const plan = await getTaskPlan(email);
  if (!plan) redirect(`${TASKS}?e=missing`);
  const known = new Set(directory().filter((p) => p.active).map((p) => p.email));
  const given = new Set<string>();
  let ticked = 0;
  for (const item of plan.items) {
    if (formData.get(`pick_${item.id}`) !== "on") continue;
    ticked++;
    const owner = field(formData, `owner_${item.id}`).toLowerCase();
    if (!known.has(owner)) continue;
    const due = field(formData, `due_${item.id}`);
    const priority = field(formData, `priority_${item.id}`) as Task["priority"];
    try {
      await givePlanned(
        { ...item, owner, text: field(formData, `text_${item.id}`).slice(0, 200) || item.text, due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : "", priority: TASK_PRIORITIES.includes(priority) ? priority : item.priority },
        plan.team,
        email,
      );
      given.add(item.id);
    } catch {
      // stays in the plan
    }
  }
  if (!ticked) redirect(`${TASKS}?e=plan-pick#plan`);
  if (!given.size) redirect(`${TASKS}?e=plan-owner#plan`);
  try {
    await changeDoc<WfTaskPlan>(wfPlanKey(email), EMPTY_PLAN, (d) => ({ ...d, items: d.items.filter((i) => !given.has(i.id)) }), email);
  } catch (e) {
    redirect(`${TASKS}?e=${code(e)}#plan`);
  }
  redirect(`${TASKS}?ok=${given.size < plan.items.length ? "plan-some" : "plan-given"}#plan`);
}

/** Throws the manager's plan away. Tasks already given from it stay. */
export async function dropPlanAction(formData: FormData) {
  const email = await manager(formData, TASKS);
  try {
    await changeDoc<WfTaskPlan>(wfPlanKey(email), EMPTY_PLAN, (d) => ({ ...d, items: [] }), email);
  } catch (e) {
    redirect(`${TASKS}?e=${code(e)}#plan`);
  }
  redirect(`${TASKS}?ok=plan-dropped`);
}
