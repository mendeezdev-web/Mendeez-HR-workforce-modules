"use server";

import { PUSH_BACK } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { canEditPush, lockPush, setPushStatus } from "@/lib/live/push-plan";
import { parsePush } from "@/lib/push-params";

function stringEntries(formData: FormData): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of formData.entries()) if (typeof v === "string") out.push([k, v]);
  return out;
}

/** Locks the plan on the screen. The server re-runs the allocator and refuses when the total has moved since the preview. */
export async function lockPushPlan(formData: FormData) {
  const email = await requireModule("planning");
  if (!canEditPush(email)) redirect(`${PUSH_BACK}?e=${encodeURIComponent("Only Planning or an admin can lock a push plan.")}`);
  const input = parsePush(stringEntries(formData));
  const res = await lockPush({ requests: input.requests, pools: input.pools, tol: input.tol }, input.expect, email, input.note);
  if (!res.ok) redirect(`${PUSH_BACK}?e=${encodeURIComponent(res.error)}`);
  const warn = res.warnings.length ? `&w=${encodeURIComponent(res.warnings.slice(0, 3).join(" | "))}` : "";
  redirect(`${PUSH_BACK}?locked=${encodeURIComponent(res.plan.id)}${warn}`);
}

/** Marks a locked plan done (the GTech transfer is raised) or cancelled (the units go back to the warehouse pool). */
export async function setPushPlanStatus(formData: FormData) {
  const email = await requireModule("planning");
  if (!canEditPush(email)) redirect(`${PUSH_BACK}?e=${encodeURIComponent("Only Planning or an admin can change a push plan.")}`);
  const id = String(formData.get("id") || "");
  const status = String(formData.get("status") || "");
  if (status !== "done" && status !== "cancelled") redirect(`${PUSH_BACK}?e=${encodeURIComponent("Unknown status.")}`);
  const res = await setPushStatus(id, status, email);
  if (!res.ok) redirect(`${PUSH_BACK}?e=${encodeURIComponent(res.error)}`);
  redirect(`${PUSH_BACK}?updated=${encodeURIComponent(id)}`);
}
