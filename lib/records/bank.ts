// Bank statements, the bank book and the opening balances, in Supabase (port of finance-dashboard api/finance/bank.js
// and bankbook.js). Server-only. Every read throws when Supabase cannot be read, so a page shows an error, not zeros.
// The columns ref / balance / note / seq and the table app_bank_book were added later: until they are
// set up, the reads below fail with a message that says so.
import { BANKS } from "@/lib/constants";
import type { BankId, BookEntry, Opening, ParsedRow, StatementLine } from "@/lib/types";
import { createHash } from "node:crypto";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { readAppConfig } from "@/lib/live/app-config";
import { bankOf, categorise, duplicateOf, money } from "@/lib/finance/bank-recon";

type AccountRow = { id: string; bank: string; last4: string };
type LineRow = {
  account_id: string; id: string; date: string; description: string; debit: number; credit: number; category: string;
  ref: string; balance: number | null; note: string; seq: number;
};

const PAGE = 1000;
// PostgREST caps each response, so keep asking for the next page until one comes back empty.
// The query must carry an order so the pages line up.
async function allRows<T>(table: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = await dbSelect<T>(table, `${query}&limit=${PAGE}&offset=${out.length}`);
    if (!rows.length) return out;
    out.push(...rows);
  }
}

/** A read that fails because migration 0018 is not applied says so, instead of a bare PostgREST error. */
export class MigrationMissing extends Error {}
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (/42703|42P01|PGRST20[0-9]|does not exist|Could not find/i.test(m)) {
      throw new MigrationMissing("The bank tables are not set up in the database yet.");
    }
    throw e;
  }
}

/** Per account: lines, money in and out, lines with no category. (Read by the CEO page too.) */
export async function listAccounts() {
  const accounts = await dbSelect<AccountRow>("app_bank_accounts", "select=id,bank,last4&order=created_at.asc,id.asc");
  const lines = await allRows<Pick<LineRow, "account_id" | "category" | "debit" | "credit">>(
    "app_bank_lines",
    "select=account_id,category,debit,credit&order=account_id.asc,id.asc",
  );
  return accounts.map((a) => {
    const mine = lines.filter((l) => l.account_id === a.id);
    return {
      id: a.id,
      bank: a.bank,
      last4: a.last4,
      lines: mine.length,
      unclassified: mine.filter((l) => l.category === "Unclassified").length,
      credit: mine.reduce((s, l) => s + Number(l.credit), 0),
      debit: mine.reduce((s, l) => s + Number(l.debit), 0),
    };
  });
}

function lineOf(r: LineRow): StatementLine {
  return {
    id: r.id, seq: Number(r.seq) || 0, account: r.account_id as BankId, date: String(r.date).slice(0, 10), description: r.description, ref: r.ref || "",
    debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, balance: r.balance == null ? null : Number(r.balance), category: r.category || "Unclassified", note: r.note || "",
  };
}

/** Statement lines of the two banks, oldest first; `to` inclusive. Lines of other accounts are not part of the recon. */
export async function statementLines(from?: string, to?: string): Promise<StatementLine[]> {
  return guarded(async () => {
    const f = [`account_id=in.(${BANKS.map((b) => b.id).join(",")})`];
    if (from) f.push(`date=gte.${from}`);
    if (to) f.push(`date=lte.${to}`);
    const rows = await allRows<LineRow>("app_bank_lines", `select=account_id,id,date,description,debit,credit,category,ref,balance,note,seq&${f.join("&")}&order=date.asc,seq.asc,id.asc`);
    return rows.map(lineOf);
  });
}

