"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { markUndone } from "@/lib/live/product-uploader";
import { findChange, undoChange } from "@/lib/live/shopify-write";

// Undo one change this app made in Shopify. The write engine checks who may, and that nobody changed it since.
export async function undoShopifyChangeAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  const id = Number(formData.get("id")) || 0;
  // only our own pages: the address comes from the form
  const asked = String(formData.get("back") || "");
  const back = /^\/ecom-ops\/(uploader|catalog)(\?batch=\d+)?$/.test(asked) ? asked : "/ecom-ops/uploader";
  const go = (flag: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${flag}`);
  if (formData.get("confirm") !== "yes") go(`error=${encodeURIComponent("Tick the box to undo the change.")}`);
  const result = await undoChange(email, id);
  if (!result.ok) return go(`error=${encodeURIComponent(result.error)}`);
  let note = result.note;
  try {
    const change = await findChange(id);
    if (change) await markUndone(change);
  } catch {
    note = note || "It is undone in Shopify, but the batch below could not be updated.";
  }
  go(`undone=${id}${note ? `&error=${encodeURIComponent(note)}` : ""}`);
}
