"use server";

import { redirect } from "next/navigation";
import { askCeo } from "@/lib/live/ceo";
import { requireUser } from "@/lib/session";

export async function ask(formData: FormData) {
  await requireUser();
  try {
    await askCeo(String(formData.get("q") || ""));
  } catch (e) {
    const missing = e instanceof Error && e.message === "missing-key";
    redirect(missing ? "/ceo?e=key" : "/ceo?e=1");
  }
  redirect("/ceo");
}
