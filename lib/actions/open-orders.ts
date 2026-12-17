"use server";

import { OPEN_ORDERS_PAGE, PO_CONFIRM_KEY } from "@/lib/constants";
import type { OpenOrdersFeed, PoConfirmDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { getOpenOrdersFeed } from "@/lib/live/open-orders";
import { attestWeek, confirmDoc, confirmOrder, linkReceipt } from "@/lib/open-orders";
import { invalidate } from "@/lib/services/cache";

// The weekly answers on open orders. Planning writes them (the planning module, not a read-only role, not a shop
// login). Nothing here writes to GTech: an answer changes what the stock picture and the Buy tab count as on order.

type Change = (doc: PoConfirmDoc, feed: OpenOrdersFeed, who: { by: string; byName: string; at: string; today: string }, policy: { grace: number; graceProd: number }) => { ok: true; doc: PoConfirmDoc } | { ok: false; error: string };

function back(keep: string, flag: string): never {
  redirect(`${OPEN_ORDERS_PAGE}?${keep ? `${keep}&` : ""}${flag}`);
}

/** The filters the page was showing, carried through the save. Only known keys, only safe characters. */
function keepOf(formData: FormData): string {
  const q = new URLSearchParams();
  for (const key of ["show", "q", "page"]) {
    const value = String(formData.get(`keep_${key}`) ?? "").slice(0, 60);
    if (value && /^[\w .\/-]+$/.test(value)) q.set(key, value);
  }
  return q.toString();
}

async function save(formData: FormData, done: string, change: Change): Promise<never> {
  const email = await requireWrite("planning");
  const keep = keepOf(formData);
  if (shopLock(email)) back(keep, "e=who");

  let feed: OpenOrdersFeed;
  try {
    feed = await getOpenOrdersFeed();
  } catch {
    back(keep, "e=feed");
  }
  let row: Awaited<ReturnType<typeof readAppConfigRow<PoConfirmDoc>>>;
  try {
    row = await readAppConfigRow<PoConfirmDoc>(PO_CONFIRM_KEY);
  } catch {
    back(keep, "e=save");
  }
  const policy = (await readAppConfig<{ unconfirmed_order_grace_days?: number; unconfirmed_production_grace_days?: number }>("buy_policy")) || {};
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  const who = { by: email, byName: person(email)?.name || email, at: iso.replace("T", " ").slice(0, 19), today: iso.slice(0, 10) };
  const result = change(confirmDoc(row?.value), feed, who, { grace: Number(policy.unconfirmed_order_grace_days) || 30, graceProd: Number(policy.unconfirmed_production_grace_days) || 120 });
  if (!result.ok) back(keep, `e=${encodeURIComponent(result.error)}`);

  // the write carries the version that was read, so two answers saved at the same moment cannot overwrite each other
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<PoConfirmDoc>(PO_CONFIRM_KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    back(keep, "e=save");
  }
  if (!wrote) back(keep, "e=changed");
  invalidate("feed:stock-picture");
  back(keep, done);
}

export async function answerOrder(formData: FormData) {
  const input = {
    po_no: String(formData.get("po_no") ?? ""),
    status: String(formData.get("status") ?? ""),
    qty_remaining: String(formData.get("qty_remaining") ?? ""),
    promised_date: String(formData.get("promised_date") ?? ""),
    note: String(formData.get("note") ?? ""),
  };
  await save(formData, `ok=${encodeURIComponent(input.po_no.trim().slice(0, 40))}`, (doc, feed, who) => confirmOrder(doc, feed, input, who));
}

export async function signOffWeek(formData: FormData) {
  await save(formData, "ok=week", (doc, feed, who, policy) => attestWeek(doc, feed, policy.grace, policy.graceProd, who));
}

export async function explainReceipt(formData: FormData) {
  const input = { rec_no: String(formData.get("rec_no") ?? ""), po_no: String(formData.get("po_no") ?? ""), reason: String(formData.get("reason") ?? "") };
  await save(formData, "ok=receipt", (doc, feed, who) => linkReceipt(doc, feed, input, who));
}
