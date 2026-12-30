// Bank statements, the bank book and the opening balances, in Supabase (port of finance-dashboard api/finance/bank.js
// and bankbook.js). Server-only. Every read throws when Supabase cannot be read, so a page shows an error, not zeros.
// The columns ref / balance / note / seq and the table app_bank_book were added later: until they are
// set up, the reads below fail with a message that says so.
import { BANK_IMPORT_MAX, BANK_OPENING_KEY, BANKS, SUPABASE_PAGE } from "@/lib/constants";
import type { AccountRow, BankId, BankOpenings, BookEntry, BookField, BookRow, LineRow, ParsedRow, StatementLine } from "@/lib/types";
import { createHash } from "node:crypto";
import { dbInsert, dbInsertIgnore, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { bankOf, bookChanges, categorise, duplicateOf, money } from "@/lib/finance/bank-recon";

// PostgREST caps each response, so keep asking for the next page until one comes back empty.
// The query must carry an order so the pages line up.
async function allRows<T>(table: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = await dbSelect<T>(table, `${query}&limit=${SUPABASE_PAGE}&offset=${out.length}`);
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

/**
 * One id per statement row. A line is identified by its shape (date, amounts, description without serial numbers, balance),
 * so two genuinely separate payments of the same amount to the same payee on one day, on a statement with no balance
 * column, would be the same id and the second would be thrown away as a repeat. Identical rows within one file are
 * therefore numbered: the first keeps its plain id (so lines kept before stay matched), the second gets "-2", and so on.
 * Reading the same file again gives the same ids, so it still adds nothing.
 */
export function fingerprints(rows: Pick<ParsedRow, "date" | "credit" | "debit" | "description" | "balance">[]): string[] {
  const count = new Map<string, number>();
  return rows.map((r) => {
    const id = fingerprint(r);
    const n = (count.get(id) || 0) + 1;
    count.set(id, n);
    return n === 1 ? id : `${id}-${n}`;
  });
}

/** Adds the statement rows not already kept (fingerprint), in file order. Returns what was added and skipped. */
export async function importStatementRows(account: BankId, rows: (ParsedRow & { note?: string })[], file: string, by: string) {
  if (!bankOf(account)) throw new Error("Pick the bank");
  // saying so is better than quietly leaving the last lines out
  if (rows.length > BANK_IMPORT_MAX) throw new Error(`The file has ${rows.length.toLocaleString("en-PK")} lines and one import takes ${BANK_IMPORT_MAX.toLocaleString("en-PK")}. Split it by month. Nothing was saved`);
  return guarded(async () => {
    const existing = await allRows<{ id: string; seq: number }>("app_bank_lines", `select=id,seq&account_id=${eq(account)}&order=id.asc`);
    const seen = new Set(existing.map((l) => l.id));
    let seq = existing.reduce((m, l) => Math.max(m, Number(l.seq) || 0), 0);
    const fresh: object[] = [];
    let dup = 0;
    const now = new Date().toISOString();
    const ids = fingerprints(rows);
    for (const [i, r] of rows.entries()) {
      const id = ids[i];
      if (seen.has(id)) { dup++; continue; }
      seen.add(id);
      seq++;
      fresh.push({
        account_id: account, id, date: r.date, description: r.description, debit: money(r.debit), credit: money(r.credit),
        category: r.comment || categorise(r.description, r.credit), ref: r.ref, balance: r.balance, note: (r.note || "").slice(0, 200), seq, file: file.slice(0, 80), imported_by: by, imported_at: now,
      });
    }
    // The database skips a line that is already there, so two people importing the same statement at the same moment
    // add each line once. A failed chunk still leaves the earlier chunks saved; importing the file again skips them.
    let added = 0;
    for (let i = 0; i < fresh.length; i += 500) added += (await dbInsertIgnore("app_bank_lines", fresh.slice(i, i + 500), "account_id,id")).length;
    return { added, duplicates: dup + (fresh.length - added) };
  });
}

/** How many of these rows are not kept yet (same fingerprint as the import uses), without saving anything. */
export async function previewStatementRows(account: BankId, rows: ParsedRow[]) {
  return guarded(async () => {
    const existing = await allRows<{ id: string }>("app_bank_lines", `select=id&account_id=${eq(account)}&order=id.asc`);
    const seen = new Set(existing.map((l) => l.id));
    let fresh = 0;
    for (const id of fingerprints(rows)) { if (!seen.has(id)) { fresh++; seen.add(id); } }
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

export async function readOpening(): Promise<BankOpenings> {
  return (await readAppConfig<BankOpenings>(BANK_OPENING_KEY, { fresh: true })) || {};
}

/** Changes the opening balances through `change` (which sees them as stored now) and keeps the change in the settings history. */
export async function saveOpenings(change: (now: BankOpenings) => BankOpenings, by: string): Promise<"saved" | "changed" | "same"> {
  const row = await readAppConfigRow<BankOpenings>(BANK_OPENING_KEY);
  const before = row?.value || {};
  const after = change(before);
  if (JSON.stringify(after) === JSON.stringify(before)) return "same";
  if (!(await writeAppConfigIf(BANK_OPENING_KEY, after, by, row?.updated_at ?? null))) return "changed";
  await recordConfigChange({ key: BANK_OPENING_KEY, by, screen: "finance/bank", before, after });
  return "saved";
}

export async function listBook(): Promise<BookEntry[]> {
  return guarded(async () => {
    const rows = await allRows<BookRow>("app_bank_book", "select=id,doc&order=id.asc");
    return rows.map((r) => ({ ...r.doc, id: r.id }));
  });
}

export class DuplicateEntry extends Error {
  constructor(public of: string) { super(`This looks like ${of} again (same bank, day, amount, department and reference).`); }
}

// An entry is changed only by whole-document writes, so each one is guarded by a condition the database checks in the same
// statement: a void only lands on an entry that is not void yet, and a re-entry claim only lands on a void entry nobody
// has claimed. Two people doing the same thing at the same moment cannot both win; the second is told.
const NOT_VOID = "or=(doc->>void.is.null,doc->>void.eq.false)";
// ... and an edit or a void only lands on the version it was made from, so neither can wipe out an edit saved meanwhile
const sameVersion = (editedAt: string | undefined) => `doc->>edited_at=${editedAt ? eq(editedAt) : "is.null"}`;

/** Claims a void entry for a re-entry: sets replaced_by to `to` if it is still `from` (null = nobody). True when it took. */
async function claimReplaced(old: BookEntry, from: string | null, to: string | null): Promise<boolean> {
  const doc: BookEntry = { ...old };
  if (to) doc.replaced_by = to; else delete doc.replaced_by;
  const filter = `id=${eq(old.id)}&doc->>void=eq.true&doc->>replaced_by=${from === null ? "is.null" : eq(from)}`;
  return (await dbUpdate("app_bank_book", filter, { doc })).length > 0;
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
    let claimed: string | null = null;
    const release = async () => { if (old && claimed) await claimReplaced(old, claimed, null).catch(() => false); };
    for (let attempt = 0; attempt < 5; attempt++, next++) {
      const id = "BB-" + String(next).padStart(5, "0");
      // the old entry is claimed BEFORE the new one is written: if someone re-entered it a moment ago the claim fails and
      // nothing is saved, instead of two entries both claiming to replace it
      if (old) {
        if (!(await claimReplaced(old, claimed, id))) throw new Error(`${replaces} was just re-entered by someone else. Open the book again.`);
        claimed = id;
      }
      // the same-entry check is repeated at the moment of saving: the list read above may be seconds old
      if (!confirmDuplicate) {
        const same = (await dbSelect<BookRow>("app_bank_book", `select=id,doc&account=${eq(e.account)}&entry_date=${eq(e.date)}`)).map((r) => ({ ...r.doc, id: r.id }));
        const d = duplicateOf(e, same);
        if (d) { await release(); throw new DuplicateEntry(d.id); }
      }
      const doc: BookEntry = { ...e, id, seq: next, by, by_name: byName, at: new Date().toISOString(), void: false, ...(replaces ? { replaces } : {}) };
      try {
        await dbInsert("app_bank_book", [{ id, account: e.account, entry_date: e.date, doc }]);
      } catch (err) {
        if (/409|23505|duplicate key/i.test(err instanceof Error ? err.message : "")) continue; // another save took this number
        await release();
        throw err;
      }
      return doc;
    }
    await release();
    throw new Error("Could not allocate an entry number. Try again.");
  });
}

/** Corrects an entry under its own number. `seen` is the edited_at the form was opened with ("" = never edited). The values before and after are kept on the entry. */
export async function editBookEntry(id: string, seen: string, e: Pick<BookEntry, BookField | "gl_name">, by: string, byName: string, confirmDuplicate: boolean) {
  return guarded(async () => {
    const all = await listBook();
    const old = all.find((x) => x.id === id);
    if (!old) throw new Error("Entry not found");
    if (old.void) throw new Error(`${id} is void, so it cannot be edited. Use "re-enter".`);
    const taken = `${id} was changed by someone else since you opened it. Check it and edit again.`;
    if ((old.edited_at || "") !== seen) throw new Error(taken);
    const changes = bookChanges(old, e);
    if (!changes.length) throw new Error(`Nothing was changed on ${id}`);
    if (!confirmDuplicate) { const d = duplicateOf(e, all.filter((x) => x.id !== id)); if (d) throw new DuplicateEntry(d.id); }
    const at = new Date().toISOString();
    // the name is blank when the GL list could not be read: keep the one already there for the same code
    const gl_name = e.gl_name || (e.gl_code === old.gl_code ? old.gl_name : "");
    const doc: BookEntry = { ...old, ...e, gl_name, edited_at: at, edits: [...(old.edits || []), { at, by, by_name: byName, changes }] };
    const done = await dbUpdate("app_bank_book", `id=${eq(id)}&${NOT_VOID}&${sameVersion(old.edited_at)}`, { account: e.account, entry_date: e.date, doc });
    if (!done.length) throw new Error(taken);
    return changes;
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
    // lands only if the entry is still not void: a second person voiding it at the same moment cannot overwrite the first reason
    const done = await dbUpdate("app_bank_book", `id=${eq(id)}&${NOT_VOID}&${sameVersion(e.edited_at)}`, { doc: { ...e, id, void: true, void_at: new Date().toISOString(), void_by: by, void_by_name: byName, void_reason: why } });
    if (!done.length) throw new Error(`${id} was just voided or edited by someone else. Check it and try again.`);
  });
}

/** Brings bank book entries across from the old dashboard with their own numbers (planBook decides which). */
export async function importBookEntries(add: BookEntry[], update: BookEntry[]) {
  return guarded(async () => {
    const rows = add.map((e) => ({ id: e.id, account: e.account, entry_date: e.date, doc: e }));
    // a number another import has just added is skipped by the database, not an error that stops the rest
    let added = 0;
    for (let i = 0; i < rows.length; i += 500) added += (await dbInsertIgnore("app_bank_book", rows.slice(i, i + 500), "id")).length;
    for (const e of update) await dbUpdate("app_bank_book", `id=${eq(e.id)}`, { doc: e });
    return { added, updated: update.length };
  });
}
