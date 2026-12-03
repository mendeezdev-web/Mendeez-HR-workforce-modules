"use server";

import { redirect } from "next/navigation";
import { addLook, setLook } from "@/lib/records/looks";
import { requireModule } from "@/lib/access";

export async function createLook(formData: FormData) {
  await requireModule("creative");
  try {
    await addLook(String(formData.get("title") || ""), String(formData.get("pieces") || ""), String(formData.get("note") || ""));
  } catch {
    redirect("/creative/looks?e=1");
  }
  redirect("/creative/looks");
}

export async function updateLook(formData: FormData) {
  await requireModule("creative");
  const status = String(formData.get("status") || "");
  if (status !== "planned" && status !== "shot" && status !== "posted") redirect("/creative/looks?e=1");
  try {
    await setLook(String(formData.get("id") || ""), status, String(formData.get("note") || ""));
  } catch {
    redirect("/creative/looks?e=1");
  }
  redirect("/creative/looks");
}
