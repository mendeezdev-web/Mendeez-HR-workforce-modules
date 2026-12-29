"use server";

import type { EcomDeskOutcome } from "@/lib/types";
import { redirect } from "next/navigation";
import { addIssue, closeIssue, saveOutcome } from "@/lib/records/ecom-desk";
import { clearEcomOps } from "@/lib/live/ecom-ops";
import { invalidatePrefix } from "@/lib/services/cache";
import { requireModule } from "@/lib/access";
import { deskLevel } from "@/lib/desk-level";

/** Only the team that calls customers records what they said. */
async function requireTeam() {
  const email = await requireModule("ecom-ops");
  if (deskLevel(email) !== "team") redirect("/read-only?why=role");
  return email;
}

function back(view = "") {
  redirect(view ? `/ecom-ops?view=${view}` : "/ecom-ops");
}

// Where a form asked to return to: only a page of this desk (the card list it was sent from).
function backTo(formData: FormData, fallbackView: string) {
  const to = String(formData.get("back") || "");
  if (/^\/ecom-ops(\?[A-Za-z0-9_=&%.-]*)?$/.test(to)) redirect(to);
  back(fallbackView);
}

export async function recordOutcome(formData: FormData) {
  const email = await requireTeam();
  const outcome = String(formData.get("outcome") || "");
  const allowed = ["confirmed", "no_answer", "call_back", "cancel", "fake"];
  if (!allowed.includes(outcome)) back();
  await saveOutcome(String(formData.get("order") || ""), outcome as EcomDeskOutcome, email);
  clearEcomOps();
  invalidatePrefix("ecom:");
  backTo(formData, String(formData.get("view") || ""));
}

export async function recordIssue(formData: FormData) {
  const email = await requireTeam();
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
  await requireTeam();
  await closeIssue(Number(formData.get("id")));
  invalidatePrefix("ecom:");
  back("issues");
}
