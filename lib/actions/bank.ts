"use server";

import { redirect } from "next/navigation";
import { addAccount, importStatement } from "@/lib/records/bank";
import { requireUser } from "@/lib/session";

export async function createBank(formData: FormData) {
  await requireUser();
  let id = "";
  try {
    id = await addAccount(String(formData.get("bank") || ""), String(formData.get("last4") || ""));
  } catch {
    redirect("/finance/bank?e=1");
  }
  redirect(`/finance/bank?account=${encodeURIComponent(id)}`);
}

export async function uploadStatement(formData: FormData) {
  await requireUser();
  const id = String(formData.get("account") || "");
  let added = 0;
  try {
    added = await importStatement(id, String(formData.get("csv") || ""));
  } catch {
    redirect(`/finance/bank?account=${encodeURIComponent(id)}&e=1`);
  }
  redirect(`/finance/bank?account=${encodeURIComponent(id)}&added=${added}`);
}
