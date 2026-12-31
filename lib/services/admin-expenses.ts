// The admin expense sheet (bug doc tab 78): the head office's expense entries in the columns of the paper sheet
// (S. No., Date, Account Titles & Explanation, Amount, the five expense heads, Total). Every entry waits for Ata Sb
// (APPROVERS) to approve or reject it, however old it is. Only its author, Ata Sb and finance see an entry.
// Finance marks an approved entry as posted to GTech with the voucher number. An entry starts as a draft that only its author sees; the author adds as many
// as they need, for any days, then sends them all at once with one button (sendDrafts).
//
// One app_config document per month, ADMIN_EXPENSES_KEY + "YYYY-MM", keyed by entry id; the month is the month of the
// expense date. Writes check that nobody saved in between and retry once. Server-only.
import { ADMIN_EXPENSE_BACK_DAYS, ADMIN_EXPENSE_HEADS, ADMIN_EXPENSE_MAX_AMOUNT, ADMIN_EXPENSES_KEY, APP_CONFIG_TABLE, APPROVERS } from "@/lib/constants";
import type { AdminExpense, AdminExpenseHead, AdminExpenseMonth } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { canOpen, decidesFinance, shopLock } from "@/lib/access";
import { dbSelect } from "@/lib/api/db";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { saveCashSlip } from "@/lib/records/cash-slips";
import { tellAtaSent, tellFinanceApproved } from "@/lib/services/expense-messages";
import { addDays, monthStart, pktToday } from "@/lib/services/dates";

/** Ata Sb: approves the sheet. */
export const approvesExpenses = (email: string) => APPROVERS.has(String(email || "").trim().toLowerCase());

/** Who may open the sheet and add entries: the approvers, and head office people with the Admin screen (not shop logins). */
export const usesExpenses = (email: string) => approvesExpenses(email) || (canOpen(email, "admin-desk") && !shopLock(email));

/** Sees every entry: Ata Sb and finance. Everybody else sees their own. */
export const seesAllExpenses = (email: string) => approvesExpenses(email) || decidesFinance(email);
const mine = (e: AdminExpense, email: string) => e.by.toLowerCase() === email.trim().toLowerCase();
/** A draft is its author's alone until it is sent. */
export const seesExpense = (e: AdminExpense, email: string) => mine(e, email) || (e.status !== "draft" && seesAllExpenses(email));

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

/**
 * Every waiting entry, oldest date first, whatever its age: every month's sheet is read, not only the months still open for
 * new entries. Throws when the sheets cannot be read, so a queue is never shown as empty by mistake.
 */
export async function waitingEntries(): Promise<AdminExpense[]> {
  const rows = await dbSelect<{ value: AdminExpenseMonth | null }>(APP_CONFIG_TABLE, `select=value&key=like.${encodeURIComponent(ADMIN_EXPENSES_KEY)}*&order=key.asc`);
  return rows.flatMap((r) => Object.values(r.value || {})).filter((e) => e.status === "waiting").sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
}

