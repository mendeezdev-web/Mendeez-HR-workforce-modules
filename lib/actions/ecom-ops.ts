"use server";

import { redirect } from "next/navigation";
import { addIssue, closeIssue, saveOutcome, type Outcome } from "@/lib/records/ecom-desk";
import { clearEcomOps } from "@/lib/live/ecom-ops";
import { invalidatePrefix } from "@/lib/services/cache";
import { requireModule } from "@/lib/access";

function back(view = "") {
  redirect(view ? `/ecom-ops?view=${view}` : "/ecom-ops");
}

export async function recordOutcome(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const outcome = String(formData.get("outcome") || "");
  const allowed = ["confirmed", "no_answer", "call_back", "cancel", "fake"];
  if (!allowed.includes(outcome)) back();
  await saveOutcome(String(formData.get("order") || ""), outcome as Outcome, email);
  clearEcomOps();
  invalidatePrefix("ecom:");
  back(String(formData.get("view") || ""));
}

export async function recordIssue(formData: FormData) {
  const email = await requireModule("ecom-ops");
  try {
    await addIssue(String(formData.get("order") || ""), String(formData.get("type") || ""), String(formData.get("note") || ""), email);
  } catch {
    back("issues");
  }
  clearEcomOps();
  invalidatePrefix("ecom:");
  back("issues");
}

export async function finishIssue(formData: FormData) {
  await requireModule("ecom-ops");
  await closeIssue(Number(formData.get("id")));
  invalidatePrefix("ecom:");
  back("issues");
}
