"use server";

import { SALES_PAGE, SALE_SETUP_KEY } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { readSaleForm } from "@/lib/sale-campaign";

// Saves the sale list into the sale setup. Only `sales` changes: the setup's own dates, zones, prices and targets stay as
// they are. Refused when somebody saved the setup after this form was opened (`seen`).
export async function saveSaleList(formData: FormData) {
  const email = await requireModule("access");
  const stop = (error: string): never => redirect(`${SALES_PAGE}?e=${encodeURIComponent(error)}`);
  const changed = "Someone saved the sale setup after you opened this page. Nothing was saved. Check the list below and make your change again.";
  const failed = "The save failed. Nothing was changed. Try again.";

  const form = readSaleForm(Object.fromEntries(formData.entries()) as Record<string, string>);
  if (!form.ok) return stop(`${form.error} Nothing was saved.`);

  const current = await readAppConfigRow<Record<string, unknown>>(SALE_SETUP_KEY).catch(() => null);
  if (!current) return stop(failed);
  if (current.updated_at !== String(formData.get("seen") || "")) return stop(changed);

  const next = { ...current.value, sales: form.rows };
  const saved = await writeAppConfigIf(SALE_SETUP_KEY, next, email, current.updated_at).catch(() => null);
  if (saved === null) return stop(failed);
  if (!saved) return stop(changed);
  await recordConfigChange({ key: SALE_SETUP_KEY, by: email, screen: "sales", before: current.value, after: next });
  redirect(`${SALES_PAGE}?ok=1`);
}
