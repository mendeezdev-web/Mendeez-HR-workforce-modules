"use server";

import { AD_BUDGETS_PAGE, ECOM_TARGETS_KEY } from "@/lib/constants";
import type { EcomTargets } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule, requireWrite } from "@/lib/access";
import { budgetFields, maySetAdBudgets } from "@/lib/ad-budgets";
import { readEcomTargetsForm } from "@/lib/ecom-targets-form";
import { saveAdSpend } from "@/lib/live/ad-spend";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { updateBillingLine } from "@/lib/live/ecom-spend";
import { invalidatePrefix } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";

const go = (flag: string): never => redirect(`${AD_BUDGETS_PAGE}?${flag}`);
const ONLY = "Only Ata and finance set the ad budgets.";

// Save the ad budgets (Ata and finance). They live in the e-com targets document; nothing else in it changes. The save is
// refused when somebody saved after the page was opened, and it goes in the settings history.
export async function saveAdBudgetsAction(formData: FormData) {
  const email = await requireWrite("finance");
  if (!maySetAdBudgets(email)) go(`e=${encodeURIComponent(ONLY)}`);
  let error = "";
  try {
    const row = await readAppConfigRow<EcomTargets>(ECOM_TARGETS_KEY);
    if (!row) error = "The e-com targets are not saved in the app yet.";
    else if (row.updated_at !== String(formData.get("seen") || "")) error = "Somebody saved the targets after you opened this page. Nothing was saved. Check the new figures and try again.";
    else {
      const read = readEcomTargetsForm(Object.fromEntries(formData.entries()) as Record<string, string>, row.value, budgetFields);
      if (!read.ok) error = read.error === "channel" ? "The four channel shares must add up to exactly 100. Nothing was saved." : "One of the figures is not a whole number in range. Nothing was saved.";
      else if (!(await writeAppConfigIf(ECOM_TARGETS_KEY, read.value, email, row.updated_at))) error = "Somebody saved the targets at the same moment. Nothing was saved. Try again.";
      else await recordConfigChange({ key: ECOM_TARGETS_KEY, by: email, screen: "finance/ad-budgets", before: row.value, after: read.value });
    }
  } catch {
    error = "The budgets could not be saved. Nothing was changed.";
  }
  if (error) go(`e=${encodeURIComponent(error)}`);
  invalidatePrefix("ecom:");
  go("ok=1");
}

// Set the monthly budget of one tool or subscription (Ata and finance). What was charged is not touched.
export async function saveToolBudgetAction(formData: FormData) {
  const email = await requireWrite("finance");
  let error = maySetAdBudgets(email) ? "" : ONLY;
  if (!error) {
    try {
      await updateBillingLine({ email, id: Number(formData.get("id")), budget: String(formData.get("budget") ?? ""), month: pktToday().slice(0, 7) });
      invalidatePrefix("ecom:");
    } catch (e) {
      error = userMessage(e, "The budget could not be saved.");
    }
  }
  go(error ? `e=${encodeURIComponent(error)}` : "ok=1");
}

// The e-com team enters what a channel really cost in a month.
export async function saveAdSpendAction(formData: FormData) {
  const email = await requireModule("ecom");
  const error = await saveAdSpend(email, { month: String(formData.get("month") || ""), channel: String(formData.get("channel") || ""), amount: String(formData.get("amount") || "") });
  if (!error) invalidatePrefix("ecom:");
  redirect(`/ecom-report?view=spend&${error ? `e=${encodeURIComponent(error)}` : "ok=line"}`);
}
