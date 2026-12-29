"use server";

// Writes for the e-com report views (Plan notes and Spend & budgets lines). Each one needs the confirm box to be ticked,
// and checks the same access as the legacy handler (see lib/live/ecom-plan.ts and lib/live/ecom-spend.ts).
import { redirect } from "next/navigation";
import { invalidatePrefix } from "@/lib/services/cache";
import { requireModule } from "@/lib/access";
import { addPlanNote, closePlanNote } from "@/lib/live/ecom-plan";
import { addBillingLine, updateBillingLine } from "@/lib/live/ecom-spend";
import { userMessage } from "@/lib/services/errors";

function text(fd: FormData, key: string) {
  return String(fd.get(key) ?? "");
}

function errorText(e: unknown) {
  return userMessage(e, "Could not save. Try again.");
}

// Back to the same view with a note: `e` is an error, `ok` a short success key. Called outside try/catch on purpose.
function back(view: string, extra: Record<string, string> = {}): never {
  const qs = new URLSearchParams({ view, ...extra });
  redirect(`/ecom-report?${qs.toString()}`);
}

function confirmed(fd: FormData) {
  return fd.get("confirm") === "yes";
}

export async function addPlanNoteAction(formData: FormData) {
  const email = await requireModule("ecom");
  const month = text(formData, "month");
  const note = text(formData, "text");
  let error = "";
  if (!confirmed(formData)) error = "Tick the confirm box to save the note.";
  else {
    try {
      await addPlanNote(email, month, note);
      invalidatePrefix("ecom:");
    } catch (e) {
      error = errorText(e);
    }
  }
  back("plan", error ? { month, e: error } : { month, ok: "note" });
}

export async function closePlanNoteAction(formData: FormData) {
  const email = await requireModule("ecom");
  const month = text(formData, "month");
  const id = Number(text(formData, "id"));
  let error = "";
  if (!confirmed(formData)) error = "Tick the confirm box to close the note.";
  else {
    try {
      await closePlanNote(email, id);
      invalidatePrefix("ecom:");
    } catch (e) {
      error = errorText(e);
    }
  }
  back("plan", error ? { month, e: error } : { month, ok: "closed" });
}

export async function saveBillingLineAction(formData: FormData) {
  const email = await requireModule("ecom");
  const month = text(formData, "month");
  let error = "";
  if (!confirmed(formData)) error = "Tick the confirm box to save the change.";
  else {
    try {
      await updateBillingLine({
        email,
        id: Number(text(formData, "id")),
        budget: formData.has("budget") ? text(formData, "budget") : undefined,
        actual: text(formData, "actual"),
        month,
      });
      invalidatePrefix("ecom:");
    } catch (e) {
      error = errorText(e);
    }
  }
  back("spend", error ? { e: error } : { ok: "line" });
}

export async function addBillingLineAction(formData: FormData) {
  const email = await requireModule("ecom");
  const month = text(formData, "month");
  let error = "";
  if (!confirmed(formData)) error = "Tick the confirm box to add the line.";
  else {
    try {
      await addBillingLine({
        email,
        name: text(formData, "name"),
        budget: formData.has("budget") ? text(formData, "budget") : undefined,
        actual: text(formData, "actual"),
        month,
      });
      invalidatePrefix("ecom:");
    } catch (e) {
      error = errorText(e);
    }
  }
  back("spend", error ? { e: error } : { ok: "added" });
}
