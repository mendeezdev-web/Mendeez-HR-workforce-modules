"use server";

import { CASH_FINANCE_ROLES, SHOPS } from "@/lib/constants";
import type { CashDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { canSeeShop, mayWriteCash } from "@/lib/access-shops";
import { canReviewRewards, forgetOutletCash } from "@/lib/live/outlet-cash";
import { getCashDoc, insertCashDoc, listCashStore, markCashVoid, nextCashId, replaceCashDoc } from "@/lib/records/shop-cash";
import { pktToday } from "@/lib/services/dates";
import { cashRuleEntry, voidRefusal } from "@/lib/shop-cash-rules";
import { pettyBoxEntry, voidWouldShort } from "@/lib/petty-box";
import { cashText, pktStamp, saveCashEntry } from "@/lib/shop-cash-save";

/** Finance and the owner are exempt from the shop rules (age, type, reviewed entries). Never a shop-locked login. */
function cashFinance(email: string) {
  return !shopLock(email) && CASH_FINANCE_ROLES.has(person(email)?.role || "");
}

function text(value: FormDataEntryValue | null, max: number) {
  return cashText(value, max);
}

/** Records one cash-book entry for a shop. The fields used depend on the type chosen; the others are ignored. */
export async function addCashEntry(formData: FormData) {
  const email = await requireModule("outlets", "outlets:cash");
  const locked = shopLock(email);
  const code = locked || text(formData.get("store"), 20);
  const shop = SHOPS.find((s) => s.code === code);
  if (shop && !(await canSeeShop(email, shop.code))) redirect("/outlets/cash");
  if (!shop) redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=1`);
  if (!(await mayWriteCash(email, code))) redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=cashwho`);
  const flag = await saveCashEntry(formData, email, code, text(formData.get("type"), 30));
  if (flag !== "saved") redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=${flag}`);
  forgetOutletCash();
  redirect(`/outlets/cash?shop=${code}&saved=1`);
}

/** Voids an entry. The entry stays in the book, marked void, and a void record says who did it and why. */
export async function voidCashEntry(formData: FormData) {
  const email = await requireModule("outlets", "outlets:cash");
  const locked = shopLock(email);
  const id = text(formData.get("id"), 20);
  const reason = text(formData.get("reason"), 200);
  const back = (shopCode: string, flag: string): never => redirect(`/outlets/cash?shop=${encodeURIComponent(shopCode)}&e=${flag}`);

  let doc: CashDoc | null = null;
  try {
    doc = await getCashDoc(id);
  } catch {
    back(locked, "2");
  }
  if (!doc) back(locked, "1");
  const shopCode = String(doc!.store);
  if (locked && shopCode !== locked) back(locked, "1");
  if (!(await canSeeShop(email, shopCode))) back("", "1");
  if (!(await mayWriteCash(email, shopCode))) back(shopCode, "cashwho");
  if (doc!.void || doc!.type === "void") back(shopCode, "void");
  if (!reason) back(shopCode, "reason");

  // The live dashboard's rule: a shop voids its own recent entries, and never one finance has already acted on.
  let book: CashDoc[] = [];
  try {
    book = await listCashStore(shopCode);
  } catch {
    back(shopCode, "2");
  }
  const refusal = voidRefusal(book.map(cashRuleEntry), cashRuleEntry(doc!), cashFinance(email), pktToday());
  if (refusal) back(shopCode, refusal);
  // a top-up that was already spent cannot be voided by the shop: the box would read below zero without it
  if (!cashFinance(email) && voidWouldShort(book.map(pettyBoxEntry), { id: String(doc!.id), type: String(doc!.type), date: String(doc!.date || "") }, pktToday())) back(shopCode, "voidshort");

  const name = person(email)?.name || email.split("@")[0];
  const now = pktStamp();
  const voided = { ...doc!, void: true, void_at: now, void_by: email, void_by_name: name, void_reason: reason };
  // The flag is set first, and only if the entry is still live: a second request for the same entry stops here.
  let marked = false;
  try {
    marked = await markCashVoid(voided);
  } catch {
    back(shopCode, "2");
  }
  if (!marked) back(shopCode, "voidrace");
  try {
    const voidId = await nextCashId(shopCode);
    await insertCashDoc({
      id: voidId,
      type: "void",
      at: now,
      by: email,
      by_name: name,
      store: shopCode,
      date: doc!.date,
      amount: 0,
      details: { of_id: doc!.id, of_type: doc!.type, of_amount: doc!.amount, of_date: doc!.date, of_by: doc!.by_name, reason },
      note: "",
    });
  } catch {
    // The void record could not be written: put the entry back as it was, so the book never holds a void with no record.
    await replaceCashDoc(doc!).catch((e) => console.error("[shop-cash] void of", doc!.id, "could not be undone:", e instanceof Error ? e.message : "unknown error"));
    back(shopCode, "2");
  }
  forgetOutletCash();
  redirect(`/outlets/cash?shop=${shopCode}&saved=1`);
}

/**
 * The area manager's or finance's verdict on a staff till reward: "looks right", or "not right" with a few words why.
 * Saved as its own entry (type reward_review, amount 0) that names the reward entry; the reward itself is never edited.
 * A later review of the same entry replaces the earlier one on the page; both stay in the book.
 */
export async function reviewReward(formData: FormData) {
  const email = await requireModule("outlets", "outlets:cash");
  const id = text(formData.get("id"), 20);
  const back = String(formData.get("back") || "");
  const ok = formData.get("ok") === "1";
  const note = text(formData.get("note"), 300);
  const to = (flag: string, shopCode: string): never => {
    const safe = back.startsWith("/outlets/cash?") ? back : `/outlets/cash?shop=${encodeURIComponent(shopCode)}`;
    redirect(`${safe}&${flag}#rewards`);
  };
  if (!canReviewRewards(email)) to("e=review", "");
  let doc: CashDoc | null = null;
  try {
    doc = await getCashDoc(id);
  } catch {
    to("e=2", "");
  }
  const details = (doc?.details || {}) as Record<string, unknown>;
  if (!doc || doc.void || doc.type !== "expense" || details.category !== "reward") to("e=1", "");
  const shopCode = String(doc!.store);
  if (!(await canSeeShop(email, shopCode))) to("e=1", shopCode);
  if (!ok && note.length < 4) to("e=reviewnote", shopCode);
  try {
    await insertCashDoc({
      id: await nextCashId(shopCode),
      type: "reward_review",
      at: pktStamp(),
      by: email,
      by_name: person(email)?.name || email.split("@")[0],
      store: shopCode,
      date: doc!.date,
      amount: 0,
      details: { of_id: doc!.id, ok, note, bills: details.bills || [], seller_name: details.seller_name || "" },
      note: "",
    });
  } catch {
    to("e=2", shopCode);
  }
  forgetOutletCash();
  to("saved=1", shopCode);
}
