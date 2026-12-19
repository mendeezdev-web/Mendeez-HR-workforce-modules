"use server";

import { BACKS, OPEN_REQUEST_STATUSES, OWNER_ACTIONS, PRIORITIES, REQUEST_CATEGORIES, SHOPS } from "@/lib/constants";
import type { ShopRequestDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { canActOnRequests } from "@/lib/live/admin-desk";
import { readAppConfig } from "@/lib/live/app-config";
import { forgetRequests } from "@/lib/live/retail-requests";
import { fromDefect } from "@/lib/request-rules";
import { defectDocs } from "@/lib/records/photo-walks";
import { listShopRequestDocs, nextShopRequestId, saveShopRequest } from "@/lib/records/shop-requests";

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

type OwnerFields = { assignee?: string; due?: string; cost?: string; note?: string };

/**
 * The request after a desk owner assigns, finishes, declines, cancels or reopens it, with the history line added. The
 * error is the flag RequestMessage knows (assignee, due, cost, note). The caller has checked the request is open (or,
 * for reopen, finished).
 */
function ownerChange(doc: ShopRequestDoc, action: string, f: OwnerFields, email: string): { next: ShopRequestDoc } | { error: "assignee" | "due" | "cost" | "note" } {
  const now = pktStamp();
  const name = displayName(email);
  const next: ShopRequestDoc = { ...doc, updated_at: now };
  const history = Array.isArray(doc.history) ? [...doc.history] : [];
  let label = "";
  let note = "";

  if (action === "assign") {
    const who = String(f.assignee || "");
    const due = String(f.due || "");
    if (!who) return { error: "assignee" };
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "due" };
    next.status = "assigned";
    next.assignee = { name: who, phone: "" };
    next.due = due;
    label = `assigned to ${who}`;
    note = due ? `due ${due}` : "";
  } else if (action === "done") {
    const cost = Number(String(f.cost || "").replace(/,/g, "") || "0");
    if (!Number.isFinite(cost) || cost < 0) return { error: "cost" };
    next.status = "done";
    next.closed_at = now;
    next.done_by = email;
    next.cost_pkr = Math.round(cost);
    label = "done";
    note = cost ? `cost Rs ${Math.round(cost)}` : "";
  } else if (action === "reject") {
    note = String(f.note || "");
    if (!note) return { error: "note" };
    next.status = "rejected";
    next.reject_note = note;
    next.closed_at = now;
    next.done_by = email;
    label = "not approved";
  } else if (action === "reopen") {
    // back to "new, nobody on it": the days allowed count again from now (reopened_at), and the old finish is in the history
    note = String(f.note || "");
    next.status = "new";
    next.reopened_at = now;
    next.reopened = (Number(doc.reopened) || 0) + 1;
    for (const k of ["closed_at", "done_by", "reject_note", "assignee", "due"]) delete next[k];
    label = "reopened";
  } else {
    note = String(f.note || "");
    next.status = "cancelled";
    next.closed_at = now;
    next.done_by = email;
    label = "cancelled";
  }

  next.history = [...history, { at: now, by: email, name, action: label, note }];
  return { next };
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
  if (!OPEN_REQUEST_STATUSES.includes(String(doc.status || ""))) redirect(`${back}?e=closed`);

  const changed = ownerChange(doc, action, { assignee: text(formData.get("assignee"), 60), due: text(formData.get("due"), 10), cost: text(formData.get("cost"), 12), note: text(formData.get("note"), 300) }, email);
  if ("error" in changed) redirect(`${back}?e=${changed.error}`);
  const next = changed.next;
  try {
    await saveShopRequest(next);
  } catch {
    redirect(`${back}?e=2`);
  }
  forgetRequests();
  redirect(`${back}?saved=1`);
}


/**
 * The request dialog on the Admin and IT desk and on Retail > Shop requests (components/request-dialog.tsx): a desk
 * owner, the owner or the tech master assigns, closes (done, not approved, cancelled) or reopens one request. It answers instead of redirecting, so the dialog can show what was wrong.
 *
 * A finding from the daily walk ("W-" id) is not in the book until someone acts on it: the first action writes it into
 * the book under a new R- id, linked to the finding by defect_id, and then applies the action. The finding itself stays
 * with the daily walk, which closes it when a later walk shows it fixed.
 */
export async function requestDialogAction(from: string, id: string, action: string, fields: OwnerFields): Promise<{ ok: true } | { ok: false; error: string }> {
  // as in updateShopRequest: a desk owner may have only one of the two screens. canActOnRequests is the real check.
  const email = from === "/admin-desk" ? await requireModule("admin-desk") : await requireModule("retail");
  if (!(await canActOnRequests(email, { fresh: true }))) return { ok: false, error: "Only the people who run the desk, the owner and the tech master can change a request." };
  const reopen = action === "reopen";
  if (!reopen && !(OWNER_ACTIONS as readonly string[]).includes(action)) return { ok: false, error: "Reload the page and try again." };
  const f: OwnerFields = {
    assignee: text(String(fields?.assignee ?? ""), 60),
    due: text(String(fields?.due ?? ""), 10),
    cost: text(String(fields?.cost ?? ""), 12),
    note: text(String(fields?.note ?? ""), 300),
  };
  const wanted = text(String(id ?? ""), 60);

  try {
    const docs = await listShopRequestDocs();
    let doc: ShopRequestDoc | undefined;
    if (wanted.startsWith("W-")) {
      const defectId = wanted.slice(2);
      doc = docs.find((d) => String(d.defect_id || "") === defectId && !String(d.id).startsWith("W-"));
      if (!doc) {
        const defect = (await defectDocs()).find((d) => String(d.id || "") === defectId);
        if (!defect) return { ok: false, error: "That finding is no longer on the daily walk. Reload the page." };
        const found = fromDefect(defect);
        doc = {
          ...found,
          id: await nextShopRequestId(),
          kind: (REQUEST_CATEGORIES[found.category] || REQUEST_CATEGORIES.other)[1],
          photos: [],
          created_by: "",
          updated_at: found.created_at,
          history: [{ at: found.created_at, by: "", name: "Daily walk", action: "found on the daily walk", note: "" }],
        };
      }
    } else {
      doc = docs.find((d) => d.id === wanted);
    }
    if (!doc) return { ok: false, error: "That request was not found. Reload the page." };
    const open = OPEN_REQUEST_STATUSES.includes(String(doc.status || ""));
    if (reopen && open) return { ok: false, error: "That request is already open." };
    if (!reopen && !open) return { ok: false, error: "That request is already finished. Reopen it first." };

    const changed = ownerChange(doc, action, f, email);
    if ("error" in changed) {
      const why = { assignee: "Name the person it is assigned to.", due: "The due date must be a date.", cost: "The cost must be a number of rupees.", note: "Add a short note for this." };
      return { ok: false, error: why[changed.error] };
    }
    await saveShopRequest(changed.next);
  } catch (e) {
    console.error("requests: dialog action failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "Could not save. Try again in a minute." };
  }
  forgetRequests();
  return { ok: true };
}
