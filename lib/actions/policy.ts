"use server";

import { redirect } from "next/navigation";
import { savePolicyRule } from "@/lib/live/policies";
import { requireUser } from "@/lib/session";

export async function saveRule(formData: FormData) {
  await requireUser();
  const dept = String(formData.get("dept") || "");
  try {
    await savePolicyRule(String(formData.get("id") || ""), String(formData.get("rule") || ""));
  } catch {
    redirect(`/policy?dept=${encodeURIComponent(dept)}&e=1`);
  }
  redirect(`/policy?dept=${encodeURIComponent(dept)}`);
}
