"use server";

import { UPLOADER_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { checkSheet, createDrafts, publishBatch } from "@/lib/live/product-uploader";
import { canPublish } from "@/lib/live/shopify-publish";

// Check a pasted sheet. Writes nothing to Shopify (the AI checker, which runs on Gemini, only reads the sheet).
export async function checkSheetAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const result = await checkSheet(String(formData.get("sheet") || ""), email, String(formData.get("label") || ""));
  if ("error" in result) redirect(`${UPLOADER_PAGE}?error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${result.id}`);
}

// Create DRAFT products for the ready rows. Needs the explicit confirm box to be ticked.
export async function createDraftsAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const id = Number(formData.get("batch"));
  if (formData.get("confirm") !== "yes") redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent("Tick the confirm box to create the drafts.")}`);
  const result = await createDrafts(id, email);
  if ("error" in result) redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${id}`);
}

// Publish the drafts of a batch to the website (Ata only). Each draft must have a picture, central stock and alt text.
export async function publishBatchAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const id = Number(formData.get("batch"));
  if (!canPublish(email)) redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent("You are not allowed to publish to the website.")}`);
  if (formData.get("confirm") !== "yes") redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent("Tick the confirm box to publish.")}`);
  const result = await publishBatch(id, email);
  if ("error" in result) redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${id}&done=${result.published}`);
}
