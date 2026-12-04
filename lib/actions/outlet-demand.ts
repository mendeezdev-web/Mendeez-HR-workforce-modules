"use server";

import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { clearDemandCache } from "@/lib/live/outlet-demand";
import { newDemandDoc, pktStamp, readRaiseInput } from "@/lib/demand-rules";
import { findDemandRow, insertDemand, moveDemandRow } from "@/lib/records/demands";
import { invalidatePrefix } from "@/lib/services/cache";
import { shopByCode } from "@/lib/shops";

function back(shop: string, flag: string): never {
  redirect(`/outlets/demand?shop=${encodeURIComponent(shop)}&e=${encodeURIComponent(flag)}`);
}

/** The shop this person may act for. A shop login is locked to its own shop; others may only use shops in their scope. */
async function actingShop(email: string, requested: string): Promise<string | null> {
  const locked = shopLock(email);
  const code = locked || requested;
  if (!shopByCode(code)) return null;
  const codes = await scopedCodes(email);
  if (codes && !codes.includes(code)) return null;
  return code;
}

// A shop raises a request for stock or supplies. Outlets module. The shop is taken from the login or the scope, never
// from the form alone.
export async function raiseDemand(formData: FormData) {
  const email = await requireModule("outlets");
  const requested = String(formData.get("shop") ?? "");
  const shop = await actingShop(email, requested);
  if (!shop) redirect("/outlets/demand?e=shop");

  const input = readRaiseInput({
    kind: String(formData.get("kind") ?? ""),
    item: String(formData.get("item") ?? ""),
    qty: String(formData.get("qty") ?? ""),
    unit: String(formData.get("unit") ?? ""),
    priority: String(formData.get("priority") ?? ""),
    note: String(formData.get("note") ?? ""),
  });
  if (!input.ok) back(shop, input.error);

  const who = person(email);
  const doc = newDemandDoc(input.value, { code: shop, name: shopByCode(shop)?.name ?? shop }, { email, name: who?.name ?? email }, pktStamp());
  try {
    await insertDemand(doc, email);
  } catch {
    back(shop, "save");
  }
  clearDemandCache();
  invalidatePrefix("outlet:");
  back(shop, "raised");
}

// The shop marks a request received once the stock has arrived. Only for requests from its own shop, and only when the
// request is on the way (the status rules check that).
async function shopMove(formData: FormData, to: "received" | "cancelled") {
  const email = await requireModule("outlets");
  const id = Number(formData.get("id"));
  const seen = Number(formData.get("seen"));
  const requested = String(formData.get("shop") ?? "");
  const shop = await actingShop(email, requested);
  if (!shop) redirect("/outlets/demand?e=shop");
  if (!Number.isInteger(id) || !Number.isInteger(seen)) back(shop, "missing");

  let row: Awaited<ReturnType<typeof findDemandRow>>;
  try {
    row = await findDemandRow(id);
  } catch {
    back(shop, "save");
  }
  if (!row || row.doc.store_code !== shop) back(shop, "missing");

  let result: Awaited<ReturnType<typeof moveDemandRow>>;
  try {
    result = await moveDemandRow(id, seen, { to, by: email, at: pktStamp() });
  } catch {
    back(shop, "save");
  }
  clearDemandCache();
  invalidatePrefix("outlet:");
  if (result !== "ok") back(shop, result);
  back(shop, "moved");
}

// The shop marks its own request received, once the stock has arrived.
export async function markDemandReceived(formData: FormData) {
  return shopMove(formData, "received");
}

// The shop cancels its own request, while it is still only requested (the status rules check that).
export async function cancelDemand(formData: FormData) {
  return shopMove(formData, "cancelled");
}