/** The waiting entries this person may see, counted. Null when the sheets cannot be read. */
export async function waitingCount(email: string): Promise<{ n: number; amount: number } | null> {
  try {
    const waiting = (await waitingEntries()).filter((e) => seesExpense(e, email));
    return { n: waiting.length, amount: waiting.reduce((a, e) => a + e.amount, 0) };
  } catch {
    return null;
  }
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

/** Stores a checked receipt photo with the cash slips. Its id does not open it: only the entry it belongs to does. */
async function saveReceipt(id: string, bytes: Buffer, by: string): Promise<string> {
  try {
    return (await saveCashSlip({ shopCode: "expense", entryId: id, bytes, contentType: "image/jpeg", by })).id;
  } catch (e) {
    console.warn("[admin-expenses] receipt not stored:", e instanceof Error ? e.message : "unknown error");
    throw new Error("receipt-store");
  }
}

/** Adds an entry as a draft: only its author sees it, and Ata Sb gets nothing until sendDrafts. Throws "receipt-store" when the photo cannot be kept. */
export async function addExpense(entry: Omit<AdminExpense, "id" | "status" | "receipt">, photo: Buffer | null = null): Promise<void> {
  const id = randomBytes(6).toString("hex");
  const receipt = photo ? { receipt: await saveReceipt(id, photo, entry.by) } : {};
  await change(entry.date.slice(0, 7), entry.by, (doc) => {
    doc[id] = { ...entry, ...receipt, id, status: "draft" };
  });
}

/** The author may still add a receipt photo to an entry nobody decided yet. A photo is never replaced. */
export const takesReceipt = (e: AdminExpense, email: string) => mine(e, email) && !e.receipt && (e.status === "draft" || e.status === "waiting");

/** Adds the receipt photo to an entry saved without one. Throws "gone", "receipt-has" or "receipt-store". */
export async function addReceipt(month: string, id: string, photo: Buffer, by: string): Promise<void> {
  const check = (e: AdminExpense | undefined) => {
    if (!e || !mine(e, by)) throw new Error("gone");
    if (!takesReceipt(e, by)) throw new Error("receipt-has");
    return e;
  };
  check((await expensesOf(month)).find((e) => e.id === id));
  const receipt = await saveReceipt(id, photo, by);
  await change(month, by, (doc) => {
    doc[id] = { ...check(doc[id]), receipt };
  });
}

/** One person's drafts over every month an entry may be dated in, oldest date first. Throws when a month cannot be read. */
export async function draftsOf(email: string): Promise<AdminExpense[]> {
  const me = email.toLowerCase();
  const lists = await Promise.all(openMonths().map((m) => expensesOf(m)));
  return lists.flat().filter((e) => e.status === "draft" && e.by.toLowerCase() === me).sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
}

/**
 * Sends `email`'s drafts for approval, whatever the dates: all of them, or only the ids in `only` (the ticked ones), and tells
 * Ata. Returns how many. Throws "amount", and sends nothing, when one is over the limit for a line (a draft saved before the limit came down).
 */
export async function sendDrafts(email: string, only?: Set<string>): Promise<number> {
  const me = email.toLowerCase();
  const picked = (id: string) => !only || only.has(id);
  const sent: AdminExpense[] = [];
  if ((await draftsOf(email)).some((e) => picked(e.id) && e.amount > ADMIN_EXPENSE_MAX_AMOUNT)) throw new Error("amount");
  try {
    for (const month of openMonths()) {
      const has = (await expensesOf(month)).some((e) => e.status === "draft" && e.by.toLowerCase() === me && picked(e.id));
      if (!has) continue;
      let now: AdminExpense[] = [];
      await change(month, email, (doc) => {
        now = [];
        const at = new Date().toISOString();
        for (const [id, e] of Object.entries(doc)) {
          if (e.status === "draft" && e.by.toLowerCase() === me && picked(id)) {
            doc[id] = { ...e, status: "waiting", sent_at: at };
            now.push(doc[id]);
          }
        }
      });
      sent.push(...now);
    }
  } finally {
    // also when a later month failed: what did go is waiting for Ata
    if (sent.length) await tellAtaSent(sent, email);
  }
  return sent.length;
}

/** Approve or reject one waiting entry; finance is told of an approval. Throws "gone" when it is not there or not waiting any more. */
export async function decideExpense(month: string, id: string, status: "approved" | "rejected", by: string, note: string): Promise<void> {
  let decided = null as AdminExpense | null;
  await change(month, by, (doc) => {
    const e = doc[id];
    if (!e || e.status !== "waiting") throw new Error("gone");
    doc[id] = { ...e, status, decided_by: by, decided_at: new Date().toISOString(), ...(note ? { note } : {}) };
    decided = doc[id];
  });
  if (status === "approved" && decided) await tellFinanceApproved([decided], by);
}

/** Approve every waiting entry of a month, and tell finance once. Returns how many. */
export async function approveAllWaiting(month: string, by: string): Promise<number> {
  let done: AdminExpense[] = [];
  await change(month, by, (doc) => {
    done = [];
    const at = new Date().toISOString();
    for (const [id, e] of Object.entries(doc)) {
      if (e.status !== "waiting") continue;
      doc[id] = { ...e, status: "approved", decided_by: by, decided_at: at };
      done.push(doc[id]);
    }
  });
  if (done.length) await tellFinanceApproved(done, by);
  return done.length;
}

/** Finance: this approved entry is in GTech under this voucher. A correction keeps the number it replaces. Throws "gone" when it is not approved. */
export async function postExpense(month: string, id: string, voucher: string, by: string): Promise<void> {
  await change(month, by, (doc) => {
    const e = doc[id];
    if (!e || e.status !== "approved") throw new Error("gone");
    doc[id] = { ...e, posted: { voucher, by, at: new Date().toISOString() }, ...(e.posted ? { posted_before: [...(e.posted_before || []), e.posted] } : {}) };
  });
}

/** Removes a draft or a waiting entry; only the person who entered it may. Throws "gone" or "forbidden". */
export async function removeExpense(month: string, id: string, by: string): Promise<void> {
  await change(month, by, (doc) => {
    const e = doc[id];
    if (!e || (e.status !== "waiting" && e.status !== "draft")) throw new Error("gone");
    if (e.by.toLowerCase() !== by.toLowerCase()) throw new Error("forbidden");
    delete doc[id];
  });
}
