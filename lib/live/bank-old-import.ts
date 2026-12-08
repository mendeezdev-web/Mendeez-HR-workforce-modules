// The old dashboard's bank files, read from its GitHub repository, and what importing them would add here.
// Read-only on the old dashboard. Saving goes through lib/actions/bank.ts importOldBankAction, after finance has seen
// this preview.
import { oldJson, oldList } from "@/lib/live/old-dashboard";
import { listBook, previewStatementRows } from "@/lib/records/bank";
import { oldAccountBank, oldTxRows, planBook, type OldAccount, type OldTx } from "@/lib/finance/bank-old";
import { bankOf, type BankId, type BookEntry, type ParsedRow } from "@/lib/finance/bank-recon";

export type OldStatement = { file: string; account: BankId | null; rows: (ParsedRow & { note: string })[]; skipped: number; from: string; to: string; fresh: number; duplicates: number };
export type OldBankPlan = {
  files: string[];
  statements: OldStatement[];
  book: { total: number; add: BookEntry[]; update: BookEntry[]; conflicts: { old: BookEntry; here: BookEntry }[]; same: number } | null;
};

export async function oldBankPlan(): Promise<OldBankPlan> {
  const files = (await oldList("data/app/bank")).map((f) => f.name);
  const accounts = (await oldJson<{ accounts?: OldAccount[] }>("data/app/bank/accounts.json"))?.accounts || [];
  const statements: OldStatement[] = [];
  for (const f of files) {
    const m = f.match(/^tx_(.+)\.json$/);
    if (!m) continue;
    const doc = await oldJson<{ account_id?: string; tx?: OldTx[] }>(`data/app/bank/${f}`);
    const account = oldAccountBank(String(doc?.account_id || m[1]), accounts);
    const { rows, skipped } = oldTxRows(doc?.tx || []);
    const dates = rows.map((r) => r.date).sort();
    const pv = account && bankOf(account) && rows.length ? await previewStatementRows(account, rows) : { fresh: 0, duplicates: 0 };
    statements.push({ file: f, account, rows, skipped, from: dates[0] || "", to: dates[dates.length - 1] || "", fresh: pv.fresh, duplicates: pv.duplicates });
  }
  let book: OldBankPlan["book"] = null;
  if (files.includes("book.json")) {
    const doc = await oldJson<{ entries?: BookEntry[] }>("data/app/bank/book.json");
    const old = doc?.entries || [];
    book = { total: old.length, ...planBook(old, await listBook()) };
  }
  return { files, statements, book };
}
