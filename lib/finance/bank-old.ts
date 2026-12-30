// What the old dashboard's bank files hold, and what bringing them across would change (pure, tested).
//   data/app/bank/tx_<account>.json  { account_id, tx:[{ date, description, ref, debit, credit, balance, comment, category, note }] }
//   data/app/bank/book.json          { opening, entries:[BookEntry] }   (the bank book, never edited: voided and re-entered)
//   data/app/bank/accounts.json      { accounts:[{ id, gl_code }] }
import { BANKS } from "@/lib/constants";
import type { BankId, BookEntry, OldAccount, OldTx, ParsedRow } from "@/lib/types";
import { money, isDay } from "./bank-recon";

const str = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** The bank an old tx file belongs to: its id when it is hbl / hmb, else the account's GTech GL code. */
export function oldAccountBank(fileId: string, accounts: OldAccount[]): BankId | null {
  const direct = BANKS.find((b) => b.id === fileId);
  if (direct) return direct.id;
  const acc = accounts.find((a) => String(a.id ?? "") === fileId);
  const gl = String(acc?.gl_code ?? "");
  return gl ? BANKS.find((b) => b.gl_code === gl)?.id ?? null : null;
}

/** Old statement lines as rows to import. The old category finance set (not the guessed "Unclassified") rides as the comment. */
export function oldTxRows(tx: OldTx[]): { rows: (ParsedRow & { note: string })[]; skipped: number } {
  const rows: (ParsedRow & { note: string })[] = [];
  let skipped = 0;
  for (const t of tx) {
    const date = String(t.date ?? "").slice(0, 10);
    const debit = Math.abs(money(t.debit)), credit = Math.abs(money(t.credit));
    if (!isDay(date) || (!debit && !credit)) { skipped++; continue; }
    const cat = str(t.category, 60);
    rows.push({
      date, description: str(t.description, 240), ref: str(t.ref, 60), debit, credit,
      balance: t.balance === "" || t.balance == null ? null : money(t.balance),
      comment: str(t.comment, 200) || (cat && cat !== "Unclassified" ? cat : ""), note: str(t.note, 200),
    });
  }
  return { rows, skipped };
}

const core = (e: BookEntry) => [e.account, e.date, e.mode, money(e.amount), e.type, e.dept].join("|");

/**
 * Old bank book entries against the ones kept here, by entry number (BB-nnnnn):
 *   add       - not here yet
 *   update    - here, but the old dashboard voided it or re-entered it since
 *   conflicts - the same number holds a different transaction (both apps took the number): left alone, shown
 * An entry edited here is never overwritten: it is left alone, and shown only if the old dashboard voided it since.
 */
export function planBook(old: BookEntry[], have: BookEntry[]) {
  const here = new Map(have.map((e) => [e.id, e]));
  const add: BookEntry[] = [], update: BookEntry[] = [], conflicts: { old: BookEntry; here: BookEntry }[] = [];
  let same = 0;
  for (const e of old) {
    if (!/^BB-\d+$/.test(String(e?.id ?? "")) || !BANKS.some((b) => b.id === e.account) || !isDay(e.date)) continue;
    const h = here.get(e.id);
    if (!h) { add.push(e); continue; }
    if (h.edited_at) { if (e.void && !h.void) conflicts.push({ old: e, here: h }); else same++; continue; }
    if (core(h) !== core(e)) { conflicts.push({ old: e, here: h }); continue; }
    if ((!!e.void && !h.void) || (e.replaced_by && !h.replaced_by)) update.push({ ...h, ...e });
    else same++;
  }
  return { add, update, conflicts, same };
}
