"use server";

import { CASH_FINANCE_ROLES, RM_PAY_KEY, RM_PAY_PAGE } from "@/lib/constants";
import type { RmPayDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { invalidate } from "@/lib/services/cache";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { readRmPayForm } from "@/lib/rm-pay-form";

// Saves the RM pay tiers. Finance and the owner only (the finance module, and a finance role). Refused if the
// tiers changed after the form was opened, the same guard as the /config editor.
export async function saveRmPay(formData: FormData) {
  const email = await requireWrite("finance");
  // Pay rules are changed by finance and the owner only, the same people who close a pay month.
  if (shopLock(email) || !CASH_FINANCE_ROLES.has(person(email)?.role || "")) redirect(`${RM_PAY_PAGE}?e=who`);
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
  // the commission screens take their tier percentages from these tiers
  invalidate("feed:commission");
  redirect(`${RM_PAY_PAGE}?ok=1`);
}
