"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { invalidatePrefix } from "@/lib/services/cache";
import { publishCatalogProduct } from "@/lib/live/catalog-publish";
import { canPublish } from "@/lib/live/shopify-publish";
import { userMessage } from "@/lib/services/errors";

// Publish one ACTIVE product to the Online Store, only after the confirm box is ticked. The write engine checks the person.
export async function publishCatalogAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const handle = String(formData.get("handle") || "");
  const back = `/ecom-ops/catalog?handle=${encodeURIComponent(handle)}`;
  if (!canPublish(email)) redirect(`${back}&error=${encodeURIComponent("You are not allowed to publish to the website.")}`);
  if (formData.get("confirm") !== "yes") redirect(`${back}&error=${encodeURIComponent("Tick the confirm box to publish.")}`);
  let title = "";
  let note = "";
  try {
    ({ title, note } = await publishCatalogProduct(handle, email, String(formData.get("seen") || "")));
    invalidatePrefix("catalog:");
  } catch (e) {
    redirect(`${back}&error=${encodeURIComponent(userMessage(e, "Publish failed.", 300))}`);
  }
  redirect(`${back}&done=${encodeURIComponent(title)}${note ? `&error=${encodeURIComponent(note)}` : ""}`);
}
