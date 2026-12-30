"use server";

import { BANK_BACK } from "@/lib/constants";
import type { BankId } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireWrite, person } from "@/lib/access";
import { addBookEntry, DuplicateEntry, editBookEntry, importBookEntries, importStatementRows, readOpening, setLineNote, voidBookEntry } from "@/lib/records/bank";
import { oldBankPlan } from "@/lib/live/bank-old-import";
import { glAccountList } from "@/lib/live/bank-recon";
import { bankOf, bookChangeText, checkEntry, parseStatement } from "@/lib/finance/bank-recon";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";

const go = (params: Record<string, string>): never => redirect(`${BANK_BACK}?${new URLSearchParams(params).toString()}`);
const msg = (e: unknown) => (userMessage(e, "failed")).slice(0, 300);
const keep = (formData: FormData) => {
  const out: Record<string, string> = {};
  for (const k of ["view", "account", "from", "to"]) { const v = String(formData.get(k) || ""); if (v) out[k] = v; }
  return out;
};

/** Pasted statement (header row first) into one bank's lines. Lines already kept are skipped. */
export async function importStatementAction(formData: FormData) {
  const email = await requireWrite("finance");
  const back = keep(formData);
  const account = String(formData.get("bank") || "") as BankId;
  if (!bankOf(account)) go({ ...back, error: "Pick HBL or HMB." });
  const parsed = parseStatement(String(formData.get("csv") || ""));
  if (!parsed.rows.length) go({ ...back, error: "No usable lines: the statement needs its header row, then lines with a date and a debit or credit." });
  let r = { added: 0, duplicates: 0 };
  try {
    r = await importStatementRows(account, parsed.rows, String(formData.get("file") || "pasted"), email);
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: `${r.added} new lines, ${r.duplicates} already kept${parsed.skipped ? `, ${parsed.skipped} rows without a date or amount left out` : ""}.` });
}

/**
 * Brings the old dashboard's bank data across after finance has seen the preview: every statement file (lines already
 * kept are skipped by fingerprint) and the bank book entries not here yet (same BB numbers; numbers both apps used for
 * different entries are left alone and listed on the preview).
 */
export async function importOldBankAction(formData: FormData) {
  const email = await requireWrite("finance");
  const back = { view: "import" };
  const parts: string[] = [];
  try {
    const plan = await oldBankPlan();
    if (formData.get("statements") === "yes") {
      for (const st of plan.statements) {
        if (!st.account || !st.rows.length) continue;
        const r = await importStatementRows(st.account, st.rows, `old dashboard ${st.file}`, email);
        parts.push(`${st.account.toUpperCase()}: ${r.added} statement lines added, ${r.duplicates} already kept`);
      }
    }
    if (formData.get("book") === "yes" && plan.book) {
      const r = await importBookEntries(plan.book.add, plan.book.update);
      parts.push(`bank book: ${r.added} entries added, ${r.updated} voids carried over${plan.book.conflicts.length ? `, ${plan.book.conflicts.length} numbers left alone (different entries in the two apps)` : ""}`);
    }
  } catch (e) {
    go({ ...back, error: `Import stopped: ${msg(e)}. What was saved before the error stays; running it again skips it.` });
  }
  go({ ...back, done: parts.length ? `From the old dashboard: ${parts.join("; ")}.` : "Nothing to bring across." });
}

/** The bank book form checked: the entry it describes, or what is wrong with it. */
async function readEntry(formData: FormData) {
  const body = Object.fromEntries(["account", "date", "mode", "type", "dept", "gl_code", "amount", "ref", "note"].map((k) => [k, String(formData.get(k) || "")]));
  let gl: { code: string; name: string }[] = [];
  try { gl = await glAccountList(); } catch { gl = []; }
  return checkEntry(body, await readOpening(), gl, pktToday());
}

export async function addEntryAction(formData: FormData) {
  const email = await requireWrite("finance");
  const back = keep(formData);
  const chk = await readEntry(formData);
  if ("error" in chk) go({ ...back, error: chk.error });
  const entry = (chk as Exclude<typeof chk, { error: string }>).entry;
  let id = "";
  try {
    const saved = await addBookEntry(entry, email, person(email)?.name || email, String(formData.get("replaces") || ""), formData.get("confirm_duplicate") === "yes");
    id = saved.id;
  } catch (e) {
    if (e instanceof DuplicateEntry) go({ ...back, error: `${e.message} Tick "save anyway" only if it really is a second transaction.` });
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: `Saved ${id}.` });
}

/** Corrects an entry in place; the page keeps the list it was opened from (month, bank, page). */
export async function editEntryAction(formData: FormData) {
  const email = await requireWrite("finance");
  const back: Record<string, string> = { view: "book" };
  for (const [k, from] of [["account", "list_account"], ["month", "list_month"], ["page", "list_page"]]) { const v = String(formData.get(from) || ""); if (v) back[k] = v; }
  const id = String(formData.get("id") || "");
  const retry = { ...back, edit: id };
  const chk = await readEntry(formData);
  if ("error" in chk) go({ ...retry, error: `${id} was not changed. ${chk.error}` });
  const entry = (chk as Exclude<typeof chk, { error: string }>).entry;
  let what = "";
  try {
    const changes = await editBookEntry(id, String(formData.get("seen") || ""), entry, email, person(email)?.name || email, formData.get("confirm_duplicate") === "yes");
    what = changes.map(bookChangeText).join("; ");
  } catch (e) {
    if (e instanceof DuplicateEntry) go({ ...retry, error: `${id} was not changed. ${e.message} Tick "save anyway" only if it really is a second transaction.` });
    go({ ...retry, error: msg(e) });
  }
  go({ ...back, done: `${id} changed: ${what}.` });
}

export async function voidEntryAction(formData: FormData) {
  const email = await requireWrite("finance");
  const back = keep(formData);
  const id = String(formData.get("id") || "");
  try {
    await voidBookEntry(id, String(formData.get("reason") || ""), email, person(email)?.name || email);
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: `${id} voided. Enter the correct one with "re-enter".` });
}

export async function lineNoteAction(formData: FormData) {
  await requireWrite("finance");
  const back = keep(formData);
  try {
    await setLineNote(String(formData.get("bank") || "") as BankId, String(formData.get("id") || ""), String(formData.get("note") || ""), String(formData.get("category") || ""));
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: "Note saved." });
}
