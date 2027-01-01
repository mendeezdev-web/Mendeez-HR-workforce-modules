// HR & Workforce, the stored side: settings, the roster, who agreed to location, the location rows and the day rows.
// Server-only. The rules are in lib/workforce/*.ts.
//
// The roster is the payroll file: everyone on the latest cycle whom HR has not marked as left. What a person can do in
// the app (tasks, meetings, alerts, location) goes by their login, so an employee is joined to a login through the
// employee ID HR put on it (Users > Staff logins). An employee without a login is still listed; they just have no
// tasks, alerts or location until a login is linked.
import {
  ATTENDANCE_ACC_ALLOW_M,
  ATTENDANCE_MAX_ACC_M,
  DEFAULT_WF_SETTINGS,
  WF_CONSENTS_KEY,
  WF_DEVICES_KEY,
  WF_CONSENT_VERSION,
  WF_DAYS_TABLE,
  WF_PINGS_TABLE,
  WF_PROFILES_KEY,
  WF_SETTINGS_KEY,
  wfPayrunKey,
  wfPlanKey,
  wfReviewsKey,
} from "@/lib/constants";
import type { AttendancePlace, WfConsent, WfDay, WfDevice, WfPayrunDoc, WfPerson, WfPing, WfProfile, WfReviewDoc, WfSettings, WfShift, WfTaskPlan } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { directory, shopLock } from "@/lib/access";
import { DbError, dbDelete, dbInsert, dbInsertIgnore, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { readAppConfig } from "@/lib/live/app-config";
import { addDays, pktToday } from "@/lib/hr/leave";
import { getHr } from "@/lib/live/hr";
import { changeDoc, getLeaveDoc, getPolicy } from "@/lib/live/hr-docs";
import { getHrLeavers } from "@/lib/live/hr-leavers";
import { haversine } from "@/lib/photo-walk/defs";
import { allPlaces, attendanceOfMonth, attendanceOn } from "@/lib/services/staff-attendance";
import { readStaffLogins } from "@/lib/services/staff-logins";
import { listTasks } from "@/lib/records/tasks";
import { isOpenTask } from "@/lib/tasks-rules";
import { type BoardLine, boardFor, isHoliday, onLeaveOn } from "@/lib/workforce/board";
import type { AgentPerson } from "@/lib/workforce/meeting-agents";
import { taskPeople } from "@/lib/workforce/performance";
import { tokenHash } from "@/lib/workforce/phone";
import { shiftMoment, shiftOf } from "@/lib/workforce/shifts";

/** True when a table of 0034_workforce.sql is not there yet. */
export function wfMissing(e: unknown): boolean {
  return e instanceof DbError && /\(404\)|PGRST20[025]|42P01|does not exist/.test(e.message);
}

// ---- settings ----

/** Stored settings may predate a field: each missing one comes from the default. */
export function withWfDefaults(s: Partial<WfSettings> | null): WfSettings {
  const d = DEFAULT_WF_SETTINGS;
  if (!s) return d;
  return {
    ...d,
    ...s,
    shifts: Array.isArray(s.shifts) ? s.shifts : d.shifts,
    assign: s.assign && typeof s.assign === "object" ? s.assign : {},
    criteria: Array.isArray(s.criteria) && s.criteria.length ? s.criteria : d.criteria,
  };
}

export async function getWfSettings(): Promise<WfSettings> {
  return withWfDefaults(await readAppConfig<WfSettings>(WF_SETTINGS_KEY));
}

/** Changes the settings from a fresh read (lib/live/hr-docs.ts changeDoc). `edit` returns a string to refuse. */
export async function changeWfSettings(edit: (s: WfSettings) => WfSettings | string, by: string): Promise<WfSettings> {
  return changeDoc<WfSettings>(
    WF_SETTINGS_KEY,
    DEFAULT_WF_SETTINGS,
    (doc) => {
      const next = edit(withWfDefaults(doc));
      return typeof next === "string" ? next : { ...next, updated_at: new Date().toISOString(), updated_by: by };
    },
    by,
  );
}

// ---- profiles and consent ----

export async function getWfProfiles(): Promise<Record<string, WfProfile>> {
  return (await readAppConfig<Record<string, WfProfile>>(WF_PROFILES_KEY)) || {};
}

export async function changeWfProfile(employeeId: string, edit: (p: WfProfile) => WfProfile, by: string): Promise<void> {
  await changeDoc<Record<string, WfProfile>>(
    WF_PROFILES_KEY,
    {},
    (doc) => ({ ...doc, [employeeId]: { ...edit(doc[employeeId] || {}), updated_at: new Date().toISOString(), updated_by: by } }),
    by,
  );
}

export async function getWfConsents(): Promise<Record<string, WfConsent>> {
  return (await readAppConfig<Record<string, WfConsent>>(WF_CONSENTS_KEY)) || {};
}

/** True when this login agreed to the present words of the location notice and has not taken it back. */
export function agreed(c: WfConsent | null | undefined): boolean {
  return !!c && c.agreed && c.version === WF_CONSENT_VERSION;
}

/** `closed` is the second agreement: readings by the Android app while it is closed. It never stands without the first. */
export async function saveConsent(email: string, yes: boolean, closed = false): Promise<void> {
  const me = email.toLowerCase();
  await changeDoc<Record<string, WfConsent>>(WF_CONSENTS_KEY, {}, (doc) => ({ ...doc, [me]: { agreed: yes, version: WF_CONSENT_VERSION, at: new Date().toISOString(), ...(yes && closed ? { closed: true } : {}) } }), email);
}

// ---- the phones of the Android app ----

/** Makes the key of this person's phone and keeps its hash. A person has one such phone: an earlier key stops working. */
export async function addDevice(email: string): Promise<string> {
  const me = email.toLowerCase();
  const token = randomBytes(32).toString("base64url");
  await changeDoc<Record<string, WfDevice>>(WF_DEVICES_KEY, {}, (doc) => ({ ...Object.fromEntries(Object.entries(doc).filter(([, d]) => d.email !== me)), [tokenHash(token)]: { email: me, at: new Date().toISOString() } }), email);
  return token;
}

/** Forgets this person's phone: its key stops working, and the app on it stops at its next look. */
export async function dropDevices(email: string): Promise<void> {
  const me = email.toLowerCase();
  await changeDoc<Record<string, WfDevice>>(WF_DEVICES_KEY, {}, (doc) => Object.fromEntries(Object.entries(doc).filter(([, d]) => d.email !== me)), email);
}

/** Whose phone a key is, or "" for a key that is not known (any more). */
export async function deviceEmail(token: string): Promise<string> {
  if (!token) return "";
  return ((await readAppConfig<Record<string, WfDevice>>(WF_DEVICES_KEY)) || {})[tokenHash(token)]?.email || "";
}

/** When this person turned their phone on, or "" when they have not. Read now, not from the cache, so the page shows a change at once. */
export async function deviceOf(email: string): Promise<string> {
  const me = email.toLowerCase();
  try {
    return Object.values((await readAppConfig<Record<string, WfDevice>>(WF_DEVICES_KEY, { fresh: true })) || {}).find((d) => d.email === me)?.at || "";
  } catch {
    return "";
  }
}

// ---- the roster ----

export type Roster = { ok: boolean; reason: string; people: WfPerson[]; settings: WfSettings };

/** Everyone on the latest payroll cycle who has not left, with their login, shift and profile. Never throws. */
export async function getRoster(): Promise<Roster> {
  const [hr, leavers, logins, profiles, settings] = await Promise.all([getHr(), getHrLeavers(), readStaffLogins(), getWfProfiles(), getWfSettings()]);
  if (!hr.ok) return { ok: false, reason: hr.reason, people: [], settings };
  const emailOf = new Map<string, string>();
  for (const [email, login] of Object.entries(logins)) {
    const id = String(login.employee_id || "").trim();
    if (id && !emailOf.has(id)) emailOf.set(id, email);
  }
  const people = hr.data.employees
    .filter((e) => !leavers.rows[String(e.id).trim()])
    .map((e): WfPerson => {
      const id = String(e.id).trim();
      return {
        id,
        name: e.name,
        designation: e.designation || "",
        department: e.department || "",
        branch: e.branch || "",
        joined: e.doj,
        email: emailOf.get(id) || "",
        shift: shiftOf(settings, id),
        profile: profiles[id] || {},
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, reason: "", people, settings };
}

/** The employee behind a login, or null when HR has not linked it to one (or the person has left). */
export async function rosterPersonOf(email: string): Promise<{ me: WfPerson | null; settings: WfSettings }> {
  const login = (await readStaffLogins())[email.toLowerCase()];
  const id = String(login?.employee_id || "").trim();
  const roster = await getRoster();
  return { me: id ? roster.people.find((p) => p.id === id) || null : null, settings: roster.settings };
}

// ---- where a person's own place is ----

/** The one shop or office of a login: what HR set on HR > Check-ins, else the shop the login is locked to. */
export async function ownPlace(email: string): Promise<AttendancePlace | null> {
  const login = (await readStaffLogins())[email.toLowerCase()];
  const id = login?.place || shopLock(email);
  if (!id) return null;
  const { offices, shops } = await allPlaces();
  return [...offices, ...shops].find((p) => p.id === id) || null;
}

/** How far a reading is from a place, and whether it counts as inside: the radius plus part of the phone's own error. */
export function against(place: AttendancePlace, lat: number, lng: number, acc: number | null): { dist: number; inside: boolean } {
  const dist = Math.round(haversine(lat, lng, place.lat, place.lng));
  const err = acc !== null && Number.isFinite(acc) ? Math.max(0, acc) : ATTENDANCE_MAX_ACC_M;
  return { dist, inside: dist <= place.radius + Math.min(err, ATTENDANCE_ACC_ALLOW_M) };
}

// ---- location rows ----

const PING_COLS = "id,at,day,email,employee_id,lat,lng,acc,place,dist_m,inside";
const DAY_COLS = "employee_id,day,email,shift_id,shift_start,shift_end,first_in_at,last_in_at,last_at,last_inside,pings,outside";

/**
 * Keeps one reading and brings the person's day row up to date. The first reading inside the place is the automatic
 * sign-in. A reading that comes sooner than `minGapMs` after the one before is dropped (false), so a phone that asks
 * too often does not fill the table; the one that signs the person in is always kept. Throws "not-ready" until
 * 0034_workforce.sql is run.
 */
export async function recordPing(row: { email: string; employee_id: string; day: string; shift: WfShift; lat: number; lng: number; acc: number | null; place: string; dist: number; inside: boolean }, minGapMs = 0): Promise<boolean> {
  const at = new Date().toISOString();
  const email = row.email.toLowerCase();
  const ping = { at, day: row.day, email, employee_id: row.employee_id, lat: row.lat, lng: row.lng, acc: row.acc, place: row.place, dist_m: row.dist, inside: row.inside };
  try {
    const key = `employee_id=${eq(row.employee_id)}&day=${eq(row.day)}`;
    const made = await dbInsertIgnore<WfDay>(
      WF_DAYS_TABLE,
      [{ employee_id: row.employee_id, day: row.day, email, shift_id: row.shift.id, shift_start: row.shift.start, shift_end: row.shift.end, first_in_at: row.inside ? at : null, last_in_at: row.inside ? at : null, last_at: at, last_inside: row.inside, pings: 1, outside: row.inside ? 0 : 1 }],
      "employee_id,day",
    );
    if (made.length) {
      await dbInsert(WF_PINGS_TABLE, [ping]);
      return true;
    }
    const was = (await dbSelect<WfDay>(WF_DAYS_TABLE, `select=${DAY_COLS}&${key}&limit=1`))[0];
    if (!was) return false;
    const signsIn = row.inside && !was.first_in_at;
    if (!signsIn && was.last_at && Date.now() - Date.parse(was.last_at) < minGapMs) return false;
    await dbInsert(WF_PINGS_TABLE, [ping]);
    await dbUpdate(WF_DAYS_TABLE, key, {
      email,
      first_in_at: was.first_in_at || (row.inside ? at : null),
      last_in_at: row.inside ? at : was.last_in_at,
      last_at: at,
      last_inside: row.inside,
      pings: was.pings + 1,
      outside: was.outside + (row.inside ? 0 : 1),
    });
    return true;
  } catch (e) {
    if (wfMissing(e)) throw new Error("not-ready");
    throw e;
  }
}

type Read<T> = { ready: boolean; rows: T[] };

async function read<T>(table: string, query: string): Promise<Read<T>> {
  try {
    return { ready: true, rows: await dbSelect<T>(table, query) };
  } catch (e) {
    if (wfMissing(e)) return { ready: false, rows: [] };
    throw e;
  }
}

/** Everyone's day rows for one day. */
export function daysOn(day: string): Promise<Read<WfDay>> {
  return read<WfDay>(WF_DAYS_TABLE, `select=${DAY_COLS}&day=${eq(day)}&limit=5000`);
}

/** Everyone's day rows from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): Promise<Read<WfDay>> {
  return read<WfDay>(WF_DAYS_TABLE, `select=${DAY_COLS}&day=gte.${from}&day=lte.${to}&order=day.asc&limit=40000`);
}

/** One person's day rows from `from` on, newest first. */
export function daysOf(employeeId: string, from: string): Promise<Read<WfDay>> {
  return read<WfDay>(WF_DAYS_TABLE, `select=${DAY_COLS}&employee_id=${eq(employeeId)}&day=gte.${from}&order=day.desc&limit=400`);
}

/** One person's readings on one day, oldest first. Only for the people lib/workforce/access.ts seesLocation lets in, and the person themselves. */
export function pingsOf(employeeId: string, day: string): Promise<Read<WfPing>> {
  return read<WfPing>(WF_PINGS_TABLE, `select=${PING_COLS}&employee_id=${eq(employeeId)}&day=${eq(day)}&order=at.asc&limit=2000`);
}

/** Deletes the location rows older than `keepDays`. The day rows stay: they hold no place, only times. */
export async function dropOldPings(keepDays: number): Promise<void> {
  const before = new Date(Date.now() - Math.max(1, keepDays) * 86_400_000).toISOString();
  await dbDelete(WF_PINGS_TABLE, `at=lt.${encodeURIComponent(before)}`);
}

/** Deletes one person's readings and day rows: for a person who takes their agreement back and asks for it. */
export async function dropPingsOf(email: string): Promise<void> {
  try {
    await dbDelete(WF_PINGS_TABLE, `email=${eq(email.toLowerCase())}`);
    await dbDelete(WF_DAYS_TABLE, `email=${eq(email.toLowerCase())}`);
  } catch (e) {
    if (!wfMissing(e)) throw e;
  }
}

// ---- evaluations and pay status ----

export async function getReviews(month: string): Promise<WfReviewDoc> {
  const d = await readAppConfig<WfReviewDoc>(wfReviewsKey(month));
  return { reviews: d?.reviews || [] };
}

export async function getPayrun(period: string): Promise<WfPayrunDoc> {
  const d = await readAppConfig<WfPayrunDoc>(wfPayrunKey(period));
  return { ...d, rows: d?.rows || {} };
}

// ---- one reading ----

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
 * One reading from a person's own phone, or with no reading a question: should I be reading now? A reading is kept only
 * when the company's switch is on, the person agreed, they have a shift, and the shift (or its run-up) is running at
 * this moment. Outside that the answer is "stop", and nothing is stored. `closed` is a reading sent by the Android app
 * while it is closed, which also needs the person's second agreement. The open page and the closed app use this one rule.
 */
export async function pingFor(email: string, reading: { lat?: unknown; lng?: unknown; acc?: unknown } | null | undefined, closed: boolean): Promise<PingAnswer> {
  const stop: PingAnswer = { track: false, waitMs: 0, inside: null };
  try {
    const { me, settings } = await rosterPersonOf(email);
    if (!settings.tracking_on || !me?.shift) return stop;
    const consent = (await getWfConsents())[email.toLowerCase()];
    if (!agreed(consent) || (closed && !consent?.closed)) return stop;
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

// ---- the agents ----

/**
 * The people the agents may give work to: every active head-office login (and anyone in `inMeeting`, shop or not), with
 * their job and department from the payroll file and how many open tasks they have. The people of the meeting come first.
 */
export async function agentPeople(inMeeting: ReadonlySet<string> = new Set()): Promise<AgentPerson[]> {
  const [roster, tasks] = await Promise.all([getRoster(), listTasks().catch(() => [])]);
  const jobOf = new Map(roster.people.filter((p) => p.email).map((p) => [p.email, p]));
  const openOf = new Map<string, number>();
  for (const t of tasks.filter(isOpenTask)) for (const e of taskPeople(t)) openOf.set(e, (openOf.get(e) || 0) + 1);
  return directory()
    .filter((p) => p.active && (!p.shop || inMeeting.has(p.email)))
    .map((p) => ({ email: p.email, name: p.name || p.email.split("@")[0], job: jobOf.get(p.email)?.designation || "", department: jobOf.get(p.email)?.department || "", inMeeting: inMeeting.has(p.email), open: openOf.get(p.email) || 0 }))
    .sort((x, y) => Number(y.inMeeting) - Number(x.inMeeting))
    .slice(0, 400);
}

/** The plan the task agents made for this manager and that still has tasks to give out, read now (not from the cache); null when there is none. */
export async function getTaskPlan(email: string): Promise<WfTaskPlan | null> {
  try {
    const d = await readAppConfig<WfTaskPlan>(wfPlanKey(email), { fresh: true });
    return d?.items?.length ? { ...d, steps: d.steps || [] } : null;
  } catch {
    return null;
  }
}

// ---- the attendance board ----

export type Board = { ok: boolean; reason: string; ready: boolean; checkInsReady: boolean; lines: BoardLine[]; settings: WfSettings; people: WfPerson[] };

/** Everyone's day: the roster against the day's location rows, check-ins, approved leave and holidays. */
export async function dayBoard(day: string, nowMs = Date.now()): Promise<Board> {
  const [roster, days, checkIns, policy, leave] = await Promise.all([getRoster(), daysOn(day), attendanceOn(day), getPolicy(), getLeaveDoc(day.slice(0, 4))]);
  const lines = boardFor({ people: roster.people, day, nowMs, earlyMins: roster.settings.early_mins, days: days.rows, checkIns: checkIns.rows, onLeave: onLeaveOn(leave.requests, day), holiday: isHoliday(policy, day) });
  return { ok: roster.ok, reason: roster.reason, ready: days.ready, checkInsReady: checkIns.ready, lines, settings: roster.settings, people: roster.people };
}

/**
 * A run of days for everyone (or for the employee IDs in `only`), one list of lines a person, oldest day first. Days
 * after today are left out. At most 62 days.
 */
export async function rangeBoard(from: string, to: string, only?: string[], nowMs = Date.now()): Promise<Omit<Board, "lines"> & { days: string[]; byPerson: Map<string, BoardLine[]> }> {
  const today = pktToday(nowMs);
  const last = to > today ? today : to;
  const dates: string[] = [];
  for (let d = from; d <= last && dates.length < 62; d = addDays(d, 1)) dates.push(d);
  const [roster, days, policy, leaveA, leaveB, ...months] = await Promise.all([
    getRoster(),
    daysBetween(from, last),
    getPolicy(),
    getLeaveDoc(from.slice(0, 4)),
    from.slice(0, 4) === last.slice(0, 4) ? Promise.resolve(null) : getLeaveDoc(last.slice(0, 4)),
    ...[...new Set(dates.map((d) => d.slice(0, 7)))].map((m) => attendanceOfMonth(m)),
  ]);
  const people = only ? roster.people.filter((p) => only.includes(p.id)) : roster.people;
  const requests = [...leaveA.requests, ...(leaveB?.requests || [])];
  const checkIns = months.flatMap((m) => m.rows);
  const byPerson = new Map<string, BoardLine[]>(people.map((p) => [p.id, []]));
  for (const day of dates) {
    for (const line of boardFor({ people, day, nowMs, earlyMins: roster.settings.early_mins, days: days.rows, checkIns, onLeave: onLeaveOn(requests, day), holiday: isHoliday(policy, day) })) byPerson.get(line.person.id)!.push(line);
  }
  return { ok: roster.ok, reason: roster.reason, ready: days.ready, checkInsReady: months.every((m) => m.ready), settings: roster.settings, people, days: dates, byPerson };
}
