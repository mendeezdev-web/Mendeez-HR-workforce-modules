"use server";

import type { Task } from "@/lib/types";
import { redirect } from "next/navigation";
import { addTask, setTask, updateTask } from "@/lib/records/tasks";
import { requireModule } from "@/lib/access";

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

export async function createTask(formData: FormData) {
  const email = await requireModule("tasks");
  try {
    await addTask(fromForm(formData), email);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect("/tasks?saved=1");
}

/** Saves the edit form of one task. */
export async function saveTask(formData: FormData) {
  const email = await requireModule("tasks");
  const id = field(formData, "id");
  try {
    await updateTask(id, { ...fromForm(formData), answer: formData.has("answer") ? field(formData, "answer") : undefined }, email);
  } catch {
    redirect(`/tasks/${encodeURIComponent(id)}?e=1`);
  }
  redirect("/tasks?saved=1");
}

export async function moveTask(formData: FormData) {
  const email = await requireModule("tasks");
  const status = field(formData, "status") as Task["status"];
  try {
    await setTask(field(formData, "id"), status, email);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect(field(formData, "back").startsWith("/tasks") ? field(formData, "back") : "/tasks");
}
