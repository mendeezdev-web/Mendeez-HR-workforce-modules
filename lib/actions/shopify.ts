"use server";

import { redirect } from "next/navigation";
import { EDIT_PHOTOS_PAGE } from "@/lib/constants";
import { photosTakenOff } from "@/lib/live/edit-page";
import { markUndone } from "@/lib/live/product-uploader";
import { findChange, undoChange } from "@/lib/live/shopify-write";
import { requireUser } from "@/lib/session";

const WEBSITE_PAGES = ["/website/changes", "/website/order"];

// Undo one change this app made in Shopify. People of several screens use it, so the write engine checks who may undo which
// change, and that nobody changed it since.
export async function undoShopifyChangeAction(formData: FormData) {
  // only our own pages: the address comes from the form
  const asked = String(formData.get("back") || "");
  const email = await requireUser({ module: asked === EDIT_PHOTOS_PAGE ? "creative" : WEBSITE_PAGES.includes(asked) ? "website" : "ecom-ops" });
  const id = Number(formData.get("id")) || 0;
  const back = /^\/ecom-ops\/(uploader|catalog)(\?batch=\d+)?$/.test(asked) || asked === EDIT_PHOTOS_PAGE || WEBSITE_PAGES.includes(asked) ? asked : "/ecom-ops/uploader";
  const go = (flag: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${flag}`);
  if (formData.get("confirm") !== "yes") go(`error=${encodeURIComponent("Tick the box to undo the change.")}`);
  const result = await undoChange(email, id);
  if (!result.ok) return go(`error=${encodeURIComponent(result.error)}`);
  let note = result.note;
  try {
    const change = await findChange(id);
    if (change?.kind === "page_photos") await photosTakenOff(id);
    else if (change) await markUndone(change);
  } catch {
    note = note || "It is undone in Shopify, but the list below could not be updated.";
  }
  go(`undone=${id}${note ? `&error=${encodeURIComponent(note)}` : ""}`);
}
