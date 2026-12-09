"use server";

import type { RmPayDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfig } from "@/lib/live/app-config";
import { readRmPayForm } from "@/lib/rm-pay-form";

const KEY = "rm_pay";
const PAGE = "/finance/rm-pay";

// Saves the RM pay tiers. Finance only (the finance module; the layout of /finance enforces it too). Refused if the
// tiers changed after the form was opened, the same guard as the /config editor.
export async function saveRmPay(formData: FormData) {
  const email = await requireModule("finance");
  const seen = String(formData.get("seen") || "");

  let current: { value: RmPayDoc; updated_at: string } | null;
  try {
    current = await readAppConfigRow<RmPayDoc>(KEY);
  } catch {
    redirect(`${PAGE}?e=save`);
  }
  if (!current) redirect(`${PAGE}?e=save`);
  if (current.updated_at !== seen) redirect(`${PAGE}?e=changed`);

  const result = readRmPayForm(
    {
      mins: formData.getAll("min_achievement_pct").map(String),
      amounts: formData.getAll("amount").map(String),
      from: String(formData.get("from") || ""),
    },
    current.value,
  );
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
