// Performance, pure: what a person's tasks say, and what their manager scored. Location is not part of any figure here:
// a person is judged on their work and on the criteria set on Workforce > Settings, which everyone can read.
import type { Task, WfCriterion, WfReview, WfTaskStats } from "@/lib/types";

const addr = (e: string) => e.trim().toLowerCase();

/** The people a task is for: the person it is assigned to, and the others on it. */
export function taskPeople(t: Pick<Task, "owner" | "assignees">): string[] {
  return [...new Set([t.owner, ...(t.assignees || [])].map(addr).filter(Boolean))];
}

export const isTaskFor = (t: Pick<Task, "owner" | "assignees">, email: string) => !!addr(email) && taskPeople(t).includes(addr(email));

const open = (t: Pick<Task, "status">) => t.status !== "done" && t.status !== "cancelled";

/**
 * The month a task counts in: the month it is due, or for a task without a date the month it was made. So a task is
 * counted once, in the month it was meant for, however late it was finished.
 */
export function taskMonth(t: Pick<Task, "due" | "at">): string {
  return (t.due || new Date(Date.parse(t.at) + 5 * 3_600_000).toISOString()).slice(0, 7);
}

/**
 * One person's figures over `tasks` (give the tasks of one month for a month's figures). A cancelled task is left out of
 * the completion rate. "on_time" is the share of the finished tasks with a due date that were finished by that date.
 */
export function taskStats(tasks: Task[], email: string, today: string): WfTaskStats {
  const mine = tasks.filter((t) => isTaskFor(t, email));
  const done = mine.filter((t) => t.status === "done");
  const cancelled = mine.filter((t) => t.status === "cancelled").length;
  const live = mine.length - cancelled;
  const dated = done.filter((t) => t.due && t.completedAt);
  const inTime = dated.filter((t) => new Date(Date.parse(t.completedAt) + 5 * 3_600_000).toISOString().slice(0, 10) <= t.due);
  return {
    assigned: mine.length,
    completed: done.length,
    pending: mine.filter(open).length,
    overdue: mine.filter((t) => open(t) && !!t.due && t.due < today).length,
    cancelled,
    rate: live > 0 ? Math.round((done.length / live) * 100) : null,
    on_time: dated.length > 0 ? Math.round((inTime.length / dated.length) * 100) : null,
  };
}

/** The same figures for everyone together. */
export function teamStats(tasks: Task[], today: string): WfTaskStats {
  const done = tasks.filter((t) => t.status === "done");
  const cancelled = tasks.filter((t) => t.status === "cancelled").length;
  const live = tasks.length - cancelled;
  const dated = done.filter((t) => t.due && t.completedAt);
  const inTime = dated.filter((t) => new Date(Date.parse(t.completedAt) + 5 * 3_600_000).toISOString().slice(0, 10) <= t.due);
  return {
    assigned: tasks.length,
    completed: done.length,
    pending: tasks.filter(open).length,
    overdue: tasks.filter((t) => open(t) && !!t.due && t.due < today).length,
    cancelled,
    rate: live > 0 ? Math.round((done.length / live) * 100) : null,
    on_time: dated.length > 0 ? Math.round((inTime.length / dated.length) * 100) : null,
  };
}

/** A manager's score out of 5, to one decimal: each criterion by its weight. Criteria without a score are left out; null when none has one. */
export function reviewScore(scores: Record<string, number>, criteria: WfCriterion[]): number | null {
  let sum = 0;
  let weight = 0;
  for (const c of criteria) {
    const v = scores[c.id];
    if (!Number.isFinite(v) || v < 1 || v > 5 || c.weight <= 0) continue;
    sum += v * c.weight;
    weight += c.weight;
  }
  return weight > 0 ? Math.round((sum / weight) * 10) / 10 : null;
}

/** The scores of a form: whole numbers 1 to 5 for the criteria that exist. Anything else is dropped. */
export function cleanScores(input: Record<string, unknown>, criteria: WfCriterion[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of criteria) {
    const v = Number(input[c.id]);
    if (Number.isInteger(v) && v >= 1 && v <= 5) out[c.id] = v;
  }
  return out;
}

/** The latest evaluation of each person in a month's document. */
export function latestReviews(reviews: WfReview[]): Map<string, WfReview> {
  const out = new Map<string, WfReview>();
  for (const r of [...reviews].sort((a, b) => a.at.localeCompare(b.at))) out.set(r.employee_id, r);
  return out;
}

/** The criteria as they may be saved: a name, a weight of 1 to 10, at most 12 of them. */
export function cleanCriteria(rows: { id?: string; name: string; weight: number }[]): WfCriterion[] {
  const seen = new Set<string>();
  const out: WfCriterion[] = [];
  for (const r of rows) {
    const name = r.name.trim().slice(0, 60);
    if (!name) continue;
    let id = (r.id || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "c";
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    out.push({ id, name, weight: Math.min(10, Math.max(1, Math.round(Number(r.weight) || 1))) });
  }
  return out.slice(0, 12);
}

/** The last `n` months ending at `month`, oldest first. */
export function monthsBack(month: string, n: number): string[] {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1;
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - (n - 1 - i), 15)).toISOString().slice(0, 7));
}
