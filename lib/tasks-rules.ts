// The task list's rules, free of any database or page code, so the parity tests can run them against live's rules
// (lib/parity/live-tasks-rules.mjs: finance-dashboard/tasks/index.html and api/tasks/save.js). The Tasks page, the task
// records and the consultant page all call these.
import { TASK_RESPONSE_TYPES, TASK_STATUSES, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";

const PRIORITIES = ["low", "medium", "high"] as const;

/** The order tasks are kept in, as live keeps them in its file: oldest first, then by id. Every view starts from this. */
export function baseOrder(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/**
 * Whether a login may see and change a task. Head office shares one list; a login locked to a shop only has the tasks
 * it was given, or made itself.
 */
export function mayTask(t: Pick<Task, "owner" | "createdBy" | "assignedBy">, me: string, shop: string): boolean {
  if (!shop) return true;
  const who = me.trim().toLowerCase();
  return !!who && [t.owner, t.createdBy, t.assignedBy].some((e) => String(e || "").trim().toLowerCase() === who);
}

/** The two lists of the older Tasks page: everything not done is "open". */
export function splitTasks(tasks: Task[]): { open: Task[]; done: Task[] } {
  return { open: tasks.filter((t) => t.status !== "done"), done: tasks.filter((t) => t.status === "done") };
}

/** Today's date in Pakistan (UTC+5) as YYYY-MM-DD. */
export function pktDay(nowMs: number): string {
  return new Date(nowMs + 5 * 3600000).toISOString().slice(0, 10);
}

/** Overdue = has a due date before today; done tasks are never listed as overdue by the caller. */
export function isOverdue(due: string, today: string): boolean {
  return Boolean(due) && due < today;
}

/** What the consultant page shows for a task: blocked, overdue, or nothing. Done tasks are skipped. */
export function consultantKind(t: Pick<Task, "status" | "due">, today: string): "Blocked task" | "Overdue task" | null {
  if (t.status === "done") return null;
  const overdue = isOverdue(t.due, today);
  if (t.status !== "blocked" && !overdue) return null;
  return t.status === "blocked" ? "Blocked task" : "Overdue task";
}

/** The six counts over the Tasks screen (live's computeKpis): overdue, to do, in progress, blocked, done in the last 30 days, mine. */
export function taskKpis(tasks: Task[], me: string, nowMs: number) {
  const today = pktDay(nowMs);
  const since = nowMs - 30 * 24 * 60 * 60 * 1000;
  const who = me.trim().toLowerCase();
  return {
    overdue: tasks.filter((t) => t.status !== "done" && isOverdue(t.due, today)).length,
    todo: tasks.filter((t) => t.status === "todo").length,
    doing: tasks.filter((t) => t.status === "doing").length,
    blocked: tasks.filter((t) => t.status === "blocked").length,
    done: tasks.filter((t) => t.status === "done" && t.completedAt && Date.parse(t.completedAt) > since).length,
    mine: tasks.filter((t) => t.owner.toLowerCase() === who && t.status !== "done").length,
  };
}

export type TaskView = { search?: string; assignee?: string; team?: string; status?: string; priority?: string; sort?: string };

/** live's screen defaults: open tasks, sorted by due date, assigned to the signed-in person. */
export const DEFAULT_TASK_VIEW = { status: "open", sort: "due" } as const;

/** The screen's filters (live's render): search over title, description and notes; assignee; team; status ("open" = not done); priority. */
export function filterTasks(tasks: Task[], f: TaskView): Task[] {
  const search = (f.search || "").toLowerCase();
  let rows = tasks.slice();
  if (search) rows = rows.filter((t) => t.title.toLowerCase().includes(search) || t.description.toLowerCase().includes(search) || t.notes.toLowerCase().includes(search));
  if (f.assignee) rows = rows.filter((t) => t.owner.toLowerCase() === f.assignee!.toLowerCase());
  if (f.team) rows = rows.filter((t) => t.team === f.team);
  if (f.status === "open") rows = rows.filter((t) => t.status !== "done");
  else if (f.status) rows = rows.filter((t) => t.status === f.status);
  if (f.priority) rows = rows.filter((t) => t.priority === f.priority);
  return rows;
}

/** The screen's four sorts (live's render), all stable: ties keep the order given (use baseOrder first). */
export function orderTasks(tasks: Task[], sort: string): Task[] {
  const rows = tasks.slice();
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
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
};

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
  };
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