// a description with every digit run replaced by '#': the shape of the line, not its serial numbers
const norm = (v: string) => v.toLowerCase().replace(/\d+/g, "#").replace(/[^a-z#&/.-]+/g, " ").replace(/\s+/g, " ").trim();
export const fingerprint = (t: Pick<ParsedRow, "date" | "credit" | "debit" | "description" | "balance">) =>
  createHash("sha1").update([t.date, money(t.credit), money(t.debit), norm(t.description), t.balance == null ? "" : money(t.balance)].join("|")).digest("hex").slice(0, 16);

/** Adds the statement rows not already kept (fingerprint), in file order. Returns what was added and skipped. */
export async function importStatementRows(account: BankId, rows: (ParsedRow & { note?: string })[], file: string, by: string) {
  if (!bankOf(account)) throw new Error("Pick HBL or HMB");
  return guarded(async () => {
    const existing = await allRows<{ id: string; seq: number }>("app_bank_lines", `select=id,seq&account_id=${eq(account)}&order=id.asc`);
    const seen = new Set(existing.map((l) => l.id));
    let seq = existing.reduce((m, l) => Math.max(m, Number(l.seq) || 0), 0);
    const fresh: object[] = [];
    let dup = 0;
    const now = new Date().toISOString();
    for (const r of rows.slice(0, 5000)) {
      const id = fingerprint(r);
      if (seen.has(id)) { dup++; continue; }
      seen.add(id);
      seq++;
      fresh.push({
        account_id: account, id, date: r.date, description: r.description, debit: money(r.debit), credit: money(r.credit),
        category: r.comment || categorise(r.description, r.credit), ref: r.ref, balance: r.balance, note: (r.note || "").slice(0, 200), seq, file: file.slice(0, 80), imported_by: by, imported_at: now,
      });
    }
    // Not transactional: a failed chunk leaves the earlier chunks saved. Re-importing the same statement skips them.
    for (let i = 0; i < fresh.length; i += 500) await dbInsert("app_bank_lines", fresh.slice(i, i + 500));
    return { added: fresh.length, duplicates: dup };
  });
}

/** How many of these rows are not kept yet (same fingerprint as the import uses), without saving anything. */
export async function previewStatementRows(account: BankId, rows: ParsedRow[]) {
  return guarded(async () => {
    const existing = await allRows<{ id: string }>("app_bank_lines", `select=id&account_id=${eq(account)}&order=id.asc`);
    const seen = new Set(existing.map((l) => l.id));
    let fresh = 0;
    for (const r of rows) { const id = fingerprint(r); if (!seen.has(id)) { fresh++; seen.add(id); } }
    return { fresh, duplicates: rows.length - fresh, kept: existing.length };
  });
}

/** Finance's note and/or category on one statement line (the cash flow report classifies a payment by its note). */
export async function setLineNote(account: BankId, id: string, note: string, category: string) {
  const values: Record<string, string> = { note: note.replace(/\s+/g, " ").trim().slice(0, 200) };
  if (category.trim()) values.category = category.trim().slice(0, 60);
  const rows = await guarded(() => dbUpdate("app_bank_lines", `account_id=${eq(account)}&id=${eq(id)}`, values));
  if (!rows.length) throw new Error("Line not found");
}

/** Every debit line on or after `since` (YYYY-MM-DD), across all accounts, with the account named as "Bank 1234". */
export async function bankDebitsSince(since: string): Promise<{ id: string; date: string; description: string; debit: number; account: string }[]> {
  const accounts = await dbSelect<AccountRow>("app_bank_accounts", "select=id,bank,last4");
  const name = new Map(accounts.map((a) => [a.id, `${a.bank} ${a.last4}`.trim()]));
  const rows = await allRows<LineRow>(
    "app_bank_lines",
    `select=account_id,id,date,description,debit&debit=gt.0&date=gte.${encodeURIComponent(since)}&order=date.asc,id.asc`,
  );
  return rows.map((r) => ({ id: `${r.account_id}:${r.id}`, date: String(r.date).slice(0, 10), description: r.description, debit: Number(r.debit), account: name.get(r.account_id) ?? "" }));
}

// ---------------------------------------------------------------- opening balances and the bank book

export async function readOpening(): Promise<Partial<Record<BankId, Opening>>> {
  return (await readAppConfig<Partial<Record<BankId, Opening>>>("bank_opening", { fresh: true })) || {};
}

type BookRow = { id: string; doc: BookEntry };
export async function listBook(): Promise<BookEntry[]> {
  return guarded(async () => {
    const rows = await allRows<BookRow>("app_bank_book", "select=id,doc&order=id.asc");
    return rows.map((r) => ({ ...r.doc, id: r.id }));
  });
}

export class DuplicateEntry extends Error {
  constructor(public of: string) { super(`This looks like ${of} again (same bank, day, amount, department and reference).`); }
}

/** Saves a checked entry as the next BB-nnnnn. `replaces` must name a void entry not already re-entered. */
export async function addBookEntry(e: Omit<BookEntry, "id" | "seq" | "by" | "by_name" | "at" | "void">, by: string, byName: string, replaces: string, confirmDuplicate: boolean) {
  return guarded(async () => {
    const all = await listBook();
    if (!confirmDuplicate) { const d = duplicateOf(e, all); if (d) throw new DuplicateEntry(d.id); }
    const old = replaces ? all.find((x) => x.id === replaces) : null;
    if (replaces) {
      if (!old) throw new Error(`${replaces} not found`);
      if (!old.void) throw new Error(`Void ${replaces} first, then enter the corrected one`);
      if (old.replaced_by) throw new Error(`${replaces} was already re-entered as ${old.replaced_by}`);
    }
    let next = all.reduce((m, x) => Math.max(m, Number(x.id.replace(/\D/g, "")) || 0), 0) + 1;
    for (let attempt = 0; attempt < 3; attempt++, next++) {
      const id = "BB-" + String(next).padStart(5, "0");
      const doc: BookEntry = { ...e, id, seq: next, by, by_name: byName, at: new Date().toISOString(), void: false, ...(replaces ? { replaces } : {}) };
      try {
        await dbInsert("app_bank_book", [{ id, account: e.account, entry_date: e.date, doc }]);
      } catch (err) {
        if (/409|23505|duplicate key/i.test(err instanceof Error ? err.message : "")) continue; // another save took this number
        throw err;
      }
      if (old) await dbUpdate("app_bank_book", `id=${eq(old.id)}`, { doc: { ...old, replaced_by: id } });
      return doc;
    }
    throw new Error("Could not allocate an entry number. Try again.");
  });
}

export async function voidBookEntry(id: string, reason: string, by: string, byName: string) {
  const why = reason.replace(/\s+/g, " ").trim().slice(0, 300);
  if (why.length < 8) throw new Error("Say what was wrong (at least 8 characters)");
  return guarded(async () => {
    const rows = await dbSelect<BookRow>("app_bank_book", `select=id,doc&id=${eq(id)}`);
    const e = rows[0]?.doc;
    if (!e) throw new Error("Entry not found");
    if (e.void) throw new Error(`${id} is already void`);
    await dbUpdate("app_bank_book", `id=${eq(id)}`, { doc: { ...e, id, void: true, void_at: new Date().toISOString(), void_by: by, void_by_name: byName, void_reason: why } });
  });
}

/** Brings bank book entries across from the old dashboard with their own numbers (planBook decides which). */
export async function importBookEntries(add: BookEntry[], update: BookEntry[]) {
  return guarded(async () => {
    const rows = add.map((e) => ({ id: e.id, account: e.account, entry_date: e.date, doc: e }));
    for (let i = 0; i < rows.length; i += 500) await dbInsert("app_bank_book", rows.slice(i, i + 500));
    for (const e of update) await dbUpdate("app_bank_book", `id=${eq(e.id)}`, { doc: e });
    return { added: rows.length, updated: update.length };
  });
}
