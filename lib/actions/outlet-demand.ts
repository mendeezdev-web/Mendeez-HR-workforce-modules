"use server";

import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { clearDemandCache } from "@/lib/live/outlet-demand";
import { newDemandDoc, pktStamp, readRaiseInput } from "@/lib/demand-rules";
import { findDemandRow, insertDemand, moveDemandRow } from "@/lib/records/demands";
import { invalidatePrefix } from "@/lib/services/cache";
import { shopByCode } from "@/lib/shops";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { readStockSelections, stockDemandDoc } from "@/lib/stock-request-rules";

function stockBack(shop: string, flag: string): never {
  redirect(`/outlets/demand/stock?shop=${encodeURIComponent(shop)}&e=${encodeURIComponent(flag)}`);
}

// A shop asks the warehouse for designs, colours and sizes. Outlets module. Every design is looked up again in the stock
// list at save time; names, barcodes and sizes come from there, never from the form.
export async function raiseStockDemand(formData: FormData) {
  const email = await requireModule("outlets");
  const requested = String(formData.get("shop") ?? "");
  const shop = await actingShop(email, requested);
  if (!shop) redirect("/outlets/demand?e=shop");

  const picked = readStockSelections([...formData.entries()].map(([k, v]) => [k, String(v)] as [string, string]));
  if (!picked.ok) stockBack(shop, picked.error);

  let feed: Awaited<ReturnType<typeof getStockLookup>>;
  try {
    feed = await getStockLookup();
  } catch {
    stockBack(shop, "stock-feed");
  }
  const variants = feed.variants;
  const picks = picked.value.map((sel) => {
    const variant = variants.find((v) => v.key === sel.key);
    if (!variant) stockBack(shop, "stock-design");
    return { variant, lines: sel.lines };
  });

  const who = person(email);
  const note = String(formData.get("note") ?? "").replace(/[<>]/g, "").trim().slice(0, 240);
  const priority = String(formData.get("priority") ?? "") === "urgent" ? "urgent" : "normal";
  const built = stockDemandDoc(picks, {
    shop: { code: shop, name: shopByCode(shop)?.name ?? shop },
    by: { email, name: who?.name ?? email },
    at: pktStamp(),
    note,
    priority,
  });
  if (!built.ok) stockBack(shop, built.error);
  try {
    await insertDemand(built.value, email);
  } catch {
    stockBack(shop, "save");
  }
  clearDemandCache();
  invalidatePrefix("outlet:");
  back(shop, "raised");
}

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
