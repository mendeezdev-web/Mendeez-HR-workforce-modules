"use server";

import { redirect } from "next/navigation";
import { addDesk, closeDesk } from "@/lib/records/admin-desk";
import { requireModule } from "@/lib/access";

export async function createItem(formData: FormData) {
  await requireModule("admin-desk");
  try {
    await addDesk({
      place: String(formData.get("place") || ""),
      kind: String(formData.get("kind") || ""),
      what: String(formData.get("what") || ""),
      owner: String(formData.get("owner") || ""),
      due: String(formData.get("due") || ""),
      cost: String(formData.get("cost") || ""),
    });
  } catch {
    redirect("/admin-desk?e=1");
  }
  redirect("/admin-desk");
}

export async function finishItem(formData: FormData) {
  await requireModule("admin-desk");
  const status = String(formData.get("status") || "");
  if (status !== "done" && status !== "declined") redirect("/admin-desk?e=1");
  try {
    await closeDesk(String(formData.get("id") || ""), status, String(formData.get("cost") || ""));
  } catch {
    redirect("/admin-desk?e=1");
  }
  redirect("/admin-desk");
}
