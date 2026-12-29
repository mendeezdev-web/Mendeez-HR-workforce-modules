// The old dashboard's bank files, read from its GitHub repository, and what importing them would add here.
// Read-only on the old dashboard. Saving goes through lib/actions/bank.ts importOldBankAction, after finance has seen
// this preview.
import type { BookEntry, OldAccount, OldBankPlan, OldStatement, OldTx } from "@/lib/types";
import { oldJson, oldList } from "@/lib/live/old-dashboard";
import { listBook, previewStatementRows, readOpening } from "@/lib/records/bank";
import { planOpenings } from "@/lib/finance/bank-opening";
import { pktToday } from "@/lib/services/dates";
import { oldAccountBank, oldTxRows, planBook } from "@/lib/finance/bank-old";
import { bankOf } from "@/lib/finance/bank-recon";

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
  let openings: OldBankPlan["openings"] = { add: {}, differ: [], bad: [] };
  if (files.includes("book.json")) {
    const doc = await oldJson<{ opening?: unknown; entries?: BookEntry[] }>("data/app/bank/book.json");
    const old = doc?.entries || [];
    book = { total: old.length, ...planBook(old, await listBook()) };
    openings = planOpenings(doc?.opening, await readOpening(), pktToday());
  }
  return { files, statements, book, openings };
}
