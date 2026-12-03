"use server";

import { redirect } from "next/navigation";
import { shopLock } from "@/lib/access";
import { invalidatePrefix } from "@/lib/cache";
import { clearOutlet } from "@/lib/live/outlet";
import { saveShopTarget } from "@/lib/records/outlet-targets";
import { requireUser } from "@/lib/session";
import { shopByCode } from "@/lib/shops";

export async function saveOutletTarget(formData: FormData) {
  const email = await requireUser();
  const locked = shopLock(email);
  const shop = String(formData.get("shop") || "");
  if (locked) redirect(`/outlets?shop=${encodeURIComponent(locked)}`);
  const month = String(formData.get("month") || "");
  const target = Math.round(Number(String(formData.get("target") || "").replace(/,/g, "")));
  if (!shopByCode(shop) || !/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(target) || target <= 0) {
    redirect(`/outlets?shop=${encodeURIComponent(shop)}&e=1`);
  }
  await saveShopTarget(month, shop, target, email);
  clearOutlet(shop);
  invalidatePrefix("outlet:");
  redirect(`/outlets?shop=${encodeURIComponent(shop)}`);
}
