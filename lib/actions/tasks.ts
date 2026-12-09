"use server";

import type { Task } from "@/lib/types";
import { redirect } from "next/navigation";
import { addTask, setTask } from "@/lib/records/tasks";
import { requireModule } from "@/lib/access";

export async function createTask(formData: FormData) {
  await requireModule("tasks");
  try {
    await addTask({
      title: String(formData.get("title") || ""),
      team: String(formData.get("team") || ""),
      owner: String(formData.get("owner") || ""),
      due: String(formData.get("due") || ""),
      priority: String(formData.get("priority") || ""),
    });
  } catch {
    redirect("/tasks?e=1");
  }
  redirect("/tasks");
}

export async function moveTask(formData: FormData) {
  await requireModule("tasks");
  const status = String(formData.get("status") || "") as Task["status"];
  try {
    await setTask(String(formData.get("id") || ""), status);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect("/tasks");
}
