"use server";

import { redirect } from "next/navigation";
import { requireModule, person } from "@/lib/access";
import { addBookEntry, DuplicateEntry, importStatementRows, readOpening, setLineNote, voidBookEntry } from "@/lib/records/bank";
import { glAccountList } from "@/lib/live/bank-recon";
import { bankOf, checkEntry, parseStatement, type BankId } from "@/lib/finance/bank-recon";
import { pktToday } from "@/lib/services/dates";

const BACK = "/finance/bank";
const go = (params: Record<string, string>): never => redirect(`${BACK}?${new URLSearchParams(params).toString()}`);
const msg = (e: unknown) => (e instanceof Error ? e.message : "failed").slice(0, 300);
const keep = (formData: FormData) => {
  const out: Record<string, string> = {};
  for (const k of ["view", "account", "from", "to"]) { const v = String(formData.get(k) || ""); if (v) out[k] = v; }
  return out;
};

/** Pasted statement (header row first) into one bank's lines. Lines already kept are skipped. */
export async function importStatementAction(formData: FormData) {
  const email = await requireModule("finance");
  const back = keep(formData);
  const account = String(formData.get("bank") || "") as BankId;
  if (!bankOf(account)) go({ ...back, error: "Pick HBL or HMB." });
  const parsed = parseStatement(String(formData.get("csv") || ""));
  if (!parsed.rows.length) go({ ...back, error: "No usable lines: paste the header row first, then lines with a date and a debit or credit." });
  let r = { added: 0, duplicates: 0 };
  try {
    r = await importStatementRows(account, parsed.rows, String(formData.get("file") || "pasted"), email);
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: `${r.added} new lines, ${r.duplicates} already kept${parsed.skipped ? `, ${parsed.skipped} rows without a date or amount left out` : ""}.` });
}

export async function addEntryAction(formData: FormData) {
  const email = await requireModule("finance");
  const back = keep(formData);
  const body = Object.fromEntries(["account", "date", "mode", "type", "dept", "gl_code", "amount", "ref", "note"].map((k) => [k, String(formData.get(k) || "")]));
  let gl: { code: string; name: string }[] = [];
  try { gl = await glAccountList(); } catch { gl = []; }
  const chk = checkEntry(body, await readOpening(), gl, pktToday());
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

export async function voidEntryAction(formData: FormData) {
  const email = await requireModule("finance");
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
  await requireModule("finance");
  const back = keep(formData);
  try {
    await setLineNote(String(formData.get("bank") || "") as BankId, String(formData.get("id") || ""), String(formData.get("note") || ""), String(formData.get("category") || ""));
  } catch (e) {
    go({ ...back, error: msg(e) });
  }
  go({ ...back, done: "Note saved." });
}
