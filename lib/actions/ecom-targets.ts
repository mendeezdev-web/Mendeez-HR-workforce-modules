"use server";

import type { EcomTargets } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfig } from "@/lib/live/app-config";
import { readEcomTargetsForm } from "@/lib/ecom-targets-form";

const KEY = "ecom_targets";
const PAGE = "/config/ecom-targets";

// Saves the e-com targets form. Same two guards as the /config editor: the document must not have changed since the form
// was opened (`seen`), and every field must be a valid number in range. Only the fields in the form change.
export async function saveEcomTargets(formData: FormData) {
  const email = await requireModule("access");
  const seen = String(formData.get("seen") || "");

  let current: { value: EcomTargets; updated_at: string } | null;
  try {
    current = await readAppConfigRow<EcomTargets>(KEY);
  } catch {
    redirect(`${PAGE}?e=save`);
  }
  if (!current) redirect(`${PAGE}?e=save`);
  if (current.updated_at !== seen) redirect(`${PAGE}?e=changed`);

  const form = Object.fromEntries(formData.entries()) as Record<string, string>;
  const result = readEcomTargetsForm(form, current.value);
  if (!result.ok) redirect(`${PAGE}?e=${encodeURIComponent(result.error)}`);

  let saved = true;
  try {
    await writeAppConfig(KEY, result.value, email);
  } catch {
    saved = false;
  }
  if (!saved) redirect(`${PAGE}?e=save`);
  redirect(`${PAGE}?ok=1`);
}
