"use server";

import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { forgetOutletCash } from "@/lib/live/outlet-cash";
import { getCashDoc, insertCashDoc, nextCashId, replaceCashDoc, type CashDoc } from "@/lib/records/shop-cash";
import { CASH_TYPES, EXPENSE_CATEGORIES, MAX_CASH_AMOUNT } from "@/lib/shop-cash-rules";
import { SHOPS } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Timestamp in Pakistan time, in the format the cash book already uses: "2026-12-03 14:05:00". */
function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

function whole(value: string, min: number, max: number) {
  if (value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Records one cash-book entry for a shop. The fields used depend on the type chosen; the others are ignored. */
export async function addCashEntry(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const code = locked || text(formData.get("store"), 20);
  const shop = SHOPS.find((s) => s.code === code);
  if (shop && !(await canSeeShop(email, shop.code))) redirect("/outlets/cash");
  const type = text(formData.get("type"), 30);
  const date = text(formData.get("date"), 10);
  const back = (flag: string): never => redirect(`/outlets/cash?shop=${encodeURIComponent(code)}&e=${flag}`);

  if (!shop) back("1");
  if (!CASH_TYPES.some((t) => t.id === type)) back("1");
  if (!isDay(date) || date > pktToday()) back("date");

  const details: Record<string, unknown> = {};
  let amount = 0;
  if (type === "count") {
    const drawer = whole(text(formData.get("drawer"), 12), 0, MAX_CASH_AMOUNT);
    const petty = whole(text(formData.get("petty"), 12), 0, MAX_CASH_AMOUNT);
    if (drawer === null || petty === null) back("1");
    details.drawer = drawer;
    details.petty = petty;
  } else {
    const value = whole(text(formData.get("amount"), 12), 1, MAX_CASH_AMOUNT);
    if (value === null) return back("amount");
    amount = value;
  }
  if (type === "deposit") {
    const ref = text(formData.get("bank_ref"), 30);
    if (!ref) back("ref");
    details.bank_ref = ref;
    details.bank = text(formData.get("bank"), 40);
  } else if (type === "petty_topup") {
    const source = text(formData.get("source"), 40);
    if (!source) back("source");
    details.source = source;
  } else if (type === "expense") {
    const category = EXPENSE_CATEGORIES.find((c) => c.code === text(formData.get("category"), 4));
    const what = text(formData.get("what"), 80);
    if (!category || !what) back("1");
    details.category = category!.code;
    details.category_name = category!.name;
    details.what = what;
    details.invoice = text(formData.get("invoice"), 40);
    details.bill = text(formData.get("bill"), 40);
  } else if (type === "card_settlement") {
    const batch = text(formData.get("batch"), 20);
    const terminal = text(formData.get("terminal"), 10);
    if (!batch || !terminal) back("1");
    details.batch = batch;
    details.terminal = terminal;
    details.till_at_record = whole(text(formData.get("till"), 12), 0, MAX_CASH_AMOUNT) ?? 0;
    details.till_partial = false;
    details.variance_ack = false;
  }

  const name = person(email)?.name || email.split("@")[0];
  let id: string;
  try {
    id = await nextCashId(code);
    const doc: CashDoc = {
      id,
      type,
      at: pktStamp(),
      by: email,
      by_name: name,
      store: code,
      date,
      amount,
      details,
      note: text(formData.get("note"), 200),
    };
    await insertCashDoc(doc);
  } catch {
    back("2");
  }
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
