import { baseOrder, cleanNewTask, completedAfter, isTaskStatus } from "@/lib/tasks-rules";
import type { NewTaskInput } from "@/lib/tasks-rules";
import type { Task, TaskRow } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : "");

function fromRow(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    team: r.team,
    owner: r.owner,
    due: r.due,
    priority: r.priority,
    status: r.status,
    at: new Date(r.at).toISOString(),
    description: r.description ?? "",
    assignedBy: r.assigned_by ?? "",
    notes: r.notes ?? "",
    responseType: r.response_type ?? "none",
    sheetUrl: r.sheet_url ?? "",
    answer: r.answer ?? "",
    answeredAt: iso(r.answered_at),
    answeredBy: r.answered_by ?? "",
    createdBy: r.created_by ?? "",
    updatedAt: iso(r.updated_at),
    updatedBy: r.updated_by ?? "",
    completedAt: iso(r.completed_at),
  };
}

/** Every task, in the order they were made (the order every screen view starts from). */
export async function listTasks(): Promise<Task[]> {
  const rows = await dbSelect<TaskRow>("app_tasks");
  return baseOrder(rows.map(fromRow));
}

export async function getTask(id: string): Promise<Task | null> {
  const rows = await dbSelect<TaskRow>("app_tasks", `select=*&id=${eq(id)}`);
  return rows[0] ? fromRow(rows[0]) : null;
}

/** Adds a task. `by` is who is adding it (the person who gave the task). */
export async function addTask(input: NewTaskInput, by = "") {
  const clean = cleanNewTask(input);
  if (!clean) throw new Error("bad-task");
  const now = new Date().toISOString();
  await dbInsert("app_tasks", [
    {
      id: Date.now().toString(36),
      ...clean,
      at: now,
      ...(by ? { assigned_by: by.toLowerCase(), created_by: by.toLowerCase(), updated_at: now, updated_by: by.toLowerCase() } : {}),
      ...(clean.status === "done" ? { completed_at: now } : {}),
    },
  ]);
}

/** Saves the edit form. Throws "bad-task" for a refused task and "missing" when the id is gone. */
export async function updateTask(id: string, input: NewTaskInput & { answer?: string }, by: string) {
  const clean = cleanNewTask(input);
  if (!clean) throw new Error("bad-task");
  const was = await getTask(id);
  if (!was) throw new Error("missing");
  const now = new Date().toISOString();
  const answered = input.answer !== undefined && input.answer.trim() !== was.answer;
  const rows = await dbUpdate<TaskRow>("app_tasks", `id=${eq(id)}`, {
    ...clean,
    updated_at: now,
    updated_by: by.toLowerCase(),
    completed_at: completedAfter(clean.status, was.completedAt, now) || null,
    ...(answered ? { answer: (input.answer || "").trim().slice(0, 4000), answered_at: now, answered_by: by.toLowerCase() } : {}),
  });
  if (rows.length === 0) throw new Error("missing");
}

/** Moves a task to another status (the tick box and the status menu). */
export async function setTask(id: string, status: Task["status"], by = "") {
  if (!isTaskStatus(status)) throw new Error("bad-status");
  const was = await getTask(id);
  if (!was) throw new Error("missing");
  const now = new Date().toISOString();
  const rows = await dbUpdate<TaskRow>("app_tasks", `id=${eq(id)}`, {
    status,
    updated_at: now,
    updated_by: by.toLowerCase(),
    completed_at: completedAfter(status, was.completedAt, now) || null,
  });
  if (rows.length === 0) throw new Error("missing");
}
