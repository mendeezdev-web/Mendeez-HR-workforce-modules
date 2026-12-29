"use server";

import { PRODUCT_CHECKS } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { invalidatePrefix } from "@/lib/services/cache";
import { publishCatalogProduct } from "@/lib/live/catalog-publish";
import { canPublish } from "@/lib/live/shopify-publish";
import { userMessage } from "@/lib/services/errors";

// Publish one ACTIVE product to the Online Store, only after pictures, details and price are ticked. The write engine checks the person.
export async function publishCatalogAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const handle = String(formData.get("handle") || "");
  const back = `/ecom-ops/catalog?handle=${encodeURIComponent(handle)}`;
  if (!canPublish(email)) redirect(`${back}&error=${encodeURIComponent("Only Sufyan approves products for the website.")}`);
  const checks = Object.keys(PRODUCT_CHECKS).filter((c) => formData.get(`check-${c}`) === "yes");
  let title = "";
  let note = "";
  try {
    ({ title, note } = await publishCatalogProduct(handle, email, String(formData.get("seen") || ""), checks));
    invalidatePrefix("catalog:");
  } catch (e) {
    redirect(`${back}&error=${encodeURIComponent(userMessage(e, "Publish failed.", 300))}`);
  }
  redirect(`${back}&done=${encodeURIComponent(title)}${note ? `&error=${encodeURIComponent(note)}` : ""}`);
}
