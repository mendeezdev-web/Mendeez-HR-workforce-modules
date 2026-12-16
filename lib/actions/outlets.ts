"use server";

import { redirect } from "next/navigation";
import { canOpen, person, shopLock, requireModule } from "@/lib/access";
import { canSeeShop, scopedCodes } from "@/lib/access-shops";
import { canSetMonthTargets } from "@/lib/month-targets";
import { invalidatePrefix } from "@/lib/services/cache";
import { clearOutlet } from "@/lib/live/outlet";
import { saveShopTarget } from "@/lib/records/outlet-targets";
import { shopByCode } from "@/lib/shops";

export async function saveOutletTarget(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const shop = String(formData.get("shop") || "");
  if (locked) redirect(`/outlets?shop=${encodeURIComponent(locked)}`);
  // A target changes pay at once, so the same people set it here as on the month targets screen: the CEO room, or the
  // retail head with every shop in view. Area and regional managers open this page but do not set targets.
  if (!canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, await scopedCodes(email))) redirect(`/outlets?shop=${encodeURIComponent(shop)}`);
  const month = String(formData.get("month") || "");
  const target = Math.round(Number(String(formData.get("target") || "").replace(/,/g, "")));
  if (!shopByCode(shop) || !/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(target) || target <= 0) {
    redirect(`/outlets?shop=${encodeURIComponent(shop)}&e=1`);
  }
  // The page hides shops outside the person's scope; this check is the one that holds when a request is forged.
  if (!(await canSeeShop(email, shop))) redirect("/outlets");
  await saveShopTarget(month, shop, target, email);
  clearOutlet(shop);
  invalidatePrefix("outlet:");
  redirect(`/outlets?shop=${encodeURIComponent(shop)}`);
}
