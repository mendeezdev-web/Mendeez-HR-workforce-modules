"use server";

import { redirect } from "next/navigation";
import { person, requireModule, requireWrite, shopLock } from "@/lib/access";
import { DEMAND_ADMIN_ROLES } from "@/lib/constants";
import { scopedCodes } from "@/lib/access-shops";
import { clearDemandCache } from "@/lib/live/outlet-demand";
import { newDemandDoc, pktStamp, readRaiseInput } from "@/lib/demand-rules";
import { findDemandRow, insertDemand, moveDemandRow } from "@/lib/records/demands";
import { invalidatePrefix } from "@/lib/services/cache";
import { shopByCode } from "@/lib/shops";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { CENTRAL_WAREHOUSE, MAX_BARCODE_DESIGNS } from "@/lib/constants";
import type { BarcodeCheck, StockVariant } from "@/lib/types";
import { barcodePicks, capToWarehouse, checkBarcodeLines, readStockSelections, stockDemandDoc } from "@/lib/stock-request-rules";

function stockBack(shop: string, flag: string): never {
  redirect(`/outlets/demand/stock?shop=${encodeURIComponent(shop)}&e=${encodeURIComponent(flag)}`);
}

// A shop asks the warehouse for designs, colours and sizes. Outlets module. Every design is looked up again in the stock
// list at save time; names, barcodes and sizes come from there, never from the form.
export async function raiseStockDemand(formData: FormData) {
  const email = await requireWrite("outlets");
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
  const asked = picked.value.map((sel) => {
    const variant = variants.find((v) => v.key === sel.key);
    if (!variant) stockBack(shop, "stock-design");
    return { variant, lines: sel.lines };
  });
  // only what the central warehouse holds can be asked for: more than it has is cut down, sizes it has none of are dropped
  const { picks, cut } = capToWarehouse(asked, CENTRAL_WAREHOUSE);
  if (!picks.length) stockBack(shop, "stock-nostock");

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
  back(shop, cut ? "raised-cut" : "raised");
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
  const email = await requireWrite("outlets");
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
  const email = await requireWrite("outlets");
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
    result = await moveDemandRow(id, seen, { to, by: email, at: pktStamp(), side: "shop", admin: DEMAND_ADMIN_ROLES.has(person(email)?.role || "") });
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

/** The barcodes of a list looked up in the stock list, for the shop this person may act for. Nothing is written. */
async function matchBarcodes(email: string, requested: string, lines: unknown) {
  const shop = await actingShop(email, requested);
  if (!shop) return { error: "This shop is not one you can send requests for." };
  const clean = checkBarcodeLines(lines);
  if (!clean) return { error: "The barcode list could not be read. Choose the file again." };
  let variants: StockVariant[];
  try {
    variants = (await getStockLookup()).variants as StockVariant[];
  } catch {
    return { error: "The stock list could not be read just now, so nothing was sent. Try again in a few minutes." };
  }
  const found = barcodePicks(variants, clean, CENTRAL_WAREHOUSE);
  if (!found.rows.length) return { error: "The warehouse holds none of these barcodes, so there is nothing to ask for.", left: found.left };
  if (found.tooMany) return { error: `A barcode request can hold at most ${MAX_BARCODE_DESIGNS} designs. Split the list into two requests.` };
  return { shop, found };
}

// The barcode upload on Demand (components/barcode-demand.tsx): a shop sends a list of barcodes and quantities instead
// of picking designs by hand. First the check, which shows what each barcode is; then the send. Both look every barcode
// up in the stock list on the server; names, sizes and what the warehouse holds come from there, never from the browser.
// A barcode the warehouse has none of is left out, and a quantity above what it holds is cut down to that.
export async function checkBarcodeDemand(requestedShop: string, lines: unknown): Promise<BarcodeCheck> {
  const email = await requireModule("outlets", undefined, { reads: true });
  const res = await matchBarcodes(email, String(requestedShop ?? ""), lines);
  if ("error" in res) return { ok: false, error: res.error ?? "", left: res.left };
  return { ok: true, rows: res.found.rows, left: res.found.left, designs: res.found.picks.length, pieces: res.found.rows.reduce((n, r) => n + r.qty, 0) };
}

export async function raiseBarcodeDemand(requestedShop: string, lines: unknown, priorityRaw: string, noteRaw: string): Promise<{ ok: true; shop: string } | { ok: false; error: string }> {
  const email = await requireWrite("outlets");
  const res = await matchBarcodes(email, String(requestedShop ?? ""), lines);
  if ("error" in res) return { ok: false, error: res.error ?? "" };
  const who = person(email);
  const built = stockDemandDoc(res.found.picks, {
    shop: { code: res.shop, name: shopByCode(res.shop)?.name ?? res.shop },
    by: { email, name: who?.name ?? email },
    at: pktStamp(),
    note: String(noteRaw ?? "").replace(/[<>]/g, "").trim().slice(0, 240),
    priority: priorityRaw === "urgent" ? "urgent" : "normal",
  });
  if (!built.ok) return { ok: false, error: "The request could not be built from that list. Check the list and try again." };
  try {
    await insertDemand(built.value, email);
  } catch {
    return { ok: false, error: "The save failed. Nothing was sent. Try again in a minute." };
  }
  clearDemandCache();
  invalidatePrefix("outlet:");
  return { ok: true, shop: res.shop };
}
