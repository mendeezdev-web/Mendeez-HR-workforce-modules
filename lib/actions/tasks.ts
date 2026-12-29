"use server";

import type { Task } from "@/lib/types";
import { redirect } from "next/navigation";
import { addTask, getTask, setTask, updateTask } from "@/lib/records/tasks";
import { requireModule } from "@/lib/access";
import { editsTask } from "@/lib/task-access";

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
  };
}

/** Stops a change to a task this person neither gave nor was given. The page hides the form; this is the check. */
async function mustEdit(email: string, id: string) {
  const task = await getTask(id).catch(() => null);
  if (!task || !editsTask(email, task)) redirect("/tasks?e=who");
}

export async function createTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  try {
    await addTask(fromForm(formData), email);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect("/tasks?saved=1");
}

/** Saves the edit form of one task. */
export async function saveTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const id = field(formData, "id");
  await mustEdit(email, id);
  try {
    await updateTask(id, { ...fromForm(formData), answer: formData.has("answer") ? field(formData, "answer") : undefined }, email);
  } catch {
    redirect(`/tasks/${encodeURIComponent(id)}?e=1`);
  }
  redirect("/tasks?saved=1");
}

export async function moveTask(formData: FormData) {
  const email = await requireModule("tasks", undefined, { mine: true });
  const status = field(formData, "status") as Task["status"];
  await mustEdit(email, field(formData, "id"));
  try {
    await setTask(field(formData, "id"), status, email);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect(field(formData, "back").startsWith("/tasks") ? field(formData, "back") : "/tasks");
}
