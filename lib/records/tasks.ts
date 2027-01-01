import { TASK_EVENTS_TABLE } from "@/lib/constants";
import { baseOrder, cleanNewTask, completedAfter, isTaskStatus } from "@/lib/tasks-rules";
import type { NewTaskInput } from "@/lib/tasks-rules";
import type { Task, TaskEvent, TaskRow } from "@/lib/types";
import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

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
    assignees: Array.isArray(r.assignees) ? r.assignees.map((e) => String(e).toLowerCase()) : [],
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

/**
 * The columns of a cleaned task. `assignees` is a column of 0034_workforce.sql: it is sent only when there is somebody
 * to keep or to take off, so a task for one person still saves before that file is run.
 */
function columns(clean: NonNullable<ReturnType<typeof cleanNewTask>>, had: string[] = []) {
  const { assignees, ...rest } = clean;
  return assignees.length || had.length ? { ...rest, assignees } : rest;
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

/** Adds a task and gives back its id. `by` is who is adding it (the person who gave the task). */
export async function addTask(input: NewTaskInput, by = ""): Promise<string> {
  const clean = cleanNewTask(input);
  if (!clean) throw new Error("bad-task");
  const now = new Date().toISOString();
  const id = Date.now().toString(36);
  await dbInsert("app_tasks", [
    {
      id,
      ...columns(clean),
      at: now,
      ...(by ? { assigned_by: by.toLowerCase(), created_by: by.toLowerCase(), updated_at: now, updated_by: by.toLowerCase() } : {}),
      ...(clean.status === "done" ? { completed_at: now } : {}),
    },
  ]);
  return id;
}

/** Saves the edit form and gives back the task as it was before. Throws "bad-task" for a refused task and "missing" when the id is gone. */
export async function updateTask(id: string, input: NewTaskInput & { answer?: string }, by: string): Promise<Task> {
  const clean = cleanNewTask(input);
  if (!clean) throw new Error("bad-task");
  const was = await getTask(id);
  if (!was) throw new Error("missing");
  const now = new Date().toISOString();
  const answered = input.answer !== undefined && input.answer.trim() !== was.answer;
  const rows = await dbUpdate<TaskRow>("app_tasks", `id=${eq(id)}`, {
    ...columns(clean, was.assignees),
    updated_at: now,
    updated_by: by.toLowerCase(),
    completed_at: completedAfter(clean.status, was.completedAt, now) || null,
    ...(answered ? { answer: (input.answer || "").trim().slice(0, 4000), answered_at: now, answered_by: by.toLowerCase() } : {}),
  });
  if (rows.length === 0) throw new Error("missing");
  return was;
}

/** Moves a task to another status (the tick box and the status menu). Gives back the task as it was before. */
export async function setTask(id: string, status: Task["status"], by = ""): Promise<Task> {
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
  return was;
}

// ---- comments, links and history (app_task_events, 0034_workforce.sql) ----

const noEvents = (e: unknown) => e instanceof DbError && /\(404\)|PGRST20[025]|42P01|does not exist/.test(e.message);

/** What happened on a task, oldest first. `ready` is false until the table exists. */
export async function taskEvents(taskId: string): Promise<{ ready: boolean; rows: TaskEvent[] }> {
  try {
    return { ready: true, rows: await dbSelect<TaskEvent>(TASK_EVENTS_TABLE, `select=*&task_id=${eq(taskId)}&order=id.asc&limit=1000`) };
  } catch (e) {
    if (noEvents(e)) return { ready: false, rows: [] };
    throw e;
  }
}

/** Adds a comment, a link or a change. False when the table is not there yet: the task itself is saved all the same. */
export async function addTaskEvent(taskId: string, by: string, kind: TaskEvent["kind"], body: string, meta: Record<string, string> = {}): Promise<boolean> {
  try {
    await dbInsert(TASK_EVENTS_TABLE, [{ task_id: taskId, by: by.toLowerCase(), kind, body: body.trim().slice(0, 4000), meta }]);
    return true;
  } catch (e) {
    if (noEvents(e)) return false;
    throw e;
  }
}
