"use server";

import { TASK_PRIORITY_LABEL, TASK_STATUS_LABEL } from "@/lib/constants";
import type { Task } from "@/lib/types";
import { redirect } from "next/navigation";
import { addTask, addTaskEvent, getTask, setTask, updateTask } from "@/lib/records/tasks";
import { person, requireModule } from "@/lib/access";
import { sendAlert } from "@/lib/services/alerts";
import { editsTask } from "@/lib/task-access";
import { cleanNewTask, taskChanges } from "@/lib/tasks-rules";
import { cleanLink } from "@/lib/workforce/meetings";

const field = (formData: FormData, name: string) => String(formData.get(name) || "");

/** The task form's fields, as the rules take them. */
function fromForm(formData: FormData) {
  return {
    title: field(formData, "title"),
    team: field(formData, "team"),
    owner: field(formData, "owner"),
    due: field(formData, "due"),
    priority: field(formData, "priority"),
    description: field(formData, "description"),
    notes: field(formData, "notes"),
    status: field(formData, "status") || "todo",
    responseType: field(formData, "response_type") || "none",
    sheetUrl: field(formData, "sheet_url"),
    // the other people on the task: a form without the picker sends none, which keeps a task for one person as it was
    assignees: formData.getAll("assignees").map(String),
  };
}

const nameOf = (email: string) => (email ? person(email)?.name || email : "");
const label = (kind: "status" | "priority", value: string) => (kind === "status" ? TASK_STATUS_LABEL[value as Task["status"]] : TASK_PRIORITY_LABEL[value as Task["priority"]]) || value;
const taskPage = (id: string) => `/tasks/${encodeURIComponent(id)}`;
/** Back to the page the form was on, when that is a task page or the team's task page. */
const backTo = (formData: FormData, fallback: string) => {
  const to = field(formData, "back");
  return /^\/(tasks|workforce\/tasks)(\/|\?|$)/.test(to) ? to : fallback;
};

/** Stops a change to a task this person neither gave nor was given. The page hides the form; this is the check. */
async function mustEdit(email: string, id: string) {
  const task = await getTask(id).catch(() => null);
  if (!task || !editsTask(email, task)) redirect("/tasks?e=who");
  return task;
}

/** Tells the people a task was given to, except the one who gave it. Never stops the save. */
async function tell(to: string[], by: string, title: string, body: string, id: string) {
  const people = [...new Set(to.map((e) => e.toLowerCase()))].filter((e) => e && e !== by.toLowerCase());
  if (people.length) await sendAlert(title, body, { url: taskPage(id), kind: "task" }, people);
}

export async function createTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const input = fromForm(formData);
  const home = backTo(formData, "/tasks");
  const mark = home.includes("?") ? "&" : "?";
  let id = "";
  try {
    id = await addTask(input, email);
  } catch {
    redirect(`${home}${mark}e=1`);
  }
  const clean = cleanNewTask(input);
  if (clean) {
    await addTaskEvent(id, email, "change", `Task given to ${[clean.owner, ...clean.assignees].map(nameOf).join(", ")}`).catch(() => false);
    await tell([clean.owner, ...clean.assignees], email, `New task: ${clean.title.slice(0, 80)}`, `Given by ${nameOf(email)}.${clean.due ? ` Due ${clean.due}.` : ""} Priority: ${label("priority", clean.priority)}.`, id);
  }
  redirect(`${home}${mark}saved=1`);
}

/** Saves the edit form of one task. */
export async function saveTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const id = field(formData, "id");
  const before = await mustEdit(email, id);
  const input = fromForm(formData);
  try {
    await updateTask(id, { ...input, answer: formData.has("answer") ? field(formData, "answer") : undefined }, email);
  } catch {
    redirect(`${taskPage(id)}?e=1`);
  }
  const clean = cleanNewTask(input);
  if (clean) {
    const lines = taskChanges(before, clean, nameOf, label);
    if (lines.length) await addTaskEvent(id, email, "change", lines.join("\n")).catch(() => false);
    const had = new Set([before.owner, ...before.assignees].map((e) => e.toLowerCase()));
    const added = [clean.owner, ...clean.assignees].filter((e) => !had.has(e));
    await tell(added, email, `New task: ${clean.title.slice(0, 80)}`, `Given by ${nameOf(email)}.${clean.due ? ` Due ${clean.due}.` : ""}`, id);
    if (before.status !== clean.status) await tell([before.createdBy || before.assignedBy, ...[clean.owner, ...clean.assignees].filter((e) => had.has(e))], email, `Task ${label("status", clean.status).toLowerCase()}: ${clean.title.slice(0, 80)}`, `${nameOf(email)} changed it from ${label("status", before.status)}.`, id);
  }
  const home = backTo(formData, "/tasks");
  redirect(`${home}${home.includes("?") ? "&" : "?"}saved=1&ok=saved`);
}

export async function moveTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const status = field(formData, "status") as Task["status"];
  const id = field(formData, "id");
  const before = await mustEdit(email, id);
  try {
    await setTask(id, status, email);
  } catch {
    redirect("/tasks?e=1");
  }
  if (before.status !== status) {
    await addTaskEvent(id, email, "change", `Status: ${label("status", before.status)} to ${label("status", status)}`).catch(() => false);
    await tell([before.createdBy || before.assignedBy, before.owner, ...before.assignees], email, `Task ${label("status", status).toLowerCase()}: ${before.title.slice(0, 80)}`, `${nameOf(email)} changed it from ${label("status", before.status)}.`, id);
  }
  redirect(backTo(formData, "/tasks"));
}

/** A comment or an update on a task, from anyone who may change it. The others on the task get an alert. */
export async function commentTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const id = field(formData, "id");
  const task = await mustEdit(email, id);
  const body = field(formData, "body").trim();
  if (!body) redirect(`${taskPage(id)}?e=task-comment`);
  let kept = false;
  try {
    kept = await addTaskEvent(id, email, "comment", body);
  } catch {
    redirect(`${taskPage(id)}?e=save`);
  }
  if (!kept) redirect(`${taskPage(id)}?e=not-ready`);
  await tell([task.createdBy || task.assignedBy, task.owner, ...task.assignees], email, `Comment on: ${task.title.slice(0, 80)}`, `${nameOf(email)}: ${body.slice(0, 300)}`, id);
  redirect(`${taskPage(id)}?ok=comment`);
}

/** A link to a file kept somewhere else (a sheet, a drive folder, a design), shown on the task as an attachment. */
export async function linkTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const id = field(formData, "id");
  await mustEdit(email, id);
  const url = cleanLink(field(formData, "url"));
  if (!url) redirect(`${taskPage(id)}?e=task-link`);
  let kept = false;
  try {
    kept = await addTaskEvent(id, email, "link", field(formData, "name").trim().slice(0, 160) || url, { url });
  } catch {
    redirect(`${taskPage(id)}?e=save`);
  }
  if (!kept) redirect(`${taskPage(id)}?e=not-ready`);
  redirect(`${taskPage(id)}?ok=link`);
}
