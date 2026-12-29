"use server";

import { redirect } from "next/navigation";
import { canOpen, person, shopLock, requireModule } from "@/lib/access";
import { canSeeShop, scopedCodes } from "@/lib/access-shops";
import { canSetMonthTargets } from "@/lib/month-targets";
import { invalidatePrefix } from "@/lib/services/cache";
import { clearOutlet } from "@/lib/live/outlet";
import { writeMonthTargets } from "@/lib/live/month-targets-write";
import { isCeoApprover } from "@/lib/powers";
import { shopByCode } from "@/lib/shops";

export async function saveOutletTarget(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const shop = String(formData.get("shop") || "");
  if (locked) redirect(`/outlets?shop=${encodeURIComponent(locked)}`);
  // The same people type a target here as on the month targets screen: the CEO room, or the retail head with every shop
  // in view. Only Ata's changes the target; anyone else's waits for Ata. Area and regional managers do not type one.
  const ceo = canOpen(email, "ceo");
  if (!canSetMonthTargets(ceo, person(email)?.role, await scopedCodes(email))) redirect(`/outlets?shop=${encodeURIComponent(shop)}`);
  const month = String(formData.get("month") || "");
  const target = Math.round(Number(String(formData.get("target") || "").replace(/,/g, "")));
  if (!shopByCode(shop) || !/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(target) || target <= 0) {
    redirect(`/outlets?shop=${encodeURIComponent(shop)}&e=1`);
  }
  // The page hides shops outside the person's scope; this check is the one that holds when a request is forged.
  if (!(await canSeeShop(email, shop))) redirect("/outlets");
  // One shop, written into the same targets document as the month targets screen, so commission, the reports and this
  // page all read the number just typed. Before this it went to a table of its own that commission never read.
  const result = await writeMonthTargets({ email, month, stores: { [shop]: target }, ecom: null, note: String(formData.get("note") ?? ""), screen: "my-outlet", approver: isCeoApprover(email) });
  if (result === "proposed") redirect(`/outlets?shop=${encodeURIComponent(shop)}&ok=proposed`);
  if (result !== "ok") redirect(`/outlets?shop=${encodeURIComponent(shop)}&e=${result}`);
  clearOutlet(shop);
  invalidatePrefix("outlet:");
  redirect(`/outlets?shop=${encodeURIComponent(shop)}`);
}
