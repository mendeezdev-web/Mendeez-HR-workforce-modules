// The task list's rules, free of any database or page code, so the parity tests can run them against live's rules
// (lib/parity/live-tasks-rules.mjs). Extracted unchanged from lib/records/tasks.ts, lib/live/consultant.ts and
// app/tasks/page.tsx: those files now call these functions and behave as before.
import { TASK_STATUSES, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";

/** The Tasks page order: priority (high first), then due date; no due date last. (was lib/records/tasks.ts listTasks) */
export function sortTasks(tasks: Task[]): Task[] {
  const rank = { high: 0, medium: 1, low: 2 };
  return [...tasks].sort((a, b) => rank[a.priority] - rank[b.priority] || (a.due || "9999").localeCompare(b.due || "9999"));
}

/** The Tasks page's two lists: everything not done is "open". (was app/tasks/page.tsx) */
export function splitTasks(tasks: Task[]): { open: Task[]; done: Task[] } {
  return { open: tasks.filter((t) => t.status !== "done"), done: tasks.filter((t) => t.status === "done") };
}

/** Today's date in Pakistan (UTC+5) as YYYY-MM-DD. (was lib/live/consultant.ts) */
export function pktDay(nowMs: number): string {
  return new Date(nowMs + 5 * 3600000).toISOString().slice(0, 10);
}

/** Overdue = has a due date before today; done tasks are never listed as overdue by the caller. (was lib/live/consultant.ts) */
export function isOverdue(due: string, today: string): boolean {
  return Boolean(due) && due < today;
}

/** What the consultant page shows for a task: blocked, overdue, or nothing. Done tasks are skipped. (was lib/live/consultant.ts) */
export function consultantKind(t: Pick<Task, "status" | "due">, today: string): "Blocked task" | "Overdue task" | null {
  if (t.status === "done") return null;
  const overdue = isOverdue(t.due, today);
  if (t.status !== "blocked" && !overdue) return null;
  return t.status === "blocked" ? "Blocked task" : "Overdue task";
}

/** Checks and trims a new task the way "Add task" does; null when it would be refused. (was lib/records/tasks.ts addTask) */
export function cleanNewTask(input: { title: string; team: string; owner: string; due: string; priority: string }) {
  const title = input.title.trim().slice(0, 180);
  const team = TEAMS.find((t) => t === input.team);
  const priority = input.priority === "high" || input.priority === "low" ? input.priority : "medium";
  if (!title || !team) return null;
  return {
    title,
    team,
    owner: input.owner.trim().slice(0, 80),
    due: /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : "",
    priority,
  };
}

/** Whether a status change is accepted. (was lib/records/tasks.ts setTask) */
export function isTaskStatus(status: string): boolean {
  return (TASK_STATUSES as readonly string[]).includes(status);
}
