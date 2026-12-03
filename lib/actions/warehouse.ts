"use server";

import { redirect } from "next/navigation";
import { invalidatePrefix } from "@/lib/services/cache";
import { addDemand, moveDemand, type DemandStatus } from "@/lib/records/demands";
import { requireModule } from "@/lib/access";
import { shopByCode } from "@/lib/shops";

function back(error = "") {
  redirect(error ? `/warehouse?e=${error}` : "/warehouse");
}

export async function createDemand(formData: FormData) {
  const email = await requireModule("warehouse");
  const shop = String(formData.get("shop") || "");
  const what = String(formData.get("what") || "");
  const qty = Number(String(formData.get("qty") || "").replace(/,/g, ""));
  if (!shopByCode(shop)) back("shop");
  try {
    await addDemand(shop, what, qty, email);
    invalidatePrefix("outlet:");
  } catch {
    back("demand");
  }
  back();
}

export async function decideDemand(formData: FormData) {
  const email = await requireModule("warehouse");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "") as DemandStatus;
  const reason = String(formData.get("reason") || "");
  if (!Number.isFinite(id)) back("demand");
  try {
    await moveDemand(id, status, email, reason);
    invalidatePrefix("outlet:");
  } catch (e) {
    const msg = e instanceof Error && e.message === "need-reason" ? "reason" : "status";
    back(msg);
  }
  back();
}
