"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { isConfigKey } from "@/lib/live/app-config-keys";
import { withRateArchive } from "@/lib/commission-close";
import { activeMonth } from "@/lib/cron/promote-month";
import { pktToday } from "@/lib/services/dates";
import { maySetAdBudgets, sameBudgets } from "@/lib/ad-budgets";
import { isCeoApprover } from "@/lib/powers";
import { sameOtherOffers } from "@/lib/discount-plan";
import { CEO_DOCS, sameMonths } from "@/lib/config-owners";

// Saves one app_config document from the /config editor. Two guards:
// - the JSON must parse (a broken document is never written);
// - the row must not have changed since the form was opened (`seen` = the updated_at the editor showed).
// Every save is added to the settings history (who, when, the document before and after).
export async function saveConfig(formData: FormData) {
  const email = await requireModule("access");
  const key = String(formData.get("key") || "");
  const seen = String(formData.get("seen") || "");
  const text = String(formData.get("json") || "");

  if (!isConfigKey(key)) redirect("/config?e=key");

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    redirect(`/config?key=${key}&e=json`);
  }

  // the approvals themselves live in these documents, so editing the text must not get around who may approve
  if (CEO_DOCS.has(key) && !isCeoApprover(email)) redirect(`/config?key=${key}&e=ceo-only`);

  let error = "";
  let archived: string[] = [];
  try {
    const current = await readAppConfigRow(key);
    if (key === "targets" && !isCeoApprover(email) && !sameMonths(current?.value, value)) error = "ceo-only";
    if (key === "discount_plan" && !isCeoApprover(email) && !sameOtherOffers(current?.value, value)) error = "offers";
    if (!error && !maySetAdBudgets(email) && !sameBudgets(key, current?.value, value)) error = "budget";
    // A change to the pay rates never reprices a month already running or finished: the old rates are kept for those
    // months inside the document (commission_v2.archive), so the change applies from the next month on.
    if (key === "targets" && current?.value) {
      const months = ((current.value as { months?: Record<string, { status?: string; approved?: boolean }> }).months || {});
      const kept = withRateArchive(current.value, value, activeMonth(months, pktToday().slice(0, 7)) || pktToday().slice(0, 7));
      value = kept.doc;
      archived = kept.archived;
    }
    if (error) {
      // refused above: nothing is written
    } else if ((current?.updated_at ?? "") !== seen) {
      error = "changed";
    } else if (!(await writeAppConfigIf(key, value, email, current?.updated_at ?? null))) {
      // someone saved between the read above and this write: the database refused it
      error = "changed";
    } else {
      await recordConfigChange({ key, by: email, screen: "config", before: current?.value ?? null, after: value });
    }
  } catch {
    error = "save";
  }

  if (error) redirect(`/config?key=${key}&e=${error}`);
  redirect(`/config?key=${key}&ok=1${archived.length ? `&kept=${archived.join(",")}` : ""}`);
}
