"use server";

import { redirect } from "next/navigation";
import { requireWebsiteJobs } from "@/lib/access";
import { switchCategoryOrder } from "@/lib/live/category-order";
import { savePick } from "@/lib/live/website";
import { userMessage } from "@/lib/services/errors";

// Keeps the category page Ata chose for a sold-out product (Ata only, checked in savePick). Nothing is sent to Shopify.
export async function pickSoldOutPageAction(formData: FormData) {
  const email = await requireWebsiteJobs();
  const product = String(formData.get("product") || "");
  let wrong: string;
  try {
    wrong = await savePick(email, product, String(formData.get("target") || ""));
  } catch (e) {
    wrong = userMessage(e, "It could not be saved. Try again.");
  }
  redirect(`/website/sold-out?${wrong ? "error" : "ok"}=${encodeURIComponent(wrong || `Saved for ${product}.`)}`);
}

// Switches the daily category order on or off (Ata only, checked in switchCategoryOrder).
export async function switchCategoryOrderAction(formData: FormData) {
  const email = await requireWebsiteJobs();
  const on = formData.get("to") === "on";
  let wrong = "";
  if (on && formData.get("confirm") !== "yes") wrong = "Tick the box first: the job on the laptop and this one must never both run.";
  else {
    try {
      wrong = await switchCategoryOrder(email, on);
    } catch (e) {
      wrong = userMessage(e, "It could not be saved. Nothing was changed.");
    }
  }
  redirect(`/website/order?${wrong ? "error" : "ok"}=${encodeURIComponent(wrong || `The daily category order is ${on ? "on" : "off"}.`)}`);
}
