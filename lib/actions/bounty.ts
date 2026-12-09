"use server";

import { BOUNTY_BACK } from "@/lib/constants";
import type { BountyChanges } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { canEditBounty, saveBountyChanges } from "@/lib/live/bounty-plan";

/** Saves the old-stock bounty list from the Planning screen. The form posts pct:<design> and cls:<design> fields. */
export async function saveBountyPlan(formData: FormData) {
  const email = await requireModule("planning");
  if (!canEditBounty(email)) redirect(`${BOUNTY_BACK}?e=${encodeURIComponent("Only Planning, the area manager or an admin can change this list.")}`);

  const changes: BountyChanges = { designs: {}, classes: {} };
  for (const [key, raw] of formData.entries()) {
    if (typeof raw !== "string") continue;
    if (key.startsWith("pct:")) {
      // a blank percentage means the row was not on the list and nothing was chosen: leave it alone
      if (raw === "") continue;
      changes.designs[key.slice(4)] = Number(raw);
    } else if (key.startsWith("cls:")) {
      changes.classes[key.slice(4)] = raw;
    }
  }

  const res = await saveBountyChanges(changes, email);
  if (!res.ok) redirect(`${BOUNTY_BACK}?e=${encodeURIComponent(res.error)}`);
  redirect(`${BOUNTY_BACK}?saved=${res.changed}`);
}
