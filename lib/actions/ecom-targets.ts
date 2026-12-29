"use server";

import { ECOM_TARGETS_KEY, ECOM_TARGETS_PAGE } from "@/lib/constants";
import type { EcomTargets } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { maySetAdBudgets, otherFields } from "@/lib/ad-budgets";
import { readEcomTargetsForm } from "@/lib/ecom-targets-form";
import { recordConfigChange } from "@/lib/live/config-history";

// Saves the e-com targets form. Same two guards as the /config editor: the document must not have changed since the form
// was opened (`seen`), and every field must be a valid number in range. Only the fields in the form change, and the ad budgets
// among them only for Ata and finance.
export async function saveEcomTargets(formData: FormData) {
  const email = await requireModule("access");
  const seen = String(formData.get("seen") || "");

  let current: { value: EcomTargets; updated_at: string } | null;
  try {
    current = await readAppConfigRow<EcomTargets>(ECOM_TARGETS_KEY);
  } catch {
    redirect(`${ECOM_TARGETS_PAGE}?e=save`);
  }
  if (!current) redirect(`${ECOM_TARGETS_PAGE}?e=save`);
  if (current.updated_at !== seen) redirect(`${ECOM_TARGETS_PAGE}?e=changed`);

  const form = Object.fromEntries(formData.entries()) as Record<string, string>;
  const result = readEcomTargetsForm(form, current.value, maySetAdBudgets(email) ? undefined : otherFields);
  if (!result.ok) redirect(`${ECOM_TARGETS_PAGE}?e=${encodeURIComponent(result.error)}`);

  // The write itself carries the version that was read, so a save that lands between the read above and this write
  // is refused by the database instead of being overwritten.
  let saved: boolean | null = null;
  try {
    saved = await writeAppConfigIf(ECOM_TARGETS_KEY, result.value, email, current.updated_at);
  } catch {
    saved = null;
  }
  if (saved === null) redirect(`${ECOM_TARGETS_PAGE}?e=save`);
  if (!saved) redirect(`${ECOM_TARGETS_PAGE}?e=changed`);
  await recordConfigChange({ key: ECOM_TARGETS_KEY, by: email, screen: "ecom-targets", before: current.value, after: result.value });
  redirect(`${ECOM_TARGETS_PAGE}?ok=1`);
}
