"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readTreasury, saveTreasury } from "@/lib/records/treasury";
import { readTreasuryForm } from "@/lib/treasury-form";

const PAGE = "/finance/treasury";

// Saves the treasury register. Finance module only. Refused when someone saved first (version check).
export async function saveTreasuryRegister(formData: FormData) {
  const email = await requireModule("finance");

  let current: Awaited<ReturnType<typeof readTreasury>>;
  try {
    current = await readTreasury();
  } catch {
    redirect(`${PAGE}?e=save`);
  }
  if (!current) redirect(`${PAGE}?e=save`);
  // The version the form was opened at. If the row has moved on since, someone else saved first.
  const opened = Number(formData.get("seen"));
  if (!Number.isInteger(opened) || current.version !== opened) redirect(`${PAGE}?e=changed`);

  const result = readTreasuryForm(
    {
      get: (name) => formData.getAll(name).map(String),
      cash_collection_pct: String(formData.get("cash_collection_pct") ?? ""),
      notes: String(formData.get("notes") ?? ""),
      drive_folder_url: String(formData.get("drive_folder_url") ?? ""),
    },
    current.doc,
  );
  if (!result.ok) redirect(`${PAGE}?e=${encodeURIComponent(result.error)}`);

  let saved: boolean;
  try {
    saved = await saveTreasury(result.value, opened, email);
  } catch {
    redirect(`${PAGE}?e=save`);
  }
  if (!saved) redirect(`${PAGE}?e=changed`);
  redirect(`${PAGE}?ok=1`);
}
