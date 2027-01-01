// The task list's rules, free of any database or page code, so the parity tests can run them against live's rules
// (lib/parity/live-tasks-rules.mjs: finance-dashboard/tasks/index.html and api/tasks/save.js). The Tasks page and the task
// records call these.
import { TASK_EXTRA_MAX, TASK_PRIORITIES, TASK_RESPONSE_TYPES, TASK_STATUSES, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";

const PRIORITIES = TASK_PRIORITIES;

/** Neither done nor cancelled: still somebody's work. */
export const isOpenTask = (t: Pick<Task, "status">) => t.status !== "done" && t.status !== "cancelled";

/** The order tasks are kept in, as live keeps them in its file: oldest first, then by id. Every view starts from this. */
export function baseOrder(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/** The two lists of the older Tasks page: everything neither done nor cancelled is "open". */
export function splitTasks(tasks: Task[]): { open: Task[]; done: Task[] } {
  return { open: tasks.filter(isOpenTask), done: tasks.filter((t) => t.status === "done") };
}

/**
 * Who is looking at a task. `shop` is the shop a login is locked to, `admin` whether they manage access, `ownOnly` a
 * staff login, which sees the tasks it gave or was given and no others.
 */
export type TaskViewer = { email: string; shop: string; admin: boolean; ownOnly?: boolean };

const people = (t: Task) => [t.owner, ...(t.assignees || []), t.assignedBy, t.createdBy].map((e) => e.trim().toLowerCase()).filter(Boolean);

/**
 * Head office sees every task. A shop login sees only its own shop's: given to, or given by, a login of that shop. A
 * staff login sees only its own.
 */
export function canSeeTask(t: Task, me: TaskViewer, shopOf: (email: string) => string): boolean {
  if (me.ownOnly) return people(t).includes(me.email.toLowerCase());
  if (!me.shop) return true;
  return people(t).some((e) => e === me.email.toLowerCase() || shopOf(e) === me.shop);
}

/** Only the person who gave a task, the person it is assigned to, or an admin changes it. */
export function canEditTask(t: Task, me: TaskViewer): boolean {
  return me.admin || people(t).includes(me.email.toLowerCase());
}

/** Today's date in Pakistan (UTC+5) as YYYY-MM-DD. */
export function pktDay(nowMs: number): string {
  return new Date(nowMs + 5 * 3600000).toISOString().slice(0, 10);
}

/** Overdue = has a due date before today; done tasks are never listed as overdue by the caller. */
export function isOverdue(due: string, today: string): boolean {
  return Boolean(due) && due < today;
}

/** The six counts over the Tasks screen (live's computeKpis): overdue, to do, in progress, blocked, done in the last 30 days, mine. */
export function taskKpis(tasks: Task[], me: string, nowMs: number) {
  const today = pktDay(nowMs);
  const since = nowMs - 30 * 24 * 60 * 60 * 1000;
  const who = me.trim().toLowerCase();
  return {
    overdue: tasks.filter((t) => isOpenTask(t) && isOverdue(t.due, today)).length,
    todo: tasks.filter((t) => t.status === "todo").length,
    doing: tasks.filter((t) => t.status === "doing").length,
    blocked: tasks.filter((t) => t.status === "blocked").length,
    done: tasks.filter((t) => t.status === "done" && t.completedAt && Date.parse(t.completedAt) > since).length,
    mine: tasks.filter((t) => isOpenTask(t) && (t.owner.toLowerCase() === who || (t.assignees || []).includes(who))).length,
  };
}

export type TaskView = { search?: string; assignee?: string; team?: string; status?: string; priority?: string; sort?: string; /** for the "overdue" status */ today?: string };

/** live's screen defaults: open tasks, sorted by due date, assigned to the signed-in person. */
export const DEFAULT_TASK_VIEW = { status: "open", sort: "due" } as const;

/** The screen's filters (live's render): search over title, description and notes; assignee; team; status ("open" = not done); priority. */
export function filterTasks(tasks: Task[], f: TaskView): Task[] {
  const search = (f.search || "").toLowerCase();
  let rows = tasks.slice();
  if (search) rows = rows.filter((t) => t.title.toLowerCase().includes(search) || t.description.toLowerCase().includes(search) || t.notes.toLowerCase().includes(search));
  if (f.assignee) rows = rows.filter((t) => t.owner.toLowerCase() === f.assignee!.toLowerCase() || (t.assignees || []).includes(f.assignee!.toLowerCase()));
  if (f.team) rows = rows.filter((t) => t.team === f.team);
  if (f.status === "open") rows = rows.filter(isOpenTask);
  else if (f.status === "overdue") rows = rows.filter((t) => isOpenTask(t) && isOverdue(t.due, f.today || ""));
  else if (f.status) rows = rows.filter((t) => t.status === f.status);
  if (f.priority) rows = rows.filter((t) => t.priority === f.priority);
  return rows;
}

/** The screen's four sorts (live's render), all stable: ties keep the order given (use baseOrder first). */
export function orderTasks(tasks: Task[], sort: string): Task[] {
  const rows = tasks.slice();
  const rank: Record<string, number> = { urgent: -1, high: 0, medium: 1, low: 2 };
  const dueMs = (t: Task) => (t.due ? Date.parse(t.due) : Infinity);
  if (sort === "due") rows.sort((a, b) => dueMs(a) - dueMs(b));
  else if (sort === "priority") rows.sort((a, b) => (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1));
  else if (sort === "created") rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  else if (sort === "updated") rows.sort((a, b) => Date.parse(b.updatedAt || b.at) - Date.parse(a.updatedAt || a.at));
  return rows;
}

export type NewTaskInput = {
  title: string;
  team: string;
  owner: string;
  due: string;
  priority: string;
  description?: string;
  notes?: string;
  status?: string;
  responseType?: string;
  sheetUrl?: string;
  /** the other people on the task, besides `owner` */
  assignees?: string[];
};

/** The other people on a task: lower-case emails, once each, never the owner, at most TASK_EXTRA_MAX. */
export function cleanAssignees(values: string[] | undefined, owner: string): string[] {
  const out = new Set<string>();
  for (const v of values || []) {
    const e = String(v || "").trim().toLowerCase().slice(0, 80);
    if (e && e !== owner) out.add(e);
  }
  return [...out].slice(0, TASK_EXTRA_MAX);
}

/**
 * Checks and trims a task the way live's save does (api/tasks/save.js): a title and an assignee are required, status,
 * priority and department are lower-cased and must be on the lists. null when it would be refused. A due date is kept
 * only as YYYY-MM-DD, and the title is cut at 200 characters (live keeps whatever it is given).
 */
export function cleanNewTask(input: NewTaskInput) {
  const title = input.title.trim().slice(0, 200);
  const owner = input.owner.trim().toLowerCase().slice(0, 80);
  const team = TEAMS.find((t) => t === input.team.trim().toLowerCase());
  const priority = (input.priority.trim().toLowerCase() || "medium") as (typeof PRIORITIES)[number];
  const status = (input.status || "todo").trim().toLowerCase();
  const responseType = (input.responseType || "none").trim().toLowerCase();
  if (!title || !owner || !team) return null;
  if (!(PRIORITIES as readonly string[]).includes(priority)) return null;
  if (!isTaskStatus(status)) return null;
  if (!(TASK_RESPONSE_TYPES as readonly string[]).includes(responseType)) return null;
  return {
    title,
    team,
    owner,
    due: /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : "",
    priority,
    status: status as Task["status"],
    description: (input.description || "").trim().slice(0, 4000),
    notes: (input.notes || "").trim().slice(0, 4000),
    response_type: responseType as Task["responseType"],
    sheet_url: (input.sheetUrl || "").trim().slice(0, 500),
    assignees: cleanAssignees(input.assignees, owner),
  };
}

/**
 * What a save changed, as the lines of the task's history ("Status: Pending to Completed"). `nameOf` turns an email into
 * a name. Empty when nothing a reader cares about changed.
 */
export function taskChanges(
  was: Pick<Task, "title" | "owner" | "assignees" | "due" | "priority" | "status">,
  now: { title: string; owner: string; assignees: string[]; due: string; priority: string; status: string },
  nameOf: (email: string) => string = (e) => e,
  label: (kind: "status" | "priority", value: string) => string = (_k, v) => v,
): string[] {
  const out: string[] = [];
  if (was.status !== now.status) out.push(`Status: ${label("status", was.status)} to ${label("status", now.status)}`);
  if (was.priority !== now.priority) out.push(`Priority: ${label("priority", was.priority)} to ${label("priority", now.priority)}`);
  if (was.due !== now.due) out.push(`Due date: ${was.due || "none"} to ${now.due || "none"}`);
  if (was.owner.toLowerCase() !== now.owner.toLowerCase()) out.push(`Assigned to ${nameOf(now.owner)}, was ${nameOf(was.owner) || "nobody"}`);
  const before = new Set((was.assignees || []).map((e) => e.toLowerCase()));
  const after = new Set(now.assignees.map((e) => e.toLowerCase()));
  const added = [...after].filter((e) => !before.has(e));
  const removed = [...before].filter((e) => !after.has(e));
  if (added.length) out.push(`Added: ${added.map(nameOf).join(", ")}`);
  if (removed.length) out.push(`Removed: ${removed.map(nameOf).join(", ")}`);
  if (was.title !== now.title) out.push("Title changed");
  return out;
}

/** Whether a status change is accepted. */
export function isTaskStatus(status: string): boolean {
  return (TASK_STATUSES as readonly string[]).includes(status);
}

/** The completion time after a status change: set when it becomes done (kept if already done), cleared otherwise (live's save). */
export function completedAfter(status: string, was: string, nowIso: string): string {
  if (status !== "done") return "";
  return was || nowIso;
}
