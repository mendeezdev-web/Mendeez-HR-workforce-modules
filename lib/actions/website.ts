"use server";

import { redirect } from "next/navigation";
import { requireWebsiteJobs } from "@/lib/access";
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
