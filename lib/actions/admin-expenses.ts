"use server";

// Admin expense sheet actions (bug doc tab 78). Anyone who may use the sheet adds entries; only Ata Sb (APPROVERS)
// approves or rejects them; the person who entered a waiting entry may remove it. Every action re-checks who is signed in.
import { ADMIN_EXPENSE_BACK_DAYS, ADMIN_EXPENSE_MAX_AMOUNT, ADMIN_EXPENSES_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { addDays, isDay, pktToday } from "@/lib/services/dates";
import { addExpense, approveAllWaiting, approvesExpenses, decideExpense, isHead, isMonth, removeExpense, usesExpenses } from "@/lib/services/admin-expenses";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function back(month: string, flag: string): never {
  const m = isMonth(month) ? `month=${month}&` : "";
  redirect(`${ADMIN_EXPENSES_PAGE}?${m}${flag}`);
}

const known = new Set(["gone", "forbidden", "busy"]);
const failFlag = (e: unknown) => {
  const code = e instanceof Error ? e.message : "";
  if (known.has(code)) return `e=${code}`;
  console.warn("[admin-expenses] save failed:", code || "unknown error");
  return "e=save";
};

export async function addExpenseAction(formData: FormData) {
  const email = await requireUser();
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
  let flag = "ok=added";
  try {
    await addExpense({ date, title, amount, head, by: email, by_name: person(email)?.name || email, at: new Date().toISOString() });
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

export async function decideExpenseAction(formData: FormData) {
  const email = await requireUser();
  const month = text(formData.get("month"), 7);
  if (!approvesExpenses(email)) back(month, "e=forbidden");
  const id = text(formData.get("id"), 20);
  const status = formData.get("decision") === "rejected" ? "rejected" : "approved";
  const note = text(formData.get("note"), 200);
  if (status === "rejected" && note.length < 3) back(month, "e=reject-note");
  let flag = `ok=${status}`;
  try {
    await decideExpense(month, id, status, email, note);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

export async function approveAllExpensesAction(formData: FormData) {
  const email = await requireUser();
  const month = text(formData.get("month"), 7);
  if (!approvesExpenses(email) || !isMonth(month)) back(month, "e=forbidden");
  let flag = "ok=approved-all";
  try {
    await approveAllWaiting(month, email);
  } catch (e) {
    flag = failFlag(e);
  }
  back(month, flag);
}

export async function removeExpenseAction(formData: FormData) {
  const email = await requireUser();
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
