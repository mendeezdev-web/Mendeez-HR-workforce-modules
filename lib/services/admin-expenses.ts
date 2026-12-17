// The admin expense sheet (bug doc tab 78): the head office's expense entries in the columns of the paper sheet
// (S. No., Date, Account Titles & Explanation, Amount, the five expense heads, Total). Every entry waits for Ata Sb
// (APPROVERS) to approve or reject it.
//
// One app_config document per month, ADMIN_EXPENSES_KEY + "YYYY-MM", keyed by entry id; the month is the month of the
// expense date. Writes check that nobody saved in between and retry once. Server-only.
import { ADMIN_EXPENSE_BACK_DAYS, ADMIN_EXPENSE_HEADS, ADMIN_EXPENSES_KEY, APPROVERS } from "@/lib/constants";
import type { AdminExpense, AdminExpenseHead, AdminExpenseMonth } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { canOpen, shopLock } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { addDays, monthStart, pktToday } from "@/lib/services/dates";

/** Ata Sb: approves the sheet. */
export const approvesExpenses = (email: string) => APPROVERS.has(String(email || "").trim().toLowerCase());

/** Who may open the sheet and add entries: the approvers, and head office people with the Admin screen (not shop logins). */
export const usesExpenses = (email: string) => approvesExpenses(email) || (canOpen(email, "admin-desk") && !shopLock(email));

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const isHead = (h: string): h is AdminExpenseHead => ADMIN_EXPENSE_HEADS.some((x) => x.key === h);

const keyOf = (month: string) => ADMIN_EXPENSES_KEY + month;

/** A month's entries in sheet order (date, then when they were entered). Throws when the document cannot be read. */
export async function expensesOf(month: string): Promise<AdminExpense[]> {
  if (!isMonth(month)) return [];
  const row = await readAppConfigRow<AdminExpenseMonth>(keyOf(month));
  return Object.values(row?.value || {}).sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
}

/** The months an entry may still be dated in: this month back to ADMIN_EXPENSE_BACK_DAYS ago. */
function openMonths(): string[] {
  const today = pktToday();
  const first = addDays(today, -ADMIN_EXPENSE_BACK_DAYS).slice(0, 7);
  const out: string[] = [];
  for (let m = today.slice(0, 7); m >= first; m = monthStart(m + "-01", -1).slice(0, 7)) out.push(m);
  return out;
}

/** Waiting entries over every month an entry may be dated in, for the approver's count. Months that cannot be read count as none. */
export async function waitingCount(months: string[] = openMonths()): Promise<{ n: number; amount: number }> {
  const lists = await Promise.all(months.map((m) => expensesOf(m).catch(() => [] as AdminExpense[])));
  const waiting = lists.flat().filter((e) => e.status === "waiting");
  return { n: waiting.length, amount: waiting.reduce((a, e) => a + e.amount, 0) };
}

async function change(month: string, by: string, edit: (doc: AdminExpenseMonth) => void): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<AdminExpenseMonth>(keyOf(month));
    const doc: AdminExpenseMonth = { ...(row?.value || {}) };
    edit(doc);
    if (await writeAppConfigIf(keyOf(month), doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

export async function addExpense(entry: Omit<AdminExpense, "id" | "status">): Promise<void> {
  const id = randomBytes(6).toString("hex");
  await change(entry.date.slice(0, 7), entry.by, (doc) => {
    doc[id] = { ...entry, id, status: "waiting" };
  });
}

/** Approve or reject one waiting entry. Throws "gone" when it is not there or not waiting any more. */
export async function decideExpense(month: string, id: string, status: "approved" | "rejected", by: string, note: string): Promise<void> {
  await change(month, by, (doc) => {
    const e = doc[id];
    if (!e || e.status !== "waiting") throw new Error("gone");
    doc[id] = { ...e, status, decided_by: by, decided_at: new Date().toISOString(), ...(note ? { note } : {}) };
  });
}

/** Approve every waiting entry of a month. Returns how many. */
export async function approveAllWaiting(month: string, by: string): Promise<number> {
  let n = 0;
  await change(month, by, (doc) => {
    n = 0;
    const at = new Date().toISOString();
    for (const [id, e] of Object.entries(doc)) {
      if (e.status !== "waiting") continue;
      doc[id] = { ...e, status: "approved", decided_by: by, decided_at: at };
      n++;
    }
  });
  return n;
}

/** Removes a waiting entry; only the person who entered it may. Throws "gone" or "forbidden". */
export async function removeExpense(month: string, id: string, by: string): Promise<void> {
  await change(month, by, (doc) => {
    const e = doc[id];
    if (!e || e.status !== "waiting") throw new Error("gone");
    if (e.by.toLowerCase() !== by.toLowerCase()) throw new Error("forbidden");
    delete doc[id];
  });
}
