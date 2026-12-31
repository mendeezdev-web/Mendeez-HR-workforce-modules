"use server";

// Admin expense sheet actions (bug doc tabs 79 and 83). Anyone who may use the sheet adds entries (drafts), then sends them all together; only Ata Sb (APPROVERS)
// approves or rejects them; the person who entered a waiting entry may remove it, and add the receipt photo it lacks; finance marks an approved one as posted to GTech. Every action re-checks who is signed in.
import { ADMIN_EXPENSE_BACK_DAYS, ADMIN_EXPENSE_MAX_AMOUNT, ADMIN_EXPENSES_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { decidesFinance, person, requireFinanceWrite } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { addDays, isDay, pktToday } from "@/lib/services/dates";
import { checkSlip } from "@/lib/records/cash-slips";
import { addExpense, addReceipt, approveAllWaiting, approvesExpenses, decideExpense, isHead, isMonth, postExpense, removeExpense, sendDrafts, usesExpenses } from "@/lib/services/admin-expenses";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Where a decision goes back to: the CEO page when it was made there, else the expense sheet. */
const pageOf = (formData: FormData) => (formData.get("return") === "ceo" ? "/ceo" : ADMIN_EXPENSES_PAGE);

function back(month: string, flag: string, page = ADMIN_EXPENSES_PAGE): never {
  const m = isMonth(month) && page === ADMIN_EXPENSES_PAGE ? `month=${month}&` : "";
  redirect(`${page}?${m}${flag}`);
}

const known = new Set(["gone", "forbidden", "busy", "amount", "receipt-has", "receipt-store"]);
const failFlag = (e: unknown) => {
  const code = e instanceof Error ? e.message : "";
  if (known.has(code)) return `e=${code}`;
  console.warn("[admin-expenses] save failed:", code || "unknown error");
  return "e=save";
};

/** The receipt photo in the form: null when none was chosen, "bad" when it is not a small JPEG (the form makes it one). */
async function photoIn(formData: FormData): Promise<Buffer | null | "bad"> {
  const file = formData.get("receipt");
  if (!file || typeof file !== "object" || !file.size) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  return checkSlip(file.type.toLowerCase(), bytes) ? "bad" : bytes;
}

export async function addExpenseAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  if (!usesExpenses(email)) back("", "e=forbidden");
  const date = text(formData.get("date"), 10);
  const title = text(formData.get("title"), 300);
  const amountText = text(formData.get("amount"), 14).replace(/[,\s]/g, "");
  const amount = /^\d+$/.test(amountText) ? Number(amountText) : NaN;
  const head = text(formData.get("head"), 20);
  const today = pktToday();
  const month = isDay(date) ? date.slice(0, 7) : "";
  if (!isDay(date) || date > today || date < addDays(today, -ADMIN_EXPENSE_BACK_DAYS)) back(month, "e=date");
  if (title.length < 3) back(month, "e=title");
  if (!(amount > 0) || amount > ADMIN_EXPENSE_MAX_AMOUNT) back(month, "e=amount");
  if (!isHead(head)) back(month, "e=head");
  // optional, as in the old app; a photo that cannot be used is refused, so nobody believes it was kept
  const photo = await photoIn(formData);
  if (photo === "bad") return back(month, `e=receipt-bad&date=${date}`);
  let flag = "ok=added";
  try {
    await addExpense({ date, title, amount, head, by: email, by_name: person(email)?.name || email, at: new Date().toISOString() }, photo);
  } catch (e) {
    flag = failFlag(e);
  }
  // the form comes back on the day just used, so several entries for one day need no re-picking
  back(month, `${flag}&date=${date}`);
}

/** Adds the receipt photo to one of this person's own entries that has none and is not decided yet. */
export async function addReceiptAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  const month = text(formData.get("month"), 7);
  if (!usesExpenses(email) || !isMonth(month)) back("", "e=forbidden");
  const photo = await photoIn(formData);
  if (!photo || photo === "bad") return back(month, photo ? "e=receipt-bad" : "e=receipt-none");
  let flag = "ok=receipt";
  try {
    await addReceipt(month, text(formData.get("id"), 20), photo, email);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

/** Sends all of this person's drafts to Ata Sb in one go. */
export async function sendDraftsAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  if (!usesExpenses(email)) back("", "e=forbidden");
  const month = text(formData.get("month"), 7);
  // the list ticks which saved entries go (bug doc tab 87); a form without ticks sends them all
  const ticked = formData.get("pick") === "1";
  const ids = new Set(formData.getAll("ids").map((v) => text(v, 20)).filter(Boolean));
  if (ticked && ids.size === 0) back(month, "e=nonepicked");
  let flag = "ok=sent";
  try {
    if ((await sendDrafts(email, ticked ? ids : undefined)) === 0) flag = "e=none";
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

export async function decideExpenseAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  const month = text(formData.get("month"), 7);
  const page = pageOf(formData);
  if (!approvesExpenses(email)) back(month, "e=forbidden", page);
  const id = text(formData.get("id"), 20);
  // only the two words the buttons send: anything else used to count as an approval
  const status = formData.get("decision");
  if (status !== "approved" && status !== "rejected") return back(month, "e=decision", page);
  const note = text(formData.get("note"), 200);
  if (status === "rejected" && note.length < 3) back(month, "e=reject-note", page);
  let flag = `ok=${status}`;
  try {
    await decideExpense(month, id, status, email, note);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag, page);
}

export async function approveAllExpensesAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  const month = text(formData.get("month"), 7);
  const page = pageOf(formData);
  if (!approvesExpenses(email) || !isMonth(month)) back(month, "e=forbidden", page);
  let flag = "ok=approved-all";
  try {
    await approveAllWaiting(month, email);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag, page);
}

/** Finance marks an approved entry as posted to GTech, with the voucher number it has there. */
export async function postExpenseAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const month = text(formData.get("month"), 7);
  if (!decidesFinance(email) || !isMonth(month)) back(month, "e=finance-only");
  const voucher = text(formData.get("voucher"), 60).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 /-]{2,39}$/.test(voucher)) back(month, "e=voucher");
  let flag = "ok=posted";
  try {
    await postExpense(month, text(formData.get("id"), 20), voucher, email);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

export async function removeExpenseAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  const month = text(formData.get("month"), 7);
  if (!usesExpenses(email)) back(month, "e=forbidden");
  let flag = "ok=removed";
  try {
    await removeExpense(month, text(formData.get("id"), 20), email);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}
