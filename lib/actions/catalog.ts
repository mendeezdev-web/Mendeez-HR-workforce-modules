"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { invalidatePrefix } from "@/lib/services/cache";
import { publishCatalogProduct } from "@/lib/live/catalog-publish";
import { canPublish } from "@/lib/live/shopify-publish";

// Publish one ACTIVE product to the Online Store. Ata only, and only after the confirm box is ticked.
export async function publishCatalogAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const handle = String(formData.get("handle") || "");
  const back = `/ecom-ops/catalog?handle=${encodeURIComponent(handle)}`;
  if (!canPublish(email)) redirect(`${back}&error=${encodeURIComponent("You are not allowed to publish to the website.")}`);
  if (formData.get("confirm") !== "yes") redirect(`${back}&error=${encodeURIComponent("Tick the confirm box to publish.")}`);
  let title = "";
  try {
    ({ title } = await publishCatalogProduct(handle, email));
    invalidatePrefix("catalog:");
  } catch (e) {
    redirect(`${back}&error=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 300) : "Publish failed.")}`);
  }
  redirect(`${back}&done=${encodeURIComponent(title)}`);
}
