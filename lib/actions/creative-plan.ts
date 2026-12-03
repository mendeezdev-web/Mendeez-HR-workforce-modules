"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { invalidatePrefix } from "@/lib/services/cache";
import { addFreestyle, addFromEngine, addRequest, editJob, markDesignShot, markJob, saveSettings } from "@/lib/live/creative-jobs";
import { isApprover } from "@/lib/live/shopify-publish";

const TABS = new Set(["today", "week", "shoot", "done", "rules"]);

function text(formData: FormData, key: string) {
  return String(formData.get(key) || "");
}

// go back to the tab the user was on (each form posts its tab), with an error message if there was one
function back(formData: FormData, msg?: string): never {
  const tab = text(formData, "tab");
  const params = new URLSearchParams();
  if (TABS.has(tab) && tab !== "today") params.set("tab", tab);
  if (msg) params.set("e", msg);
  const query = params.toString();
  redirect(query ? `/creative/plan?${query}` : "/creative/plan");
}

// every write in this file drops the creative cache keys so the next read sees the new job
function written() {
  invalidatePrefix("creative:");
}

export async function setJobStatus(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    await markJob({
      id: text(formData, "id"),
      status: text(formData, "status"),
      link: text(formData, "link"),
      note: text(formData, "note"),
      by: email,
      admin: isApprover(email),
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not save that";
  }
  back(formData, error || undefined);
}

// shoot list: "Mark shot" on a design (creative + editors, same as the job status)
export async function markShootDoneAction(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    await markDesignShot({ design: text(formData, "design"), by: email });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not save that";
  }
  back(formData, error || undefined);
}

export async function addFreestyleJob(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    await addFreestyle({
      title: text(formData, "title"),
      format: text(formData, "format"),
      channel: text(formData, "channel"),
      message: text(formData, "message"),
      due: text(formData, "due"),
      by: email,
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not add that";
  }
  back(formData, error || undefined);
}

export async function addFromEngineJob(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    await addFromEngine({
      candidate_id: text(formData, "candidate_id"),
      format: text(formData, "format"),
      channel: text(formData, "channel"),
      message: text(formData, "message"),
      due: text(formData, "due"),
      by: email,
      editor: isApprover(email),
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not add that";
  }
  back(formData, error || undefined);
}

export async function editJobAction(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    const order = text(formData, "order");
    await editJob({
      id: text(formData, "id"),
      order: order ? Number(order) : undefined,
      due: text(formData, "due") || null,
      format: text(formData, "format") || undefined,
      channel: text(formData, "channel") || undefined,
      message: text(formData, "message") || undefined,
      // only an explicit tick drops the job; a plain save must not un-drop it (the box is unticked by default)
      drop: formData.get("drop") === "on" ? true : undefined,
      by: email,
      editor: isApprover(email),
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not save that";
  }
  back(formData, error || undefined);
}

export async function saveSettingsAction(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    const weekJobs = text(formData, "week_jobs");
    await saveSettings({
      brand_notes: text(formData, "brand_notes"),
      week_jobs: weekJobs ? Number(weekJobs) : undefined,
      by: email,
      editor: isApprover(email),
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not save that";
  }
  back(formData, error || undefined);
}

export async function addRequestJob(formData: FormData) {
  const email = await requireModule("creative");
  let error = "";
  try {
    await addRequest({
      title: text(formData, "title"),
      format: text(formData, "format"),
      adset: text(formData, "adset"),
      offer: text(formData, "offer"),
      message: text(formData, "message"),
      due: text(formData, "due"),
      by: email,
    });
    written();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not add that";
  }
  back(formData, error || undefined);
}
