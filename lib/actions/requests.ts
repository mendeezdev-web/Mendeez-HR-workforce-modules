"use server";

import { REQUEST_CATEGORIES, SHOPS } from "@/lib/constants";
import type { ShopRequestDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { readAppConfig } from "@/lib/live/app-config";
import { forgetRequests } from "@/lib/live/retail-requests";
import { listShopRequestDocs, nextShopRequestId, saveShopRequest } from "@/lib/records/shop-requests";

const PRIORITIES = ["urgent", "normal", "low"] as const;
const OWNER_ACTIONS = ["assign", "done", "reject", "cancel"] as const;
const OPEN = ["new", "assigned"];

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Timestamp in Pakistan time, in the format the request book already uses: "2026-12-03 14:05:00". */
function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

/** The people who run the desk (requests_config.owners). Read fresh, so a change on /config applies at once. */
async function isDeskOwner(email: string) {
  const cfg = await readAppConfig<{ owners?: string[] }>("requests_config", { fresh: true });
  const owners = (cfg?.owners || []).map((o) => String(o).toLowerCase());
  return owners.includes(email.toLowerCase());
}

function displayName(email: string) {
  return person(email)?.name || email.split("@")[0];
}

/** A shop submits a new request. A shop login can only send for its own shop. */
export async function createShopRequest(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const code = locked || text(formData.get("store"), 20);
  const shop = SHOPS.find((s) => s.code === code);
  if (shop && !(await canSeeShop(email, shop.code))) redirect("/outlets/requests");
  const category = text(formData.get("category"), 40);
  const item = text(formData.get("item"), 120);
  const description = text(formData.get("description"), 400);
  const qtyRaw = text(formData.get("qty"), 10);
  const qty = qtyRaw === "" ? null : Number(qtyRaw);
  const priority = text(formData.get("priority"), 10);
  const valid =
    !!shop &&
    !!REQUEST_CATEGORIES[category] &&
    item.length >= 3 &&
    (qty === null || (Number.isInteger(qty) && qty > 0 && qty <= 100000)) &&
    (PRIORITIES as readonly string[]).includes(priority);
  if (!valid || !shop) redirect(`/outlets/requests?shop=${encodeURIComponent(code)}&e=1`);

  let id: string;
  try {
    id = await nextShopRequestId();
  } catch {
    redirect(`/outlets/requests?shop=${shop.code}&e=2`);
  }
  const now = pktStamp();
  const name = displayName(email);
  const doc: ShopRequestDoc = {
    id,
    source: "shop",
    store_code: shop.code,
    store_name: shop.name,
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
  } catch {
    redirect(`/outlets/requests?shop=${shop.code}&e=2`);
  }
  forgetRequests();
  redirect(`/outlets/requests?shop=${shop.code}&sent=1`);
}

/** The two pages that carry the owner form: the Admin and IT desk, and Retail > Shop requests. */
const BACKS = ["/retail/requests", "/admin-desk"] as const;

/** A desk owner assigns, finishes, declines or cancels an open request in the book. */
export async function updateShopRequest(formData: FormData) {
  const want = text(formData.get("back"), 40);
  const back = (BACKS as readonly string[]).includes(want) ? want : "/retail/requests";
  // the desk owners use the Admin and IT desk; their role may not open Retail. Being a desk owner is the real check.
  const email = back === "/admin-desk" ? await requireModule("admin-desk") : await requireModule("retail");
  if (!(await isDeskOwner(email))) redirect(`${back}?e=owner`);

  const id = text(formData.get("id"), 20);
  const action = text(formData.get("action"), 20);
  if (!(OWNER_ACTIONS as readonly string[]).includes(action)) redirect(`${back}?e=1`);

  let doc: ShopRequestDoc | undefined;
  try {
    doc = (await listShopRequestDocs()).find((d) => d.id === id);
  } catch {
    redirect(`${back}?e=2`);
  }
  if (!doc) redirect(`${back}?e=1`);
  if (!OPEN.includes(String(doc.status || ""))) redirect(`${back}?e=closed`);

  const now = pktStamp();
  const name = displayName(email);
  const next: ShopRequestDoc = { ...doc, updated_at: now };
  const history = Array.isArray(doc.history) ? [...doc.history] : [];
  let label = "";
  let note = "";

  if (action === "assign") {
    const who = text(formData.get("assignee"), 60);
    const due = text(formData.get("due"), 10);
    if (!who) redirect(`${back}?e=assignee`);
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) redirect(`${back}?e=due`);
    next.status = "assigned";
    next.assignee = { name: who, phone: "" };
    next.due = due;
    label = `assigned to ${who}`;
    note = due ? `due ${due}` : "";
  } else if (action === "done") {
    const cost = Number(text(formData.get("cost"), 12).replace(/,/g, "") || "0");
    if (!Number.isFinite(cost) || cost < 0) redirect(`${back}?e=cost`);
    next.status = "done";
    next.closed_at = now;
    next.done_by = email;
    next.cost_pkr = Math.round(cost);
    label = "done";
    note = cost ? `cost Rs ${Math.round(cost)}` : "";
  } else if (action === "reject") {
    note = text(formData.get("note"), 300);
    if (!note) redirect(`${back}?e=note`);
    next.status = "rejected";
    next.reject_note = note;
    next.closed_at = now;
    next.done_by = email;
    label = "not approved";
  } else {
    note = text(formData.get("note"), 300);
    next.status = "cancelled";
    next.closed_at = now;
    next.done_by = email;
    label = "cancelled";
  }

  next.history = [...history, { at: now, by: email, name, action: label, note }];
  try {
    await saveShopRequest(next);
  } catch {
    redirect(`${back}?e=2`);
  }
  forgetRequests();
  redirect(`${back}?saved=1`);
}

