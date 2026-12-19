import { cleanNewTask, isTaskStatus, sortTasks } from "@/lib/tasks-rules";
import type { Task, TaskRow } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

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
  };
}

export async function listTasks(): Promise<Task[]> {
  const rows = await dbSelect<TaskRow>("app_tasks");
  return sortTasks(rows.map(fromRow));
}

export async function addTask(input: { title: string; team: string; owner: string; due: string; priority: string }) {
  const clean = cleanNewTask(input);
  if (!clean) throw new Error("bad-task");
  await dbInsert("app_tasks", [
    {
      id: Date.now().toString(36),
      ...clean,
      status: "todo",
      at: new Date().toISOString(),
    },
  ]);
}

export async function setTask(id: string, status: Task["status"]) {
  if (!isTaskStatus(status)) throw new Error("bad-status");
  const rows = await dbUpdate<TaskRow>("app_tasks", `id=${eq(id)}`, { status });
  if (rows.length === 0) throw new Error("missing");
}
