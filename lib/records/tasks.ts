import { TASK_STATUSES, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

type TaskRow = {
  id: string;
  title: string;
  team: Task["team"];
  owner: string;
  due: string;
  priority: Task["priority"];
  status: Task["status"];
  at: string;
};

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
  const rank = { high: 0, medium: 1, low: 2 };
  const rows = await dbSelect<TaskRow>("app_tasks");
  return rows
    .map(fromRow)
    .sort((a, b) => rank[a.priority] - rank[b.priority] || (a.due || "9999").localeCompare(b.due || "9999"));
}

export async function addTask(input: { title: string; team: string; owner: string; due: string; priority: string }) {
  const title = input.title.trim().slice(0, 180);
  const team = TEAMS.find((t) => t === input.team);
  const priority = input.priority === "high" || input.priority === "low" ? input.priority : "medium";
  if (!title || !team) throw new Error("bad-task");
  await dbInsert("app_tasks", [
    {
      id: Date.now().toString(36),
      title,
      team,
      owner: input.owner.trim().slice(0, 80),
      due: /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : "",
      priority,
      status: "todo",
      at: new Date().toISOString(),
    },
  ]);
}

export async function setTask(id: string, status: Task["status"]) {
  if (!TASK_STATUSES.includes(status)) throw new Error("bad-status");
  const rows = await dbUpdate<TaskRow>("app_tasks", `id=${eq(id)}`, { status });
  if (rows.length === 0) throw new Error("missing");
}
