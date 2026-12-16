"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { isConfigKey } from "@/lib/live/app-config-keys";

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

  let error = "";
  try {
    const current = await readAppConfigRow(key);
    if ((current?.updated_at ?? "") !== seen) {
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
  redirect(`/config?key=${key}&ok=1`);
}
