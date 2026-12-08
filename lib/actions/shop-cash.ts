"use server";

import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { forgetOutletCash } from "@/lib/live/outlet-cash";
import { getCashDoc, insertCashDoc, nextCashId, replaceCashDoc, type CashDoc } from "@/lib/records/shop-cash";
import { cashText, pktStamp, saveCashEntry } from "@/lib/shop-cash-save";
import { SHOPS } from "@/lib/shops";

function text(value: FormDataEntryValue | null, max: number) {
  return cashText(value, max);
}

/** Records one cash-book entry for a shop. The fields used depend on the type chosen; the others are ignored. */
export async function addCashEntry(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const code = locked || text(formData.get("store"), 20);
  const shop = SHOPS.find((s) => s.code === code);
  if (shop && !(await canSeeShop(email, shop.code))) redirect("/outlets/cash");
  if (!shop) redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=1`);
  const flag = await saveCashEntry(formData, email, code, text(formData.get("type"), 30));
  if (flag !== "saved") redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=${flag}`);
  forgetOutletCash();
  redirect(`/outlets/cash?shop=${code}&saved=1`);
}

/** Voids an entry. The entry stays in the book, marked void, and a void record says who did it and why. */
export async function voidCashEntry(formData: FormData) {
  const email = await requireModule("outlets");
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
  if (doc!.void || doc!.type === "void") back(shopCode, "void");
  if (!reason) back(shopCode, "reason");

  const name = person(email)?.name || email.split("@")[0];
  const now = pktStamp();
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
    await replaceCashDoc({ ...doc!, void: true, void_at: now, void_by: email, void_by_name: name, void_reason: reason });
  } catch {
    back(shopCode, "2");
  }
  forgetOutletCash();
  redirect(`/outlets/cash?shop=${shopCode}&saved=1`);
}
