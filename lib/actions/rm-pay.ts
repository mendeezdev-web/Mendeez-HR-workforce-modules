"use server";

import { RM_PAY_KEY, RM_PAY_PAGE } from "@/lib/constants";
import type { RmPayDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireWrite } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { readRmPayForm } from "@/lib/rm-pay-form";

// Saves the RM pay tiers. Finance only (the finance module; the layout of /finance enforces it too). Refused if the
// tiers changed after the form was opened, the same guard as the /config editor.
export async function saveRmPay(formData: FormData) {
  const email = await requireWrite("finance");
  const seen = String(formData.get("seen") || "");

  let current: { value: RmPayDoc; updated_at: string } | null;
  try {
    current = await readAppConfigRow<RmPayDoc>(RM_PAY_KEY);
  } catch {
    redirect(`${RM_PAY_PAGE}?e=save`);
  }
  if (!current) redirect(`${RM_PAY_PAGE}?e=save`);
  if (current.updated_at !== seen) redirect(`${RM_PAY_PAGE}?e=changed`);

  const result = readRmPayForm(
    {
      mins: formData.getAll("min_achievement_pct").map(String),
      amounts: formData.getAll("amount").map(String),
      from: String(formData.get("from") || ""),
    },
    current.value,
  );
  if (!result.ok) redirect(`${RM_PAY_PAGE}?e=${encodeURIComponent(result.error)}`);

  // the write carries the version that was read, so two people saving at once cannot overwrite each other
  let saved: boolean | null = null;
  try {
    saved = await writeAppConfigIf(RM_PAY_KEY, result.value, email, current.updated_at);
  } catch {
    saved = null;
  }
  if (saved === null) redirect(`${RM_PAY_PAGE}?e=save`);
  if (!saved) redirect(`${RM_PAY_PAGE}?e=changed`);
  await recordConfigChange({ key: RM_PAY_KEY, by: email, screen: "rm-pay", before: current.value, after: result.value });
  redirect(`${RM_PAY_PAGE}?ok=1`);
}
