"use server";

import { redirect } from "next/navigation";
import { addTask, setTask, type Task } from "@/lib/records/tasks";
import { requireUser } from "@/lib/session";

export async function createTask(formData: FormData) {
  await requireUser();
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
  await requireUser();
  const status = String(formData.get("status") || "") as Task["status"];
  try {
    await setTask(String(formData.get("id") || ""), status);
  } catch {
    redirect("/tasks?e=1");
  }
  redirect("/tasks");
}
