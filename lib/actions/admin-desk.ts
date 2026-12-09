"use server";

import { REQUEST_CATEGORIES } from "@/lib/constants";
import type { ShopRequestDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { deskAccess } from "@/lib/live/admin-desk";
import { forgetRequests } from "@/lib/live/retail-requests";
import { nextShopRequestId, saveShopRequest } from "@/lib/records/shop-requests";

const PRIORITIES = ["urgent", "normal", "low"] as const;

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Pakistan time in the request book's format: "2026-12-03 14:05:00". */
function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Raise a request from the Admin and IT desk into the shared request book (app_shop_requests). Who may raise for which
 * location is decided by deskAccess: desk owners and admins anywhere, a shop login its own shop, everyone else an office.
 */
export async function createDeskRequest(formData: FormData) {
  const email = await requireModule("admin-desk");
  const access = await deskAccess(email);
  const code = text(formData.get("place"), 20);
  const place = access.raisePlaces.find((p) => p.code === code);
  const category = text(formData.get("category"), 40);
  const item = text(formData.get("item"), 120);
  const description = text(formData.get("description"), 400);
  const qtyRaw = text(formData.get("qty"), 10);
  const qty = qtyRaw === "" ? null : Number(qtyRaw);
  const priority = text(formData.get("priority"), 10) || "normal";
  const valid =
    !!place &&
    !!REQUEST_CATEGORIES[category] &&
    item.length >= 3 &&
    (qty === null || (Number.isInteger(qty) && qty > 0 && qty <= 100000)) &&
    (PRIORITIES as readonly string[]).includes(priority);
  if (!valid || !place) redirect("/admin-desk?e=1");

  let id: string;
  try {
    id = await nextShopRequestId();
  } catch (e) {
    console.error("admin-desk: could not read the next request id:", e instanceof Error ? e.message : e);
    redirect("/admin-desk?e=2");
  }
  const now = pktStamp();
  const name = person(email)?.name || email.split("@")[0];
  const doc: ShopRequestDoc = {
    id,
    source: "shop", // the legacy book's only raised source; walk findings are "walk"
    store_code: place.code,
    store_name: place.name,
    kind: REQUEST_CATEGORIES[category][1],
    category,
    item,
    description,
    qty,
    priority,
    photos: [],
    status: "new",
    created_at: now,
    created_by: email,
    created_name: name,
    updated_at: now,
    history: [{ at: now, by: email, name, action: "submitted", note: "" }],
  };
  try {
    await saveShopRequest(doc);
  } catch (e) {
    console.error("admin-desk: request save failed:", e instanceof Error ? e.message : e);
    redirect("/admin-desk?e=2");
  }
  forgetRequests();
  redirect("/admin-desk?sent=1");
}
