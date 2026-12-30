"use server";

import { BANK_BACK, BANKS } from "@/lib/constants";
import type { BankId, BankOpenings } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireFinanceWrite } from "@/lib/access";
import { addBookEntry, DuplicateEntry, editBookEntry, importBookEntries, importStatementRows, readOpening, saveOpenings, setLineNote, voidBookEntry } from "@/lib/records/bank";
import { oldBankPlan } from "@/lib/live/bank-old-import";
import { glAccountList } from "@/lib/live/bank-recon";
import { checkOpening } from "@/lib/finance/bank-opening";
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
  const email = await requireFinanceWrite();
  const back = keep(formData);
  const account = String(formData.get("bank") || "") as BankId;
  if (!bankOf(account)) go({ ...back, error: "Pick the bank." });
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
  const email = await requireFinanceWrite();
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
    const add = Object.keys(plan.openings.add) as BankId[];
    if (formData.get("opening") === "yes" && add.length) {
      // what is stored now wins over the preview: an opening typed since then is kept
      const r = await saveOpenings((now) => ({ ...plan.openings.add, ...now }), email);
      if (r === "changed") throw new Error("someone else saved the opening balances at the same moment");
      parts.push(`opening balances: ${add.map((b) => bankOf(b)?.short).join(", ")}`);
    }
  } catch (e) {
    go({ ...back, error: `Import stopped: ${msg(e)}. What was saved before the error stays; running it again skips it.` });
  }
  go({ ...back, done: parts.length ? `From the old dashboard: ${parts.join("; ")}.` : "Nothing to bring across." });
}

/** Opening balances typed by finance: each bank whose date and balance are filled in. A bank left blank stays as it is. */
export async function saveOpeningsAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const back = { view: "book" };
  const typed: BankOpenings = {};
  for (const b of BANKS) {
    const date = String(formData.get(`date_${b.id}`) || "").trim();
    const amount = String(formData.get(`amount_${b.id}`) || "").trim();
    if (!date && !amount) continue;
    const res = checkOpening(b.id, date, amount, String(formData.get(`source_${b.id}`) || ""), pktToday());
    if (!res.ok) return go({ ...back, error: `${res.error} Nothing was saved.` });
    typed[b.id] = res.opening;
  }
  let r = "same";
  try {
    r = await saveOpenings((now) => ({ ...now, ...typed }), email);
  } catch (e) {
    return go({ ...back, error: msg(e) });
  }
  if (r === "changed") return go({ ...back, error: "Someone else saved the opening balances at the same time. Look at them and save again." });
  return go({ ...back, done: r === "same" ? "Nothing changed in the opening balances." : "Opening balances saved." });
}

/** The bank book form checked: the entry it describes, or what is wrong with it. */
async function readEntry(formData: FormData) {
  const body = Object.fromEntries(["account", "date", "mode", "type", "dept", "gl_code", "amount", "ref", "note"].map((k) => [k, String(formData.get(k) || "")]));
  let gl: { code: string; name: string }[] = [];
  try { gl = await glAccountList(); } catch { gl = []; }
  return checkEntry(body, await readOpening(), gl, pktToday());
}

export async function addEntryAction(formData: FormData) {
  const email = await requireFinanceWrite();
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
  const email = await requireFinanceWrite();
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
  const email = await requireFinanceWrite();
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
  await requireFinanceWrite();
  const back = keep(formData);
  try {
    await setLineNote(String(formData.get("bank") || "") as BankId, String(formData.get("id") || ""), String(formData.get("note") || ""), String(formData.get("category") || ""));
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: "Note saved." });
}
